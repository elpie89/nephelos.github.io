// Shared helpers for the tests: build into a temp dir, read files, list pages.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, statSync, existsSync, rmSync } from "node:fs";
import { join, extname, relative } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { build, parseHtml, findAll, textOf, TEXT_EXT } from "../build.mjs";

export const FIXTURES = fileURLToPath(new URL("./fixtures/", import.meta.url));
export const PAGES = JSON.parse(readFileSync(join(FIXTURES, "pages.json"), "utf-8"));
// The imported articles of the old blog (newest first), and every old URL with the page it now redirects to
export const ARTICLES = JSON.parse(readFileSync(join(FIXTURES, "articles.json"), "utf-8"));
// The project pages of the old portfolio (newest first), archived under /work/archive/
export const PROJECTS = JSON.parse(readFileSync(join(FIXTURES, "projects.json"), "utf-8"));
export const REDIRECTS = [...ARTICLES, ...PROJECTS].map((a) => ({ from: a.oldPath, to: a.url }))
  .concat({ from: "/writing/", to: "/#writing" }, { from: "/portfolio/", to: "/work/hololens" });
/** The built file of an old URL ending in a slash: GitHub Pages serves /x/ from x/index.html. */
export const redirectFile = (out, from) => join(out, from.slice(1), "index.html");
export const CONFIG = JSON.parse(readFileSync(fileURLToPath(new URL("../config.json", import.meta.url)), "utf-8"));

const dirs = [];
/** Builds the site into a fresh temp dir, with `override` merged into config.json. */
export function buildTemp(override = {}) {
  const base = mkdtempSync(join(tmpdir(), "plsite-"));
  dirs.push(base);
  const out = join(base, "dist");
  const config = { ...CONFIG, ...override, flags: { ...CONFIG.flags, ...(override.flags || {}) } };
  build({ out, config });
  return out;
}
export function cleanup() {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
}

export function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}
export const textFiles = (dir) => [...walk(dir)].filter((f) => TEXT_EXT.has(extname(f))).map((f) => ({
  file: relative(dir, f),
  text: readFileSync(f, "utf-8"),
}));

// GitHub Pages layout: /about is served from about.html with no redirect (a directory would get a 301 to /about/)
export const htmlPath = (out, url) => join(out, url === "/" ? "index.html" : `${url.slice(1)}.html`);
export const mdFile = (out, url) => join(out, url === "/" ? "index.md" : `${url.slice(1)}.md`);
export function page(out, url) {
  const html = readFileSync(htmlPath(out, url), "utf-8");
  return { html, tree: parseHtml(html) };
}
export const parseHtmlFile = (file) => parseHtml(readFileSync(file, "utf-8"));
export const all = (tree, tag) => findAll(tree, (n) => n.tag === tag);
export const norm = (s) => s.replace(/\s+/g, " ").trim();

// Block elements: a text extractor (a crawler, a reader view, copy-paste without CSS) breaks the line around them.
const BLOCKS = new Set(["main", "section", "article", "aside", "header", "footer", "div", "nav", "figure", "p", "ul", "ol",
  "li", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "dl", "dt", "dd", "br", "table", "tr", "td", "th"]);
/** Plain text as a CSS-less extractor sees it: line breaks around block elements only, inline elements glued. */
export function plainText(node) {
  if (typeof node === "string") return textOf(node);
  if (["svg", "style", "script", "head"].includes(node.tag)) return "";
  const inner = node.children.map(plainText).join("");
  return BLOCKS.has(node.tag) ? `\n${inner}\n` : inner;
}
/** The text of a markdown copy without its markup: escapes, bold markers and link targets removed. */
export const mdPlain = (md) => norm(md
  .replace(/\[((?:\\.|[^\]\\])*)\]\([^)\s]*\)/g, "$1")
  .replace(/\\([\\*_[\]`])/g, "$1")
  .replace(/\*\*/g, "")
  .replace(/^#+ /gm, ""));
export { textOf, findAll, existsSync };
/**
 * A built page without what the build adds to an imported body: the captions and layout classes of its figures, and
 * the language header and the colors of its code blocks. What is left is the imported body.
 */
export const withoutCaptions = (html) => html
  .replace(/<span class="tk-[a-z]">([^<]*)<\/span>/g, "$1")
  .replace(/<figcaption class="fz" data-nomd>[\s\S]*?<\/figcaption>/g, "")
  .replace(/<figure class="fg (?:col|wide|pair)">/g, "<figure>")
  .replace(/<div class="cb"><span class="cb-h" aria-hidden="true">[\w+-]+<\/span>/g, "")
  .replace(/<\/pre><\/div>/g, "</pre>");

/**
 * The redirect page left at an old URL `from`: an immediate refresh to `to`, its canonical URL, noindex, a visible link
 * and the CSP.
 */
export function checkRedirect(out, from, to) {
  const file = redirectFile(out, from);
  assert.ok(existsSync(file), `${from} -> missing ${relative(out, file)}`);
  const html = readFileSync(file, "utf-8");
  const tree = parseHtml(html);
  const refresh = findAll(tree, (n) => n.tag === "meta" && (n.attrs["http-equiv"] || "").toLowerCase() === "refresh");
  assert.deepEqual(refresh.map((n) => n.attrs.content), [`0; url=${to}`], from);
  assert.deepEqual(findAll(tree, (n) => n.tag === "link" && n.attrs.rel === "canonical").map((n) => n.attrs.href),
    [CONFIG.siteUrl + to]);
  assert.deepEqual(headTag(tree, "meta", "name", "robots").map((n) => n.attrs.content), ["noindex"]);
  const links = findAll(tree, (n) => n.tag === "a" && n.attrs.href === to);
  assert.equal(links.length, 1, "a visible link to the new page");
  assert.match(html, /^<!doctype html>\n<html lang="en">/);
  assert.ok(findAll(tree, (n) => n.tag === "meta" && n.attrs["http-equiv"] === "Content-Security-Policy").length === 1, "CSP");
}

/** The meta/link element whose attribute `key` equals `value`. */
export function headTag(tree, tag, key, value) {
  return findAll(tree, (n) => n.tag === tag && n.attrs[key] === value);
}

const isFile = (p) => existsSync(p) && statSync(p).isFile();
/**
 * Resolves a site-relative URL to the built file GitHub Pages serves for it WITHOUT a redirect, or null: the file
 * itself, or <path>.html for an extensionless path. A URL that only a directory index could answer (/x -> x/index.html)
 * is a redirect to /x/ on Pages, so it does not count as resolved.
 */
export function resolveInternal(out, href) {
  const path = decodeURI(href.split("#")[0].split("?")[0]);
  if (path === "" || path === "/") return join(out, "index.html");
  if (path.endsWith("/")) return null;
  const direct = join(out, path.slice(1));
  if (isFile(direct)) return direct;
  return isFile(`${direct}.html`) ? `${direct}.html` : null;
}

/** Rules of a stylesheet: { media: null (always) | max-width in px | -1 (another media query), sels, decls, order }. */
export function parseCss(css) {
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

/**
 * Specificity [ids, classes, types] of `sel` on the element `chain[chain.length - 1]` (chain: the element and its
 * ancestors, root first), or null when it does not match. Only tags, classes, descendant and child combinators and a
 * trailing pseudo-element are understood; any other selector is reported as `undefined` (not understood).
 */
export function selectorMatch(sel, chain, { pseudo = null } = {}) {
  const parts = sel.replace(/\s*>\s*/g, " > ").trim().split(/\s+/);
  const last = parts[parts.length - 1];
  const pm = /::?([\w-]+)$/.exec(last);
  if ((pm ? pm[1] : null) !== pseudo) return null;
  if (pm) parts[parts.length - 1] = last.slice(0, pm.index);
  const compounds = [];
  for (const p of parts) {
    if (p === ">") {
      compounds.push(">");
      continue;
    }
    const m = /^([a-z][a-z0-9]*)?((?:\.[\w-]+)*)$/.exec(p);
    if (!m || (!m[1] && !m[2])) return undefined;
    compounds.push({ tag: m[1] || null, classes: m[2].split(".").filter(Boolean) });
  }
  const hit = (c, n) => (!c.tag || n.tag === c.tag)
    && c.classes.every((k) => (n.attrs.class || "").split(/\s+/).includes(k));
  // match right to left
  let i = chain.length - 1;
  let k = compounds.length - 1;
  if (!hit(compounds[k], chain[i])) return null;
  for (k--, i--; k >= 0; k--) {
    if (compounds[k] === ">") {
      k--;
      if (i < 0 || !hit(compounds[k], chain[i])) return null;
      i--;
      continue;
    }
    while (i >= 0 && !hit(compounds[k], chain[i])) i--;
    if (i < 0) return null;
    i--;
  }
  const real = compounds.filter((c) => c !== ">");
  return [0, real.reduce((a, c) => a + c.classes.length, 0), real.filter((c) => c.tag).length + (pm ? 1 : 0)];
}

/**
 * The computed value of `prop` for an element (its ancestor chain, root first) at a viewport width, by media,
 * specificity and source order. `shorthand(decls)` may read the value from a shorthand property.
 */
export function cascade(rules, chain, width, prop, { pseudo = null, shorthand = () => undefined } = {}) {
  let best = null;
  for (const r of rules) {
    if (r.media === -1 || (r.media !== null && width > r.media)) continue;
    const v = r.decls[prop] ?? shorthand(r.decls);
    if (v === undefined) continue;
    for (const s of r.sels) {
      const spec = selectorMatch(s, chain, { pseudo });
      if (!spec) continue;
      const key = [...spec, r.order];
      const j = best ? key.findIndex((x, l) => x !== best.key[l]) : 0;
      if (!best || (j >= 0 && key[j] > best.key[j])) best = { key, value: v };
    }
  }
  return best?.value;
}
