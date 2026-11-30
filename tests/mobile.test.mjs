// node --test   The phone layout: a one-row sticky header whose menu is a <details> (no script), the folded parts of
// the home and case pages, the Older/Newer links of the articles, image captions with a full size link, and the CSS
// rules that make them work below 1040 px while the desktop keeps everything open.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PAGES, ARTICLES, PROJECTS, CONFIG, buildTemp, cleanup, page, findAll, textOf, norm, mdFile,
} from "./helpers.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const CSS = readFileSync(join(ROOT, "src", "assets", "site.css"), "utf-8").replace(/\/\*[\s\S]*?\*\//g, "");
const CSP = "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'";
const NAV = [
  ["Engineer", "#engineer"], ["Founder", "/founder"], ["Sovereignty", "/nephelos"], ["Investor", "/investor"],
  ["Writing", "#writing"], ["About", "/about"], ["Work with me", "/work-with-me"],
];
const ALL = [...PAGES, ...ARTICLES, ...PROJECTS];

let out;
before(() => {
  out = buildTemp();
});
after(cleanup);

const classes = (n) => (n.attrs.class || "").split(/\s+/).filter(Boolean);
const byClass = (tree, c) => findAll(tree, (n) => classes(n).includes(c));
const tag = (tree, t) => findAll(tree, (n) => n.tag === t);
const summaryText = (details) => norm(textOf(details.children.find((c) => typeof c !== "string" && c.tag === "summary")));

/** The body of the first `@media (<query>)` block of the stylesheet. */
function mediaBlock(query) {
  const at = CSS.indexOf(`@media ${query}{`);
  assert.ok(at >= 0, `no @media ${query}`);
  let depth = 0;
  for (let i = CSS.indexOf("{", at); i < CSS.length; i++) {
    depth += CSS[i] === "{" ? 1 : CSS[i] === "}" ? -1 : 0;
    if (!depth) return CSS.slice(CSS.indexOf("{", at) + 1, i);
  }
  throw new Error("unbalanced braces");
}
/** The declarations of the rules of `css` (no nested blocks) whose selector list includes `sel`. */
function declsOf(css, sel) {
  const decls = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1].split(",").map((s) => s.trim()).includes(sel)) decls.push(m[2]);
  }
  return decls.join(";");
}
const topLevel = () => CSS.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");

// ---------------------------------------------------------------- header and menu

for (const p of ALL) {
  const url = p.url;
  test(`${url}: one sticky-header menu, a <details> with every nav item, and no script but JSON-LD`, () => {
    const { tree, html } = page(out, url);
    const header = tag(tree, "header")[0];
    const menus = tag(header, "details");
    assert.equal(menus.length, 1, "one <details> in the header");
    assert.ok(classes(menus[0]).includes("mn"));
    assert.equal(summaryText(menus[0]), "Menu", "the summary is labelled Menu");
    const links = tag(menus[0], "a").map((a) => [norm(textOf(a)).replace(/^\d+ /, ""), a.attrs.href]);
    for (const [name, href] of NAV) {
      assert.ok(links.some(([t, h]) => t === name && h.endsWith(href)), `${name} -> ${href} in the menu: ${JSON.stringify(links)}`);
    }
    assert.ok(!/<script(?![^>]*type="application\/ld\+json")/i.test(html), "no script but JSON-LD");
    assert.ok(!/\son[a-z]+=/i.test(html.replace(/<script[\s\S]*?<\/script>/g, "")), "no event handler attribute");
    const csp = findAll(tree, (n) => n.tag === "meta" && n.attrs["http-equiv"] === "Content-Security-Policy");
    assert.deepEqual(csp.map((n) => n.attrs.content), [CSP], "CSP unchanged");
  });
}

test("menu links to sections of the home load a new document, so the open menu is not left over the page", () => {
  for (const p of [PAGES.find((x) => x.url === "/"), ...PAGES.filter((x) => x.url !== "/")]) {
    const { tree } = page(out, p.url);
    const menu = tag(tag(tree, "header")[0], "details")[0];
    const here = new URL(p.url, CONFIG.siteUrl);
    const seen = new Set();
    for (const a of tag(menu, "a").filter((x) => (x.attrs.href || "").includes("#"))) {
      const u = new URL(a.attrs.href, here);
      assert.equal(u.pathname, "/", a.attrs.href);
      assert.ok(u.search, `${a.attrs.href}: a query, so the link is not a same-document jump from the home`);
      const doc = u.pathname + u.search;
      assert.notEqual(doc, here.pathname + here.search);
      assert.ok(!seen.has(doc), `${a.attrs.href}: each section has its own document URL`);
      seen.add(doc);
    }
    assert.ok(seen.size >= 2, "Engineer and Writing");
  }
});

test("css: below 1040 px the header stays sticky, the desktop nav folds into the menu", () => {
  const tablet = mediaBlock("(max-width:1040px)");
  assert.match(declsOf(tablet, ".hd"), /position:sticky/);
  assert.ok(!/position:static/.test(declsOf(CSS, ".hd")) && !/position:static/.test(declsOf(tablet, ".hd")), "no static header");
  assert.match(declsOf(topLevel(), ".mn"), /display:none/, "the menu is hidden on desktop");
  assert.match(declsOf(tablet, ".mn"), /display:block/, "and shown below 1040 px");
  assert.match(tablet, /min-height:56px/, "a 56 px header row");
  assert.match(declsOf(tablet, ".mn-1 a"), /min-height:56px/, "56 px rows in the panel");
  assert.match(declsOf(tablet, ".mn-1 a"), /font-size:22px/, "22 px names in the panel");
});

test("css: the folded parts open on desktop (::details-content) and close below 1040 px", () => {
  const desk = mediaBlock("(min-width:1041px)");
  assert.match(desk, /\.dt::details-content\{[^}]*content-visibility:visible/);
  assert.match(declsOf(desk, ".dt>summary"), /display:none/);
});

test("css: lists in article and archive bodies get the green dash of the case pages", () => {
  const d = declsOf(CSS, ".art-b ul>li::before");
  assert.match(d, /background:var\(--ac\)/);
  assert.match(declsOf(CSS, ".art-b ol>li"), /list-style:decimal/);
});

// ---------------------------------------------------------------- home

test("home: each case shows title, Result and Read the case; Problem and What I did fold into a <details>", () => {
  const { tree } = page(out, "/");
  const cases = [...byClass(tree, "lux"), ...byClass(tree, "sm-c")];
  assert.equal(cases.length, 3);
  for (const c of cases) {
    const det = tag(c, "details");
    assert.equal(det.length, 1);
    assert.ok(classes(det[0]).includes("dt"));
    assert.equal(summaryText(det[0]), "Problem and what I did");
    assert.deepEqual(tag(det[0], "h4").map((h) => norm(textOf(h))), ["Problem", "What I did"]);
    const outside = tag(c, "h4").filter((h) => !findAll(det[0], (n) => n === h).length).map((h) => norm(textOf(h)));
    assert.deepEqual(outside, ["Result"]);
    assert.ok(tag(c, "a").some((a) => norm(textOf(a)) === "Read the case"));
  }
});

test("home: Writing shows four articles, then the older ones in a <details> with their count", () => {
  const { tree } = page(out, "/");
  const sec = findAll(tree, (n) => n.tag === "section" && n.attrs.id === "writing")[0];
  const lists = byClass(sec, "ow");
  assert.equal(lists.length, 2);
  assert.equal(tag(lists[0], "li").length, 4);
  const det = tag(sec, "details");
  assert.equal(det.length, 1);
  assert.ok(classes(det[0]).includes("dt"));
  assert.equal(summaryText(det[0]), `Show ${ARTICLES.length - 4} older articles`);
  assert.equal(tag(det[0], "li").length, ARTICLES.length - 4);
  assert.equal(lists[1].attrs.start, "5");
  const md = readFileSync(mdFile(out, "/"), "utf-8");
  assert.ok(!md.includes("older articles") && !md.includes("Problem and what I did"), "summaries stay out of the markdown");
  assert.ok(md.includes(`5. [`), "the second list goes on numbering at 5");
});

// ---------------------------------------------------------------- case pages

for (const url of ["/work/luxottica", "/work/flight-simulator", "/work/hololens"]) {
  test(`${url}: Problem, What I did and Result in an "At a glance" <details>`, () => {
    const { tree } = page(out, url);
    const aside = byClass(tree, "cs-a")[0];
    const det = tag(aside, "details");
    assert.equal(det.length, 1);
    assert.ok(classes(det[0]).includes("dt"));
    assert.equal(summaryText(det[0]), "At a glance");
    assert.deepEqual(tag(det[0], "h2").map((h) => norm(textOf(h))), ["Problem", "What I did", "Result"]);
    assert.ok(!readFileSync(mdFile(out, url), "utf-8").includes("At a glance"));
  });
}

// ---------------------------------------------------------------- articles

ARTICLES.forEach((a, i) => {
  test(`${a.url}: Older, Newer and All writing at the end of the article`, () => {
    const { tree } = page(out, a.url);
    const nav = findAll(tree, (n) => n.tag === "nav" && n.attrs["aria-label"] === "More writing");
    assert.equal(nav.length, 1);
    const links = tag(nav[0], "a").map((x) => ({ href: x.attrs.href, text: norm(textOf(x)) }));
    const older = links.find((l) => l.text.startsWith("Older"));
    const newer = links.find((l) => l.text.startsWith("Newer"));
    if (i < ARTICLES.length - 1) assert.equal(older && older.href, ARTICLES[i + 1].url);
    else assert.equal(older, undefined);
    if (i > 0) assert.equal(newer && newer.href, ARTICLES[i - 1].url);
    else assert.equal(newer, undefined);
    if (older) assert.ok(older.text.includes(ARTICLES[i + 1].title));
    assert.ok(links.some((l) => l.text === "All writing" && l.href === "/#writing"));
  });
});

test("archive pages have no Older/Newer links", () => {
  for (const p of PROJECTS) {
    assert.equal(findAll(page(out, p.url).tree, (n) => n.attrs && n.attrs["aria-label"] === "More writing").length, 0);
  }
});

test("article and archive images: a caption with a Full size link to the largest file", () => {
  let n = 0;
  for (const p of [...ARTICLES, ...PROJECTS]) {
    const { tree } = page(out, p.url);
    const body = byClass(tree, "art-b")[0];
    for (const fig of tag(body, "figure")) {
      const img = tag(fig, "img")[0];
      if (!img) continue;
      const cap = byClass(fig, "fz");
      assert.equal(cap.length, 1, `${p.url}: ${img.attrs.src}`);
      const link = tag(cap[0], "a");
      assert.equal(link.length, 1);
      assert.equal(link[0].attrs.href, img.attrs.src);
      assert.equal(norm(textOf(link[0])), "Full size");
      n++;
    }
    const md = readFileSync(mdFile(out, p.url), "utf-8");
    assert.ok(!md.includes("Full size"), `${p.url}: no caption in the markdown copy`);
  }
  assert.ok(n >= 20, `${n} figures`);
});

// ---------------------------------------------------------------- contact

test("contact: email and Book a call are buttons, LinkedIn and GitHub plain links on the phone", () => {
  const { tree } = page(out, "/");
  const ct = findAll(tree, (n) => n.attrs && n.attrs.id === "contact")[0];
  const rel = tag(ct, "a").filter((a) => a.attrs.rel === "me");
  assert.equal(rel.length, 2);
  for (const a of rel) assert.ok(classes(a).includes("ln"), norm(textOf(a)));
  const phone = mediaBlock("(max-width:760px)");
  assert.match(phone, /\.ct \.cta \.ln\{[^}]*background:none/);
});
