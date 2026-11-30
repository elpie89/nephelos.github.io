// Image file readers shared by the tests of the imported pages: pixel size and metadata blocks, from the file bytes.
import assert from "node:assert/strict";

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
  }
  return found;
}
