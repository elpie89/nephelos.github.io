// node --test   The older writing imported from the old blog: one page per article at /writing/<slug>, a redirect
// page at every old URL, the list on the home page, and the article images (WebP + fallback, sizes, alt, no metadata).
// The article text is Luca's own, imported as it was published: it is checked against its source in src/writing/,
// not against the copy fixture of the site pages.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, extname, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import {
  ARTICLES, REDIRECTS, CONFIG, buildTemp, cleanup, page, findAll, textOf, norm, mdFile, existsSync, headTag, walk,
  redirectFile, parseHtmlFile,
} from "./helpers.mjs";

let out;
before(() => {
  out = buildTemp();
});
after(cleanup);

const SITE = CONFIG.siteUrl;
const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const INDEX = JSON.parse(readFileSync(join(SRC, "writing", "articles.json"), "utf-8"));
const slugOf = (url) => url.slice("/writing/".length);
const classes = (n) => (n.attrs.class || "").split(/\s+/).filter(Boolean);
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
  "November", "December"];
const longDate = (iso) => `${+iso.slice(8)} ${MONTHS[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}`;
const BODY_HASHES = JSON.parse(readFileSync(new URL("./fixtures/article-bodies.json", import.meta.url), "utf-8"));
/** The candidates of a srcset: [url, descriptor or undefined] */
const srcset = (s) => (s || "").split(",").map((x) => x.trim().split(/\s+/)).filter((x) => x[0]);

/** Pixel size of a PNG, JPEG, GIF or WebP file, read from its header: { width, height }. */
function imageSize(buf) {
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

test("the eleven articles of the old blog, newest first, are the ones of src/writing/articles.json", () => {
  assert.equal(ARTICLES.length, 11);
  const dates = ARTICLES.map((a) => a.date);
  assert.deepEqual(dates, [...dates].sort().reverse(), "newest first");
  assert.deepEqual(INDEX.map((a) => ({ url: `/writing/${a.slug}`, title: a.title, date: a.date, lang: a.lang, oldPath: a.oldPath })),
    ARTICLES.map(({ images, ...a }) => a));
  for (const a of ARTICLES) assert.ok(existsSync(join(SRC, "writing", `${slugOf(a.url)}.html`)), a.url);
});

for (const a of ARTICLES) {
  test(`${a.url}: built as writing/<slug>.html with its markdown copy (no directory, no redirect on Pages)`, () => {
    assert.ok(existsSync(join(out, `${a.url.slice(1)}.html`)));
    assert.ok(existsSync(mdFile(out, a.url)));
    assert.ok(!existsSync(join(out, a.url.slice(1))), "a directory would answer with a 301");
  });

  test(`${a.url}: title, H1, date, language and the back link to Writing`, () => {
    const { html, tree } = page(out, a.url);
    assert.match(html, /^<!doctype html>\n<html lang="en">/);
    assert.equal(textOf(findAll(tree, (n) => n.tag === "title")[0]), `${a.title} | Luca Pierabella`);
    const h1 = findAll(tree, (n) => n.tag === "h1");
    assert.equal(h1.length, 1);
    assert.equal(norm(textOf(h1[0])), a.title);
    const art = findAll(tree, (n) => n.tag === "article");
    assert.equal(art.length, 1);
    assert.equal(art[0].attrs.lang, a.lang);
    assert.equal(findAll(art[0], (n) => n === h1[0]).length, 1, "the H1 is in the article");
    const time = findAll(art[0], (n) => n.tag === "time");
    assert.ok(time.length >= 1);
    assert.equal(time[0].attrs.datetime, a.date);
    assert.equal(norm(textOf(time[0])), longDate(a.date));
    const back = findAll(tree, (n) => n.tag === "a" && n.attrs.href === "/#writing");
    assert.ok(back.some((b) => /Writing/.test(textOf(b))), "back link to the Writing section of the home");
  });

  test(`${a.url}: canonical, description from the first paragraph, Open Graph`, () => {
    const { tree } = page(out, a.url);
    const canonical = findAll(tree, (n) => n.tag === "link" && n.attrs.rel === "canonical");
    assert.deepEqual(canonical.map((n) => n.attrs.href), [SITE + a.url]);
    const d = headTag(tree, "meta", "name", "description").map((n) => n.attrs.content);
    assert.equal(d.length, 1);
    assert.ok(d[0].length >= 10 && d[0].length <= 160, `${d[0].length} chars`);
    const body = findAll(tree, (n) => classes(n).includes("art-b"))[0];
    const first = findAll(body, (n) => n.tag === "p")[0];
    if (first) {
      const text = norm(textOf(first));
      const stem = d[0].replace(/…$/, "");
      assert.ok(text.startsWith(stem), `"${d[0]}" is not the start of "${text.slice(0, 80)}"`);
      if (d[0].endsWith("…")) assert.ok(text.length > stem.length && /\s/.test(text[stem.length]), "cut at a word boundary");
    } else {
      assert.equal(d[0], a.title, "no paragraph: the title");
    }
    const og = (prop) => headTag(tree, "meta", "property", prop).map((n) => n.attrs.content);
    assert.deepEqual(og("og:url"), [SITE + a.url]);
    assert.deepEqual(og("og:type"), ["article"]);
    assert.deepEqual(og("og:locale"), [a.lang === "it" ? "it_IT" : "en_US"], "og:locale follows the article language");
    assert.deepEqual(og("og:title"), [`${a.title} | Luca Pierabella`]);
    assert.deepEqual(og("og:image"), [`${SITE}/assets/og/og-home.png`]);
  });

  test(`${a.url}: the article body is its source, as imported`, () => {
    const src = readFileSync(join(SRC, "writing", `${slugOf(a.url)}.html`), "utf-8").replace(/\n$/, "");
    assert.ok(page(out, a.url).html.includes(src));
    assert.ok(!/\{%|%\}|\{\{|site\.baseurl/.test(src), "no Liquid left");
    assert.ok(!/<!--/.test(src), "no comment (excerpt markers) left");
  });

  test(`${a.url}: the article body has not changed since it was imported (tests/fixtures/article-bodies.json)`, () => {
    const file = join(SRC, "writing", `${slugOf(a.url)}.html`);
    const hash = createHash("sha256").update(readFileSync(file, "utf-8").replace(/\r\n/g, "\n")).digest("hex");
    assert.equal(hash, BODY_HASHES[slugOf(a.url)], `src/writing/${slugOf(a.url)}.html changed. If you edited the `
      + "article on purpose, put its new sha256 in tests/fixtures/article-bodies.json");
  });

  test(`${a.url}: headings below the H1 never skip a level`, () => {
    const { tree } = page(out, a.url);
    const main = findAll(tree, (n) => n.tag === "main")[0];
    const levels = findAll(main, (n) => /^h[1-6]$/.test(n.tag)).map((n) => +n.tag[1]);
    assert.equal(levels[0], 1);
    for (let i = 1; i < levels.length; i++) assert.ok(levels[i] <= levels[i - 1] + 1, `h${levels[i - 1]} then h${levels[i]}`);
  });

  test(`${a.url}: ${a.images} images, local, with width, height, alt and a WebP source`, () => {
    const { tree } = page(out, a.url);
    const art = findAll(tree, (n) => n.tag === "article")[0];
    const imgs = findAll(art, (n) => n.tag === "img");
    assert.equal(imgs.length, a.images);
    for (const img of imgs) {
      const where = `${a.url}: ${img.attrs.src}`;
      assert.match(img.attrs.src, /^\/assets\/writing\/[a-z0-9-]+\/[a-z0-9-]+\.(jpg|png|gif)$/, where);
      assert.ok(existsSync(join(out, img.attrs.src.slice(1))), `${where} missing`);
      // width and height are the real pixel size of the file (no layout shift, no stretched image)
      const size = imageSize(readFileSync(join(out, img.attrs.src.slice(1))));
      assert.deepEqual({ width: img.attrs.width, height: img.attrs.height },
        { width: String(size.width), height: String(size.height) }, `${where}: width and height of the file`);
      assert.ok(norm(img.attrs.alt || "").length > 0, `${where} alt`);
      for (const [f, w] of srcset(img.attrs.srcset)) checkCandidate(f, w, size, where);
      if (img.attrs.src.endsWith(".gif")) continue; // animated GIF kept as is
      const pic = findAll(art, (n) => n.tag === "picture" && n.children.includes(img));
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
        checkCandidate(f, w, size, where);
        // a WebP heavier than its fallback is no gain: drop the source or encode it better
        const fb = fallback.get(w);
        assert.ok(fb, `${where}: no fallback of the width of ${f}`);
        const [webpBytes, fbBytes] = [f, fb].map((x) => statSync(join(out, x.slice(1))).size);
        assert.ok(webpBytes <= fbBytes, `${where}: ${f} (${webpBytes} bytes) is larger than ${fb} (${fbBytes} bytes)`);
      }
    }
  });

  test(`${a.url}: the old URL ${a.oldPath} has a redirect page to it`, () => {
    checkRedirect(a.oldPath, a.url);
  });

  test(`${a.url}: markdown copy starts with the title and the date, code blocks fenced`, () => {
    const md = readFileSync(mdFile(out, a.url), "utf-8");
    assert.ok(md.startsWith(`# ${a.title.replace(/([\\*_[\]`])/g, "\\$1")}\n\n`), md.slice(0, 80));
    assert.ok(md.includes(longDate(a.date)));
    assert.ok(!/<\/?[a-z][^>]*>/i.test(md.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "")), "no HTML tags");
    assert.equal((md.match(/!\[/g) || []).length, a.images, "one markdown image per image");
  });
}

/** A candidate of a srcset: the file exists; with a width descriptor it is that wide, with none it is the size of the
 *  image; either way it has the aspect ratio of the image. */
function checkCandidate(f, w, size, where) {
  const file = join(out, f.slice(1));
  assert.ok(existsSync(file), `${where}: ${f}`);
  const s = imageSize(readFileSync(file));
  if (w) assert.equal(`${s.width}w`, w, `${where}: ${f} width descriptor`);
  else assert.deepEqual(s, size, `${where}: ${f} size`);
  assert.ok(Math.abs(s.width / s.height - size.width / size.height) < 0.01, `${where}: ${f} aspect ratio`);
}

test("imageSize reads the pixel size of PNG, JPEG, GIF and the three kinds of WebP", () => {
  const png = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]).copy(png);
  png.writeUInt32BE(1001, 16);
  png.writeUInt32BE(730, 20);
  assert.deepEqual(imageSize(png), { width: 1001, height: 730 });
  // SOI, an APP0 segment, then SOF2 (progressive): length, precision, height, width
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc2, 0, 11, 8, 0x02, 0xcd, 0x05, 0xa0, 3, 0, 0, 0, 0, 0]);
  assert.deepEqual(imageSize(jpeg), { width: 1440, height: 717 });
  const gif = Buffer.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x2c, 0x01, 0xca, 0x00, 0, 0, 0]);
  assert.deepEqual(imageSize(gif), { width: 300, height: 202 });
  const riff = (chunk, data) => Buffer.concat([Buffer.from(`RIFF\0\0\0\0WEBP${chunk}\0\0\0\0`, "latin1"), Buffer.from(data)]);
  // VP8: frame tag, start code, 14-bit width and height (the top two bits are a scale)
  assert.deepEqual(imageSize(riff("VP8 ", [0, 0, 0, 0x9d, 0x01, 0x2a, 0x7f, 0x42, 0x0e, 0x01])), { width: 639, height: 270 });
  // VP8L: signature, then width-1 and height-1 in 14 bits each
  const bits = (1792 | (944 << 14)) >>> 0;
  assert.deepEqual(imageSize(riff("VP8L", [0x2f, bits & 255, (bits >>> 8) & 255, (bits >>> 16) & 255, bits >>> 24])),
    { width: 1793, height: 945 });
  // VP8X: flags, reserved, canvas width-1 and height-1 in 24 bits each
  assert.deepEqual(imageSize(riff("VP8X", [0, 0, 0, 0, 0x9f, 0x05, 0, 0xfe, 0x02, 0])), { width: 1440, height: 767 });
  assert.throws(() => imageSize(Buffer.from("not an image at all")), /not a PNG/);
});

function checkRedirect(from, to) {
  const file = redirectFile(out, from);
  assert.ok(existsSync(file), `${from} -> missing ${relative(out, file)}`);
  const html = readFileSync(file, "utf-8");
  const tree = parseHtmlFile(file);
  const refresh = findAll(tree, (n) => n.tag === "meta" && (n.attrs["http-equiv"] || "").toLowerCase() === "refresh");
  assert.deepEqual(refresh.map((n) => n.attrs.content), [`0; url=${to}`], from);
  assert.deepEqual(findAll(tree, (n) => n.tag === "link" && n.attrs.rel === "canonical").map((n) => n.attrs.href), [SITE + to]);
  assert.deepEqual(headTag(tree, "meta", "name", "robots").map((n) => n.attrs.content), ["noindex"]);
  const links = findAll(tree, (n) => n.tag === "a" && n.attrs.href === to);
  assert.equal(links.length, 1, "a visible link to the new page");
  assert.match(html, /^<!doctype html>\n<html lang="en">/);
  assert.ok(findAll(tree, (n) => n.tag === "meta" && n.attrs["http-equiv"] === "Content-Security-Policy").length === 1, "CSP");
}

test("the old /writing/ index redirects to the Writing section of the home", () => {
  checkRedirect("/writing/", "/#writing");
});

test("every redirect page is one of the old URLs, and none is in the sitemap", () => {
  const files = [...walk(out)].map((f) => relative(out, f).split(sep).join("/")).filter((f) => f.endsWith("/index.html"));
  assert.deepEqual(files.sort(), REDIRECTS.map((r) => `${r.from.slice(1)}index.html`).sort());
  const xml = readFileSync(join(out, "sitemap.xml"), "utf-8");
  for (const r of REDIRECTS) assert.ok(!xml.includes(`${SITE}${r.from}<`), r.from);
});

test("sitemap.xml lists every article page", () => {
  const xml = readFileSync(join(out, "sitemap.xml"), "utf-8");
  for (const a of ARTICLES) assert.ok(xml.includes(`<loc>${SITE}${a.url}</loc>`), a.url);
});

test("home: Writing lists the Hectiq Devlog first, then the eleven older articles, newest first, with dates", () => {
  const { tree } = page(out, "/");
  const sec = findAll(tree, (n) => n.tag === "section" && n.attrs.id === "writing")[0];
  const links = findAll(sec, (n) => n.tag === "a").map((n) => n.attrs.href);
  const devlog = links.indexOf("https://hectiqgames.substack.com/");
  assert.ok(devlog >= 0, "the devlog link");
  const articleLinks = links.filter((h) => h.startsWith("/writing/"));
  assert.deepEqual(articleLinks, ARTICLES.map((a) => a.url));
  assert.ok(links.lastIndexOf("https://hectiqgames.substack.com/") < links.indexOf(ARTICLES[0].url), "Substack first");
  const heading = findAll(sec, (n) => /^h[3-6]$/.test(n.tag) && norm(textOf(n)) === "Older writing");
  assert.equal(heading.length, 1, "an 'Older writing' heading");
  const list = findAll(sec, (n) => (n.tag === "ol" || n.tag === "ul") && findAll(n, (x) => x.tag === "a"
    && (x.attrs.href || "").startsWith("/writing/")).length)[0];
  const items = findAll(list, (n) => n.tag === "li");
  assert.equal(items.length, 11);
  items.forEach((li, i) => {
    const a = ARTICLES[i];
    const time = findAll(li, (n) => n.tag === "time")[0];
    assert.equal(time.attrs.datetime, a.date);
    assert.ok(norm(textOf(li)).includes(a.title), a.title);
  });
  const md = readFileSync(mdFile(out, "/"), "utf-8");
  for (const a of ARTICLES) assert.ok(md.includes(`](${SITE}${a.url})`), `home markdown links ${a.url}`);
});

/** Metadata blocks in an image file: names of the blocks that could carry EXIF, XMP, ICC, comments or text. */
function imageMetadata(buf, ext) {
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
  }
  return found;
}

test("article images: every file of assets/writing is used, and carries no metadata (EXIF, XMP, ICC, comments)", () => {
  const dir = join(out, "assets", "writing");
  const files = [...walk(dir)].map((f) => relative(out, f).split(sep).join("/"));
  assert.ok(files.length >= 21);
  const used = new Set();
  for (const a of ARTICLES) {
    for (const m of page(out, a.url).html.matchAll(/\/assets\/writing\/[^\s"',]+/g)) used.add(m[0].slice(1));
  }
  assert.deepEqual(files.filter((f) => !used.has(f)), [], "unused image files");
  const bad = [];
  for (const f of files) {
    const ext = extname(f);
    assert.ok([".jpg", ".png", ".webp", ".gif"].includes(ext), f);
    for (const m of imageMetadata(readFileSync(join(out, f)), ext)) bad.push(`${f}: ${m}`);
  }
  assert.deepEqual(bad, []);
});

test("imageMetadata finds EXIF in a JPEG and text in a PNG (the check can fail)", () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x04, 0x45, 0x78, 0xff, 0xda, 0x00, 0x02]);
  assert.deepEqual(imageMetadata(jpeg, ".jpg"), ["JPEG APP1"]);
  const chunk = (type, data) => {
    const b = Buffer.alloc(12 + data.length);
    b.writeUInt32BE(data.length, 0);
    b.write(type, 4, "latin1");
    data.copy(b, 8);
    return b;
  };
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", Buffer.alloc(13)),
    chunk("tEXt", Buffer.from("Author\0x")), chunk("IEND", Buffer.alloc(0))]);
  assert.deepEqual(imageMetadata(png, ".png"), ["PNG tEXt"]);
});

test("no image of the old blog's posts is left out: every file the articles use comes from src/assets/writing", () => {
  const src = join(SRC, "assets", "writing");
  const names = readdirSync(src).sort();
  assert.deepEqual(names, ARTICLES.filter((a) => a.images).map((a) => slugOf(a.url)).sort());
});
