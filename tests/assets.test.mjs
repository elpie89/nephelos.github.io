// node --test   The stylesheet: four-sides cards padded consistently at every width, link underlines visible.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const CSS = readFileSync(fileURLToPath(new URL("../src/assets/site.css", import.meta.url)), "utf-8");

/** Rules of a stylesheet: { media: null (always) | max-width in px | -1 (another media query), sels, decls, order }. */
function parseCss(css) {
  const rules = [];
  let order = 0;
  const decls = (s) => Object.fromEntries(s.split(";").map((d) => d.split(":")).filter((d) => d.length >= 2)
    .map(([k, ...v]) => [k.trim(), v.join(":").trim()]));
  const read = (str, media) => {
    let j = 0;
    while (j < str.length) {
      const open = str.indexOf("{", j);
      if (open < 0) break;
      const sel = str.slice(j, open).trim();
      if (sel.startsWith("@")) {
        let depth = 1;
        let k = open + 1;
        for (; depth && k < str.length; k++) depth += str[k] === "{" ? 1 : str[k] === "}" ? -1 : 0;
        const m = /^@media\s*\(max-width:\s*(\d+)px\)$/.exec(sel);
        if (sel.startsWith("@media")) read(str.slice(open + 1, k - 1), m ? +m[1] : -1);
        j = k;
      } else {
        const close = str.indexOf("}", open);
        rules.push({ media, sels: sel.split(",").map((s) => s.trim()), decls: decls(str.slice(open + 1, close)), order: order++ });
        j = close + 1;
      }
    }
  };
  read(css.replace(/\/\*[\s\S]*?\*\//g, ""), null);
  return rules;
}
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
