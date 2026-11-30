// Image checks shared by the tests of the imported pages: pixel size and metadata blocks read from the file bytes,
// and the markup of the images of a page (local files, real sizes, alt, WebP sources no heavier than their fallback).
import assert from "node:assert/strict";
import { readFileSync, statSync, existsSync } from "node:fs";
import { join, extname, relative, sep } from "node:path";
import { findAll, norm, walk } from "./helpers.mjs";

/** The candidates of a srcset: [url, descriptor or undefined] */
export const srcset = (s) => (s || "").split(",").map((x) => x.trim().split(/\s+/)).filter((x) => x[0]);

/** A candidate of a srcset: the file exists; with a width descriptor it is that wide, with none it is the size of the
 *  image; either way it has the aspect ratio of the image. */
function checkCandidate(out, f, w, size, where) {
  const file = join(out, f.slice(1));
  assert.ok(existsSync(file), `${where}: ${f}`);
  const s = imageSize(readFileSync(file));
  if (w) assert.equal(`${s.width}w`, w, `${where}: ${f} width descriptor`);
  else assert.deepEqual(s, size, `${where}: ${f} size`);
  assert.ok(Math.abs(s.width / s.height - size.width / size.height) < 0.01, `${where}: ${f} aspect ratio`);
}

/**
 * The images of `art` (a parsed element): `count` of them, files of /assets/<dir>/, width and height equal to the
 * file's pixels, an alt text, and in a <picture> with a WebP source no heavier than its fallback. An animated GIF may
 * stand alone when `bareGif` is set.
 */
export function checkImages(out, art, { count, dir, bareGif = false, where: page = "" }) {
  const imgs = findAll(art, (n) => n.tag === "img");
  assert.equal(imgs.length, count, `${page}: number of images`);
  const re = new RegExp(`^/assets/${dir}/[a-z0-9-]+/[a-z0-9-]+\\.(jpg|png|gif)$`);
  for (const img of imgs) {
    const where = `${page}: ${img.attrs.src}`;
    assert.match(img.attrs.src, re, where);
    assert.ok(existsSync(join(out, img.attrs.src.slice(1))), `${where} missing`);
    // width and height are the real pixel size of the file (no layout shift, no stretched image)
    const size = imageSize(readFileSync(join(out, img.attrs.src.slice(1))));
    assert.deepEqual({ width: img.attrs.width, height: img.attrs.height },
      { width: String(size.width), height: String(size.height) }, `${where}: width and height of the file`);
    assert.ok(norm(img.attrs.alt || "").length > 0, `${where} alt`);
    for (const [f, w] of srcset(img.attrs.srcset)) checkCandidate(out, f, w, size, where);
    const pic = findAll(art, (n) => n.tag === "picture" && n.children.includes(img));
    if (bareGif && img.attrs.src.endsWith(".gif") && !pic.length) continue; // animated GIF kept as is
    assert.equal(pic.length, 1, `${where} not in a <picture>`);
    const webp = findAll(pic[0], (n) => n.tag === "source" && n.attrs.type === "image/webp");
    assert.equal(webp.length, 1, `${where} no WebP source`);
    const files = srcset(webp[0].attrs.srcset);
    assert.ok(files.length >= 1);
    // the fallback of each width: the srcset candidates of the img, or its src
    const fallback = new Map(srcset(img.attrs.srcset).map(([f, w]) => [w, f]));
    if (!fallback.size) fallback.set(undefined, img.attrs.src);
    for (const [f, w] of files) {
      assert.match(f, /\.webp$/);
      checkCandidate(out, f, w, size, where);
      // a WebP heavier than its fallback is no gain: drop the source or encode it better. An animated WebP over a
      // still JPEG of its first frame is the exception: the animation is the point, the still is for old browsers.
      const fb = fallback.get(w);
      assert.ok(fb, `${where}: no fallback of the width of ${f}`);
      const [webpBytes, fbBytes] = [f, fb].map((x) => statSync(join(out, x.slice(1))).size);
      if (isAnimatedWebp(readFileSync(join(out, f.slice(1)))) && fb.endsWith(".jpg")) continue;
      assert.ok(webpBytes <= fbBytes, `${where}: ${f} (${webpBytes} bytes) is larger than ${fb} (${fbBytes} bytes)`);
    }
  }
}

/**
 * The files of /assets/<dir>/ in the output: every one used by `htmls` (built pages), none with metadata. With
 * `variants`, every <stem>-<width>.webp or .avif has a <stem>-<width>.jpg and is no heavier than it.
 */
export function checkImageDir(out, dir, htmls, { variants = false } = {}) {
  const files = [...walk(join(out, "assets", dir))].map((f) => relative(out, f).split(sep).join("/"));
  const used = new Set();
  const re = new RegExp(`/assets/${dir}/[^\\s"',]+`, "g");
  for (const html of htmls) for (const m of html.matchAll(re)) used.add(m[0].slice(1));
  assert.deepEqual(files.filter((f) => !used.has(f)), [], "unused image files");
  const bad = [];
  for (const f of files) {
    const ext = extname(f);
    assert.ok([".jpg", ".png", ".webp", ".gif", ".avif", ".svg"].includes(ext), f);
    for (const m of imageMetadata(readFileSync(join(out, f)), ext)) bad.push(`${f}: ${m}`);
    if (!variants || ![".webp", ".avif"].includes(ext)) continue;
    const jpg = f.replace(/\.(webp|avif)$/, ".jpg");
    if (!/-\d+\.(webp|avif)$/.test(f) || !existsSync(join(out, jpg))) {
      bad.push(`${f}: no JPEG of the same width`);
      continue;
    }
    const [a, b] = [f, jpg].map((x) => statSync(join(out, x)).size);
    if (a > b) bad.push(`${f} (${a} bytes) is larger than ${jpg} (${b} bytes)`);
  }
  assert.deepEqual(bad, []);
  return files;
}

/** An animated WebP: an extended (VP8X) header with the animation flag set. */
export const isAnimatedWebp = (buf) => buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP"
  && buf.toString("latin1", 12, 16) === "VP8X" && (buf[20] & 0x02) !== 0;

/** Pixel size of a PNG, JPEG, GIF or WebP file, read from its header: { width, height }. */
export function imageSize(buf) {
  const sig = buf.toString("latin1", 0, 4);
  if (buf.readUInt32BE(0) === 0x89504e47 && buf.toString("latin1", 12, 16) === "IHDR") {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (sig.startsWith("GIF8")) return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  if (buf.readUInt16BE(0) === 0xffd8) {
    for (let i = 2; i + 9 < buf.length;) {
      if (buf[i] !== 0xff) throw new Error(`bad JPEG marker at ${i}`);
      const m = buf[i + 1];
      if (m === 0xff) { // fill byte
        i++;
        continue;
      }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { // a start of frame
        return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
      }
      if (m === 0xd9 || m === 0xda) break;
      i += 2 + buf.readUInt16BE(i + 2);
    }
    throw new Error("JPEG without a frame header");
  }
  if (sig === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP") {
    const chunk = buf.toString("latin1", 12, 16);
    if (chunk === "VP8 ") { // lossy: frame tag, start code, then 14-bit width and height
      if (buf.readUIntBE(23, 3) !== 0x9d012a) throw new Error("bad VP8 start code");
      return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    }
    if (chunk === "VP8L") { // lossless: signature, then width-1 and height-1 in 14 bits each
      if (buf[20] !== 0x2f) throw new Error("bad VP8L signature");
      const b = buf.readUInt32LE(21);
      return { width: (b & 0x3fff) + 1, height: ((b >>> 14) & 0x3fff) + 1 };
    }
    if (chunk === "VP8X") return { width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1 }; // extended
    throw new Error(`unknown WebP chunk ${chunk}`);
  }
  throw new Error("not a PNG, JPEG, GIF or WebP file");
}

/** Metadata blocks in an image file: names of the blocks that could carry EXIF, XMP, ICC, comments or text. */
export function imageMetadata(buf, ext) {
  const found = [];
  if (ext === ".jpg") {
    assert.equal(buf.readUInt16BE(0), 0xffd8, "JPEG SOI");
    for (let i = 2; i + 4 <= buf.length;) {
      if (buf[i] !== 0xff) throw new Error(`bad JPEG marker at ${i}`);
      const m = buf[i + 1];
      if (m === 0xda || m === 0xd9) break; // start of scan: no more metadata segments
      const len = buf.readUInt16BE(i + 2);
      if ((m >= 0xe1 && m <= 0xef) || m === 0xfe) found.push(`JPEG ${m === 0xfe ? "COM" : `APP${m - 0xe0}`}`);
      i += 2 + len;
    }
  } else if (ext === ".png") {
    for (let i = 8; i < buf.length;) {
      const len = buf.readUInt32BE(i);
      const type = buf.toString("latin1", i + 4, i + 8);
      if (["tEXt", "iTXt", "zTXt", "eXIf", "tIME", "iCCP"].includes(type)) found.push(`PNG ${type}`);
      i += 12 + len;
    }
  } else if (ext === ".webp") {
    assert.equal(buf.toString("latin1", 0, 4), "RIFF");
    for (let i = 12; i + 8 <= buf.length;) {
      const type = buf.toString("latin1", i, i + 4);
      const len = buf.readUInt32LE(i + 4);
      if (["EXIF", "XMP ", "ICCP"].includes(type)) found.push(`WebP ${type}`);
      i += 8 + len + (len % 2);
    }
  } else if (ext === ".gif") {
    // walk the blocks: comments (0xFE), plain text (0x01) and application blocks other than the loop count are metadata
    assert.equal(buf.toString("latin1", 0, 3), "GIF");
    const skipSubBlocks = (i) => {
      while (buf[i] !== 0) i += buf[i] + 1;
      return i + 1;
    };
    const table = (flags) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
    let i = 13 + table(buf[10]);
    while (i < buf.length && buf[i] !== 0x3b) {
      if (buf[i] === 0x2c) {
        i = skipSubBlocks(i + 10 + table(buf[i + 9]) + 1); // image descriptor, local table, LZW code size, data
      } else if (buf[i] === 0x21) {
        const label = buf[i + 1];
        if (label === 0xfe) found.push("GIF comment");
        if (label === 0x01) found.push("GIF plain text");
        if (label === 0xff) {
          const app = buf.toString("latin1", i + 3, i + 14);
          if (app !== "NETSCAPE2.0") found.push(`GIF application ${app}`);
        }
        i = skipSubBlocks(i + 2);
      } else {
        throw new Error(`bad GIF block 0x${buf[i].toString(16)} at ${i}`);
      }
    }
  } else if (ext === ".avif") {
    // an ISO BMFF file: EXIF is an item of type "Exif", XMP a "mime" item holding an x:xmpmeta packet
    assert.equal(buf.toString("latin1", 4, 8), "ftyp", "AVIF ftyp box");
    const s = buf.toString("latin1");
    if (s.includes("Exif")) found.push("AVIF Exif");
    if (/xmpmeta|ns\.adobe\.com\/xap/.test(s)) found.push("AVIF XMP");
  } else if (ext === ".svg") {
    // a static drawing: no script, no event handler, no inline style, no link or resource outside the file
    const s = buf.toString("utf-8");
    if (/<script/i.test(s)) found.push("SVG script");
    if (/<foreignObject/i.test(s)) found.push("SVG foreignObject");
    if (/<metadata/i.test(s)) found.push("SVG metadata");
    if (/\son[a-z]+\s*=/i.test(s)) found.push("SVG event handler");
    if (/\sstyle\s*=/i.test(s)) found.push("SVG style attribute");
    for (const m of s.matchAll(/\s(?:xlink:)?href\s*=\s*["']([^"']*)["']/gi)) {
      if (!m[1].startsWith("#")) found.push(`SVG link ${m[1]}`);
    }
    if (/url\(\s*["']?(?!#)/i.test(s)) found.push("SVG url() outside the file");
  }
  return found;
}
