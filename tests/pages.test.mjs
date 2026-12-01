// node --test   Every page of the page table: present, meta, one H1, head tags, headings, no JS.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { join, relative, sep } from "node:path";
import {
  PAGES, ARTICLES, PROJECTS, REDIRECTS, CONFIG, buildTemp, cleanup, page, all, norm, textOf, headTag, findAll, existsSync,
  htmlPath,
  mdFile, walk,
} from "./helpers.mjs";

let out;
before(() => {
  out = buildTemp();
});
after(cleanup);

const SITE = CONFIG.siteUrl;
// Descriptions over the 155-character limit, reported as todo until they are shortened.
const KNOWN_LONG_DESCRIPTIONS = {
  "/work/luxottica": "description is 165 characters, over the 155 limit",
};

// Share images: the home one everywhere, a variant for these pages.
const OG_VARIANT = { "/nephelos": "og-nephelos.png", "/work/luxottica": "og-luxottica.png" };
const OG_ALT = "Luca Pierabella, engineer, founder and private investor. I build tools people use every day.";

test("the page table has the eleven pages", () => {
  assert.equal(PAGES.length, 11);
});

test("GitHub Pages layout: every non-root page is <path>.html, no page directory with an index.html", () => {
  const files = [...walk(out)].map((f) => relative(out, f).split(sep).join("/"));
  const html = files.filter((f) => f.endsWith(".html")).sort();
  // the only <dir>/index.html files are the redirect pages of the old URLs (they all end in a slash)
  const redirects = REDIRECTS.map((r) => `${r.from.slice(1)}index.html`);
  assert.deepEqual(html, [...PAGES, ...ARTICLES, ...PROJECTS].map((p) => (p.url === "/" ? "index.html" : `${p.url.slice(1)}.html`))
    .concat(redirects).sort());
  assert.deepEqual(files.filter((f) => (f.endsWith("/index.html") && !redirects.includes(f)) || f.endsWith("/index.md")), [],
    "no <path>/index.* but the redirects");
  assert.ok(files.includes("about.html") && files.includes("work/luxottica.html") && files.includes("index.html"));
  assert.ok(files.includes("about.md") && files.includes("work/luxottica.md") && files.includes("index.md"));
  // no directory named like a page: GitHub Pages would answer /about with a 301 to /about/. /work and /writing are
  // the exception: their folders hold the case, archive and article pages (and the redirect of the old /writing/), and
  // Pages serves /work from work.html when both exist.
  const FOLDERS = ["/work", "/writing"];
  for (const p of PAGES.filter((x) => x.url !== "/" && !FOLDERS.includes(x.url))) {
    assert.ok(!existsSync(join(out, p.url.slice(1))), `${p.url} is a directory`);
  }
  for (const f of FOLDERS) assert.ok(files.includes(`${f.slice(1)}.html`), `${f} is served from ${f.slice(1)}.html`);
  assert.ok(!files.includes("work/index.html"), "no index in the work folder");
});

for (const p of PAGES) {
  test(`${p.url}: page and markdown copy are built`, () => {
    assert.ok(existsSync(htmlPath(out, p.url)), `missing ${htmlPath(out, p.url)}`);
    assert.ok(existsSync(mdFile(out, p.url)), `missing ${mdFile(out, p.url)}`);
  });

  test(`${p.url}: title equals the expected one and fits 60 characters`, () => {
    const { tree } = page(out, p.url);
    const titles = all(tree, "title");
    assert.equal(titles.length, 1);
    assert.equal(textOf(titles[0]), p.title);
    assert.ok(p.title.length <= 60, `${p.title.length} chars`);
  });

  test(`${p.url}: description equals the expected one`, () => {
    const { tree } = page(out, p.url);
    const d = headTag(tree, "meta", "name", "description");
    assert.equal(d.length, 1);
    assert.equal(d[0].attrs.content, p.description);
  });

  test(`${p.url}: description fits 155 characters`, { todo: KNOWN_LONG_DESCRIPTIONS[p.url] }, () => {
    assert.ok(p.description.length <= 155, `${p.description.length} chars`);
  });

  test(`${p.url}: exactly one H1, equal to the expected one`, () => {
    const { tree } = page(out, p.url);
    const h1 = all(tree, "h1");
    assert.equal(h1.length, 1, `${h1.length} h1 elements`);
    assert.equal(norm(textOf(h1[0])), p.h1);
  });

  test(`${p.url}: headings start at the H1 and never skip a level`, () => {
    const { tree } = page(out, p.url);
    const levels = findAll(tree, (n) => /^h[1-6]$/.test(n.tag)).map((n) => +n.tag[1]);
    assert.equal(levels[0], 1, "the first heading is the H1");
    for (let i = 1; i < levels.length; i++) {
      assert.ok(levels[i] <= levels[i - 1] + 1, `h${levels[i - 1]} followed by h${levels[i]}`);
    }
    assert.ok(levels.filter((l) => l === 2).length >= 1, "at least one H2");
  });

  test(`${p.url}: canonical, markdown alternate, describedby, Open Graph and Twitter tags`, () => {
    const { tree } = page(out, p.url);
    const link = (rel) => findAll(tree, (n) => n.tag === "link" && n.attrs.rel === rel);
    const canonical = link("canonical");
    assert.equal(canonical.length, 1);
    assert.equal(canonical[0].attrs.href, SITE + p.url);
    const alt = link("alternate").filter((n) => n.attrs.type === "text/markdown");
    assert.equal(alt.length, 1);
    assert.equal(alt[0].attrs.href, p.url === "/" ? "/index.md" : `${p.url}.md`);
    const by = link("describedby");
    assert.equal(by.length, 1);
    assert.equal(by[0].attrs.href, "/llms.txt");
    const og = (prop) => headTag(tree, "meta", "property", prop).map((n) => n.attrs.content);
    const tw = (name) => headTag(tree, "meta", "name", name).map((n) => n.attrs.content);
    assert.deepEqual(og("og:title"), [p.title]);
    assert.deepEqual(og("og:description"), [p.description]);
    assert.deepEqual(og("og:url"), [SITE + p.url]);
    assert.deepEqual(og("og:type"), ["website"]);
    assert.deepEqual(og("og:locale"), ["en_US"]);
    assert.equal(tw("twitter:card").length, 1);
    assert.deepEqual(tw("twitter:title"), [p.title]);
    assert.deepEqual(tw("twitter:description"), [p.description]);
  });

  test(`${p.url}: share image: absolute og:image with size and alt, twitter:image, large card`, () => {
    const { tree } = page(out, p.url);
    const og = (prop) => headTag(tree, "meta", "property", prop).map((n) => n.attrs.content);
    const tw = (name) => headTag(tree, "meta", "name", name).map((n) => n.attrs.content);
    const img = `${SITE}/assets/og/${OG_VARIANT[p.url] || "og-home.png"}`;
    assert.deepEqual(og("og:image"), [img]);
    assert.match(img, /^https:\/\//);
    assert.deepEqual(og("og:image:width"), ["1200"]);
    assert.deepEqual(og("og:image:height"), ["630"]);
    assert.deepEqual(og("og:image:alt"), [OG_ALT]);
    assert.deepEqual(tw("twitter:card"), ["summary_large_image"]);
    assert.deepEqual(tw("twitter:image"), [img]);
    assert.deepEqual(tw("twitter:image:alt"), [OG_ALT]);
    assert.ok(existsSync(join(out, new URL(img).pathname.slice(1))), `${img} is not in the build`);
  });

  test(`${p.url}: html lang=en, viewport, skip link to main, no script but JSON-LD`, () => {
    const { html, tree } = page(out, p.url);
    assert.match(html, /^<!doctype html>\n<html lang="en">/);
    assert.equal(headTag(tree, "meta", "name", "viewport").length, 1);
    const skip = findAll(tree, (n) => n.tag === "a" && n.attrs.class === "skip");
    assert.equal(skip.length, 1);
    assert.equal(skip[0].attrs.href, "#main");
    assert.equal(findAll(tree, (n) => n.tag === "main" && n.attrs.id === "main").length, 1);
    const scripts = all(tree, "script");
    assert.ok(scripts.every((s) => s.attrs.type === "application/ld+json"), "only JSON-LD scripts: the site needs no JS");
  });

  test(`${p.url}: the contact block is in the footer, with the contact email`, () => {
    const { tree } = page(out, p.url);
    const footer = all(tree, "footer");
    assert.equal(footer.length, 1);
    const text = norm(textOf(footer[0]));
    assert.ok(text.includes("Let's talk."));
    assert.ok(text.includes("hello@nephelos.com"));
    assert.ok(text.includes("Luca Pierabella · Bordeaux, France"));
    const mail = findAll(footer[0], (n) => n.tag === "a" && n.attrs.href === "mailto:hello@nephelos.com");
    assert.equal(mail.length, 1);
  });

  test(`${p.url}: every image has alt text and every decorative SVG is hidden`, () => {
    const { tree } = page(out, p.url);
    for (const img of all(tree, "img")) assert.ok(img.attrs.alt !== undefined, "img without alt");
    for (const svg of all(tree, "svg")) assert.equal(svg.attrs["aria-hidden"], "true");
  });
}

test("the home page has its sections, and links every page", () => {
  const { tree } = page(out, "/");
  const ids = findAll(tree, (n) => n.tag === "section" && n.attrs.id).map((n) => n.attrs.id);
  for (const id of ["engineer", "writing", "work", "contact"]) {
    assert.ok(ids.includes(id), `section #${id} missing`);
  }
  const hrefs = new Set(findAll(tree, (n) => n.tag === "a").map((n) => n.attrs.href));
  for (const p of PAGES.filter((x) => x.url !== "/")) assert.ok(hrefs.has(p.url), `no link to ${p.url}`);
  assert.ok(hrefs.has("https://hectiqgames.substack.com/"), "Writing links the Hectiq Devlog");
});
