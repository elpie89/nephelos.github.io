// node --test   The stylesheet: four-sides cards padded consistently at every width, link underlines visible.
// The brand mark, the favicon and the share images.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PAGES, ARTICLES, PROJECTS, buildTemp, cleanup, page, findAll, existsSync, parseCss } from "./helpers.mjs";
import { NOMD_CLASSES } from "../build.mjs";

let out;
before(() => {
  out = buildTemp();
});
after(cleanup);

const CSS = readFileSync(fileURLToPath(new URL("../src/assets/site.css", import.meta.url)), "utf-8");

const RULES = parseCss(CSS);

/** Does `sel` select the k-th (1-based) four-sides card link? Returns its specificity [ids, classes, types] or null. */
function cardMatch(sel, k) {
  if (sel === ".fc") return [0, 1, 0];
  if (sel === ".fcs>li:first-child .fc") return k === 1 ? [0, 3, 1] : null;
  const m = /^\.fcs>li:nth-child\(([^)]+)\) \.fc$/.exec(sel);
  if (!m) return null;
  const a = m[1].replace(/\s/g, "");
  const hit = a === "odd" ? k % 2 === 1 : a === "even" ? k % 2 === 0 : a === "n" ? true : /^\d+$/.test(a) ? +a === k : null;
  assert.notEqual(hit, null, `unsupported selector in the test: ${sel}`);
  return hit ? [0, 3, 1] : null;
}
function leftPadding(decls) {
  if (decls["padding-left"]) return decls["padding-left"];
  if (!decls.padding) return undefined;
  const v = decls.padding.split(/\s+/);
  return v[[0, 0, 1, 1, 3][v.length]];
}
/** [specificity..., order] a wins over b in the cascade */
function later(a, b) {
  const i = a.findIndex((v, j) => v !== b[j]);
  return i >= 0 && a[i] > b[i];
}
/** padding-left of the k-th card at a viewport width, by specificity then source order. */
function cardPaddingLeft(k, width) {
  let best = null;
  for (const r of RULES) {
    if (r.media === -1 || (r.media !== null && width > r.media)) continue;
    const pl = leftPadding(r.decls);
    if (pl === undefined) continue;
    for (const s of r.sels) {
      const spec = cardMatch(s, k);
      if (!spec) continue;
      const key = [...spec, r.order];
      if (!best || later(key, best.key)) best = { key, pl };
    }
  }
  return best && best.pl;
}

test("four-sides cards: the same left padding for every card of a column, at every width", () => {
  const pads = (w) => [1, 2, 3, 4].map((k) => cardPaddingLeft(k, w));
  // 4 columns above 1040 px: the first card sits on the edge, the others are equal
  const wide = pads(1200);
  assert.equal(wide[0], "0");
  assert.ok(wide[1] === wide[2] && wide[2] === wide[3], `1200px: ${wide}`);
  // 2 columns down to 381 px: the left cards (1, 3) and the right cards (2, 4) match
  for (const w of [1040, 900, 761, 760, 600, 381]) {
    const p = pads(w);
    assert.equal(p[0], p[2], `${w}px: card 1 ${p[0]} vs card 3 ${p[2]}`);
    assert.equal(p[1], p[3], `${w}px: card 2 ${p[1]} vs card 4 ${p[3]}`);
  }
  // 1 column at 380 px and below
  const one = pads(360);
  assert.ok(one.every((x) => x === one[0]), `360px: ${one}`);
});

function luminance(hex) {
  const c = hex.replace("#", "").match(/../g).map((h) => parseInt(h, 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

test("link underlines are visible: every text-decoration-color has at least 3:1 against the background", () => {
  const root = RULES.find((r) => r.sels.includes(":root")).decls;
  const color = (v) => {
    const m = /^var\((--[\w-]+)\)$/.exec(v);
    return m ? color(root[m[1]]) : v;
  };
  const bg = color(root["--bg"]);
  const found = [];
  for (const r of RULES) {
    const v = r.decls["text-decoration-color"] ?? (/(^|\s)(#[0-9a-f]{6}|var\(--[\w-]+\))/i.exec(r.decls["text-decoration"] || "") || [])[2];
    if (!v) continue;
    const c = color(v);
    assert.match(c, /^#[0-9a-f]{6}$/i, `${r.sels.join(",")}: ${v}`);
    found.push(`${r.sels[0]} ${c} ${contrast(c, bg).toFixed(2)}:1`);
    assert.ok(contrast(c, bg) >= 3, `${r.sels.join(",")}: ${v} = ${c} is ${contrast(c, bg).toFixed(2)}:1 against ${bg}`);
  }
  assert.ok(found.length >= 1, "the inline link rule sets an underline colour");
});

// ---------------------------------------------------------------- brand mark, favicon, share images

const ACCENT = "#3DD68C";
/** The mark: a corner L in the text colour and the accent square. */
function checkMark(svg, size, where) {
  assert.equal(svg.attrs.class, "mk", where);
  assert.equal(svg.attrs.width, String(size), where);
  assert.equal(svg.attrs.height, String(size), where);
  assert.equal(svg.attrs.viewbox, "0 0 24 24", where); // the parser lowercases attribute names
  assert.equal(svg.attrs["aria-hidden"], "true", where);
  assert.equal(svg.attrs.focusable, "false", where);
  const paths = findAll(svg, (n) => n.tag === "path");
  assert.equal(paths.length, 1, where);
  assert.equal(paths[0].attrs.d, "M4 2.5V20h17.5", where);
  assert.equal(paths[0].attrs.stroke, "currentColor", where);
  const rects = findAll(svg, (n) => n.tag === "rect");
  assert.equal(rects.length, 1, `${where}: only the accent square, no frame or bars of the old mark`);
  assert.deepEqual([rects[0].attrs.x, rects[0].attrs.y, rects[0].attrs.width, rects[0].attrs.height], ["14", "5", "6", "6"], where);
  assert.equal(rects[0].attrs.fill.toUpperCase(), ACCENT, where);
  assert.equal(findAll(svg, (n) => n.tag === "circle").length, 0, `${where}: the old dot is gone`);
}

for (const p of PAGES) {
  test(`${p.url}: header and footer carry the brand mark (corner L and accent square)`, () => {
    const { html, tree } = page(out, p.url);
    const header = findAll(tree, (n) => n.tag === "header")[0];
    const footer = findAll(tree, (n) => n.tag === "footer")[0];
    const hm = findAll(header, (n) => n.tag === "svg" && n.attrs.class === "mk");
    const fm = findAll(footer, (n) => n.tag === "svg" && n.attrs.class === "mk");
    assert.equal(hm.length, 1);
    assert.equal(fm.length, 1);
    checkMark(hm[0], 22, "header");
    checkMark(fm[0], 16, "footer");
    assert.ok(!/mk-d/.test(html), "no trace of the old mark");
  });
}

test("the stylesheet has no rule left for the old mark", () => {
  assert.ok(!/mk-d/.test(CSS));
});

// Layouts of the old home and case pages that no page uses any more.
const RETIRED = ["lux", "cl", "sm-c", "two", "pdr", "pdr-3", "pdr-d", "also", "card-fig", "gms", "hq-s", "ow-m", "ab",
  "ep", "ep-k", "al", "als", "al-t", "ocs", "oc", "oc-i", "oc-t", "fth-n"];
test("the stylesheet has no rule left for the retired layouts, and no page uses them", () => {
  const html = PAGES.map((p) => page(out, p.url).html).join("\n");
  for (const c of RETIRED) {
    assert.ok(!new RegExp(`\\.${c}(?![\\w-])`).test(CSS), `site.css: .${c}`);
    assert.ok(!new RegExp(`class="(?:[^"]*\\s)?${c}(?:\\s[^"]*)?"`).test(html), `a page uses .${c}`);
  }
});

test("every card is a link: no rule left for cards without a page", () => {
  const html = PAGES.map((p) => page(out, p.url).html).join("\n");
  assert.ok(!/<div class="cc[ "]/.test(html), "a card without a link");
  assert.ok(!/div\.cc\b/.test(CSS), "site.css: div.cc");
});

test("data-nomd label classes: every one is in use on a built page", () => {
  const html = PAGES.map((p) => page(out, p.url).html).join("\n")
    + [...ARTICLES, ...PROJECTS].map((a) => page(out, a.url).html).join("\n");
  for (const c of NOMD_CLASSES) {
    assert.ok(new RegExp(`class="(?:[^"]*\\s)?${c}(?:\\s[^"]*)?"[^>]*data-nomd`).test(html), `.${c} with data-nomd`);
  }
});

const FAVICON_SRC = fileURLToPath(new URL("../src/assets/favicon.svg", import.meta.url));
test("favicon: the mark on a dark tile, accent square, no comment, no external resource", () => {
  for (const f of [FAVICON_SRC, join(out, "assets", "favicon.svg")]) {
    const svg = readFileSync(f, "utf-8");
    assert.ok(!svg.includes("<!--"), `${f}: no XML comment`);
    assert.ok(svg.toUpperCase().includes(ACCENT), `${f}: accent square`);
    assert.match(svg, /<path d="M8 6\.5V24\.5h17\.5"/, `${f}: corner L`);
    assert.ok(!/<circle/.test(svg), `${f}: not the old mark`);
    assert.ok(!/href=|url\(/.test(svg), `${f}: no external resource`);
  }
});

/** Chunks of a PNG file: [{ type, data }]. Throws if it is not a PNG. */
function pngChunks(buf) {
  assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], "PNG signature");
  const chunks = [];
  for (let i = 8; i < buf.length;) {
    const len = buf.readUInt32BE(i);
    chunks.push({ type: buf.toString("latin1", i + 4, i + 8), data: buf.subarray(i + 8, i + 8 + len) });
    i += 12 + len;
  }
  return chunks;
}
const OG_IMAGES = ["og-home.png", "og-nephelos.png", "og-luxottica.png"];
// Chunks that would carry text, camera data or a timestamp into a public file
const METADATA_CHUNKS = ["tEXt", "iTXt", "zTXt", "eXIf", "tIME"];

test("share images: in the build, PNG 1200x630, no metadata chunk", () => {
  const src = fileURLToPath(new URL("../src/assets/og/", import.meta.url));
  assert.deepEqual(readdirSync(src).sort(), [...OG_IMAGES].sort());
  for (const name of OG_IMAGES) {
    const f = join(out, "assets", "og", name);
    assert.ok(existsSync(f), `${f} missing`);
    const chunks = pngChunks(readFileSync(f));
    assert.equal(chunks[0].type, "IHDR", name);
    assert.deepEqual([chunks[0].data.readUInt32BE(0), chunks[0].data.readUInt32BE(4)], [1200, 630], name);
    assert.equal(chunks.at(-1).type, "IEND", name);
    const meta = chunks.map((c) => c.type).filter((t) => METADATA_CHUNKS.includes(t));
    assert.deepEqual(meta, [], `${name} carries metadata`);
  }
});
