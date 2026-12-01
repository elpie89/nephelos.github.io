// node --test   The project pages of the old portfolio: one page per project at /work/archive/<slug>, a redirect page
// at every old URL (/portfolio/<file name>/), the links from the case pages, and the images (WebP + fallback, sizes,
// alt, no metadata). The text is Luca's own, imported as it was published: it is checked against its source in
// src/archive/, not against the copy fixture of the site pages. The videos of the old pages were YouTube and Vimeo
// frames: the site loads nothing remote, so each one is a plain link.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import {
  PROJECTS, ARTICLES, CONFIG, buildTemp, cleanup, page, findAll, textOf, norm, mdFile, existsSync, headTag,
  checkRedirect, redirectFile, walk,
  withoutCaptions,
} from "./helpers.mjs";
import { checkImages, checkImageDir, imageSize, isAnimatedWebp } from "./images.mjs";

let out;
before(() => {
  out = buildTemp();
});
after(cleanup);

const SITE = CONFIG.siteUrl;
const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const INDEX = JSON.parse(readFileSync(join(SRC, "archive", "projects.json"), "utf-8"));
const PAGES = JSON.parse(readFileSync(join(SRC, "pages.json"), "utf-8"));
const slugOf = (url) => url.slice("/work/archive/".length);
const classes = (n) => (n.attrs.class || "").split(/\s+/).filter(Boolean);
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
  "November", "December"];
const monthYear = (iso) => `${MONTHS[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}`;
const BODY_HASHES = JSON.parse(readFileSync(new URL("./fixtures/archive-bodies.json", import.meta.url), "utf-8"));
const body = (url) => readFileSync(join(SRC, "archive", `${slugOf(url)}.html`), "utf-8").replace(/\n$/, "");
const externalLinks = (tree) => findAll(tree, (n) => n.tag === "a" && /^https?:/.test(n.attrs.href || ""));
// The label of a video link, from its host
const videoLabel = (href) => (new URL(href).hostname === "vimeo.com" ? "Video on Vimeo" : "Video on YouTube");
const VIDEO_MD = /\[Video on YouTube\]\(https:\/\/www\.youtube\.com\/watch\?v=|\[Video on Vimeo\]\(https:\/\/vimeo\.com\/\d+\)/g;

test("the fourteen project pages of the old portfolio, newest first, are the ones of src/archive/projects.json", () => {
  assert.equal(PROJECTS.length, 14);
  const dates = PROJECTS.map((p) => p.date);
  assert.deepEqual(dates, [...dates].sort().reverse(), "newest first");
  const pagePath = (id) => PAGES.find((p) => p.id === id).path;
  assert.deepEqual(INDEX.map((p) => ({ url: `/work/archive/${p.slug}`, title: p.title, date: p.date, lang: p.lang,
    oldPath: p.oldPath, parent: pagePath(p.parent) })),
  PROJECTS.map(({ images, videos, links, code, ...p }) => ({ ...p, lang: "en" })));
});

for (const p of PROJECTS) {
  test(`${p.url}: built as work/archive/<slug>.html with its markdown copy (no directory)`, () => {
    assert.ok(existsSync(join(out, `${p.url.slice(1)}.html`)));
    assert.ok(existsSync(mdFile(out, p.url)));
    assert.ok(!existsSync(join(out, p.url.slice(1))), "a directory would answer with a 301");
  });

  test(`${p.url}: title, H1, month and year, and the way back to Work (or About)`, () => {
    const { html, tree } = page(out, p.url);
    assert.match(html, /^<!doctype html>\n<html lang="en">/);
    assert.equal(textOf(findAll(tree, (n) => n.tag === "title")[0]), `${p.title} | Luca Pierabella`);
    const h1 = findAll(tree, (n) => n.tag === "h1");
    assert.equal(h1.length, 1);
    assert.equal(norm(textOf(h1[0])), p.title);
    const art = findAll(tree, (n) => n.tag === "article");
    assert.equal(art.length, 1);
    assert.equal(art[0].attrs.lang, "en");
    const meta = findAll(art[0], (n) => classes(n).includes("art-m"))[0];
    const time = findAll(meta, (n) => n.tag === "time");
    assert.equal(time.length, 1);
    assert.equal(time[0].attrs.datetime, p.date);
    assert.equal(norm(textOf(time[0])), monthYear(p.date));
    assert.equal(norm(textOf(meta)), `${monthYear(p.date)} · Original project page`);
    const crumb = findAll(tree, (n) => n.tag === "nav" && n.attrs["aria-label"] === "Breadcrumb")[0];
    const up = p.parent === "/about" ? "/about" : "/work";
    assert.ok(findAll(crumb, (n) => n.tag === "a" && n.attrs.href === up).length === 1, `the breadcrumb leads to ${up}`);
  });

  test(`${p.url}: canonical, description, Open Graph`, () => {
    const { tree } = page(out, p.url);
    assert.deepEqual(findAll(tree, (n) => n.tag === "link" && n.attrs.rel === "canonical").map((n) => n.attrs.href),
      [SITE + p.url]);
    const d = headTag(tree, "meta", "name", "description").map((n) => n.attrs.content);
    assert.equal(d.length, 1);
    assert.ok(d[0].length >= 40 && d[0].length <= 160, `${d[0].length} chars`);
    // the first paragraph of at least 60 characters, or a line naming the project and its date
    const art = findAll(tree, (n) => classes(n).includes("art-b"))[0];
    const first = findAll(art, (n) => n.tag === "p").map((x) => norm(textOf(x))).find((t) => t.length >= 60);
    if (first) {
      const stem = d[0].replace(/…$/, "");
      assert.ok(first.startsWith(stem), `"${d[0]}" is not the start of "${first.slice(0, 80)}"`);
    } else {
      assert.equal(d[0], `${p.title}: project notes from ${monthYear(p.date)}, at Asobo Studio.`);
    }
    const og = (prop) => headTag(tree, "meta", "property", prop).map((n) => n.attrs.content);
    assert.deepEqual(og("og:url"), [SITE + p.url]);
    assert.deepEqual(og("og:type"), ["article"]);
    assert.deepEqual(og("og:locale"), ["en_US"]);
    assert.deepEqual(og("og:title"), [`${p.title} | Luca Pierabella`]);
  });

  test(`${p.url}: the body is its source, as imported, with no frame, inline style or Liquid`, () => {
    const src = body(p.url);
    assert.ok(withoutCaptions(page(out, p.url).html).includes(src), "the body, plus the image captions only");
    assert.ok(!/\{%|%\}|\{\{|site\.baseurl/.test(src), "no Liquid left");
    assert.ok(!/<!--/.test(src), "no comment (excerpt markers) left");
    assert.ok(!/<iframe|\sstyle=|\sframeborder=|\sallowfullscreen/i.test(src), "no frame, no inline style");
    assert.ok(!/\/assets\/portfolio\//.test(src), "no image path of the old site");
  });

  test(`${p.url}: the body has not changed since it was imported (tests/fixtures/archive-bodies.json)`, () => {
    const file = join(SRC, "archive", `${slugOf(p.url)}.html`);
    const hash = createHash("sha256").update(readFileSync(file, "utf-8").replace(/\r\n/g, "\n")).digest("hex");
    assert.equal(hash, BODY_HASHES[slugOf(p.url)], `src/archive/${slugOf(p.url)}.html changed. If you edited the `
      + "page on purpose, put its new sha256 in tests/fixtures/archive-bodies.json");
  });

  test(`${p.url}: ${p.videos.length} videos, each a plain "Video on YouTube" or "Video on Vimeo" link, and the project links`, () => {
    const { tree } = page(out, p.url);
    const art = findAll(tree, (n) => classes(n).includes("art-b"))[0];
    const videos = findAll(art, (n) => n.tag === "a" && /^Video on (YouTube|Vimeo)$/.test(norm(textOf(n))));
    assert.deepEqual(videos.map((a) => a.attrs.href), p.videos);
    for (const a of videos) assert.equal(norm(textOf(a)), videoLabel(a.attrs.href), a.attrs.href);
    // every external link of the old page, in order, and no other
    assert.deepEqual(externalLinks(art).map((a) => a.attrs.href).filter((h) => !p.videos.includes(h)), p.links);
  });

  test(`${p.url}: ${p.images} images, local, with width, height, alt and a WebP source`, () => {
    // the images of the imported body; the cover above it is checked in figures.test.mjs
    const art = findAll(page(out, p.url).tree, (n) => classes(n).includes("art-b"))[0];
    checkImages(out, art, { count: p.images, dir: "archive", where: p.url });
  });

  test(`${p.url}: the old URL ${p.oldPath} has a redirect page to it`, () => {
    checkRedirect(out, p.oldPath, p.url);
  });

  test(`${p.url}: markdown copy starts with the title and the date, no HTML, images and video links`, () => {
    const md = readFileSync(mdFile(out, p.url), "utf-8");
    assert.ok(md.startsWith(`# ${p.title}\n\n`), md.slice(0, 80));
    assert.ok(md.includes(`${monthYear(p.date)} · Original project page`));
    assert.ok(!/<\/?[a-z][^>]*>/i.test(md), "no HTML tags");
    assert.equal((md.match(/!\[/g) || []).length, p.images, "one markdown image per image");
    assert.equal((md.match(VIDEO_MD) || []).length, p.videos.length);
  });

  test(`${p.url}: ${p.code || 0} code blocks, kept as code in the page and fenced in the markdown copy`, () => {
    const art = findAll(page(out, p.url).tree, (n) => classes(n).includes("art-b"))[0];
    const pres = findAll(art, (n) => n.tag === "pre");
    assert.equal(pres.length, p.code || 0);
    for (const pre of pres) assert.equal(findAll(pre, (n) => n.tag === "code").length, 1, "<pre><code>");
    const md = readFileSync(mdFile(out, p.url), "utf-8");
    assert.equal((md.match(/^```/gm) || []).length, 2 * (p.code || 0));
  });
}

test("project and writing pages: every fenced block of the markdown copy is the text of its <pre>, unchanged", () => {
  let blocks = 0;
  for (const { url } of [...PROJECTS, ...ARTICLES]) {
    const pres = findAll(page(out, url).tree, (n) => n.tag === "main")
      .flatMap((m) => findAll(m, (n) => n.tag === "pre"))
      .map((pre) => textOf(pre).replace(/^\n+|\s+$/g, ""));
    const md = readFileSync(mdFile(out, url), "utf-8");
    const fenced = [...md.matchAll(/^```[\w+-]*\n([\s\S]*?)\n```$/gm)].map((m) => m[1]);
    assert.deepEqual(fenced, pres, url);
    blocks += pres.length;
  }
  assert.ok(blocks > 0, "some pages have code blocks");
});

test("the old /portfolio/ index redirects to the HoloLens case page", () => {
  checkRedirect(out, "/portfolio/", "/work/hololens");
});

test("the old URL with spaces is served from a folder of the same name (GitHub Pages decodes %20)", () => {
  const p = PROJECTS.find((x) => x.oldPath.includes(" "));
  assert.ok(p, "the Flight Simulator page has spaces in its old URL");
  const encoded = encodeURI(p.oldPath);
  assert.equal(encoded, "/portfolio/2019-01-01-Microsoft%20Flight%20Simulator/");
  assert.ok(existsSync(redirectFile(out, decodeURI(encoded))));
});

test("sitemap.xml lists every project page, and none of their old URLs", () => {
  const xml = readFileSync(join(out, "sitemap.xml"), "utf-8");
  for (const p of PROJECTS) {
    assert.ok(xml.includes(`<loc>${SITE}${p.url}</loc>`), p.url);
    assert.ok(!xml.includes("/portfolio/"), p.oldPath);
  }
});

test("/work/hololens lists the eight HoloLens project pages under 'Original project pages', newest first", () => {
  const { tree } = page(out, "/work/hololens");
  const main = findAll(tree, (n) => n.tag === "main")[0];
  const h = findAll(main, (n) => /^h[2-6]$/.test(n.tag) && norm(textOf(n)) === "Original project pages");
  assert.equal(h.length, 1);
  const list = findAll(main, (n) => n.tag === "ul" && n.attrs["aria-labelledby"] === h[0].attrs.id);
  assert.equal(list.length, 1, "a list labelled by the heading");
  // the site removes the list markers: role="list" keeps it a list for VoiceOver
  assert.equal(list[0].attrs.role, "list");
  const hrefs = findAll(list[0], (n) => n.tag === "a").map((a) => a.attrs.href);
  assert.deepEqual(hrefs, PROJECTS.filter((p) => p.parent === "/work/hololens").map((p) => p.url));
  const md = readFileSync(mdFile(out, "/work/hololens"), "utf-8");
  for (const href of hrefs) assert.ok(md.includes(`](${SITE}${href})`), `markdown links ${href}`);
});

test("/work/flight-simulator links its original project notes", () => {
  const { tree } = page(out, "/work/flight-simulator");
  const main = findAll(tree, (n) => n.tag === "main")[0];
  const a = findAll(main, (n) => n.tag === "a" && n.attrs.href === "/work/archive/microsoft-flight-simulator");
  assert.equal(a.length, 1);
  assert.equal(norm(textOf(a[0])), "Original project notes (2019)");
});

test("/about lists the five earlier Unity pages under 'Earlier Unity work', newest first", () => {
  const { tree } = page(out, "/about");
  const main = findAll(tree, (n) => n.tag === "main")[0];
  const h = findAll(main, (n) => /^h[2-6]$/.test(n.tag) && norm(textOf(n)) === "Earlier Unity work");
  assert.equal(h.length, 1);
  const list = findAll(main, (n) => n.tag === "ul" && n.attrs["aria-labelledby"] === h[0].attrs.id);
  assert.equal(list.length, 1, "a list labelled by the heading");
  assert.equal(list[0].attrs.role, "list");
  const links = findAll(list[0], (n) => n.tag === "a");
  const mine = PROJECTS.filter((p) => p.parent === "/about");
  assert.equal(mine.length, 5);
  assert.deepEqual(links.map((a) => a.attrs.href), mine.map((p) => p.url));
  assert.deepEqual(links.map((a) => norm(textOf(a))), mine.map((p) => p.title));
  const md = readFileSync(mdFile(out, "/about"), "utf-8");
  for (const p of mine) assert.ok(md.includes(`](${SITE}${p.url})`), `markdown links ${p.url}`);
});

test("archive images: every file of assets/archive is used, and carries no metadata (EXIF, XMP, ICC, comments)", () => {
  const files = checkImageDir(out, "archive", PROJECTS.map((p) => page(out, p.url).html));
  assert.ok(files.length >= 13);
});

test("the Mont Saint Michel animation: an animated WebP over a still JPEG of the same size, and no GIF anywhere", () => {
  const gifs = [...walk(join(SRC, "assets", "archive"))].filter((f) => extname(f) === ".gif");
  assert.deepEqual(gifs, [], "a GIF fallback weighs megabytes: use a still JPEG of the first frame");
  const art = findAll(page(out, "/work/archive/mont-saint-michel").tree, (n) => n.tag === "article")[0];
  const webp = "/assets/archive/mont-saint-michel/mont.webp";
  const pic = findAll(art, (n) => n.tag === "picture"
    && findAll(n, (s) => s.tag === "source" && s.attrs.srcset === webp).length === 1);
  assert.equal(pic.length, 1);
  const img = findAll(pic[0], (n) => n.tag === "img")[0];
  assert.equal(img.attrs.src, "/assets/archive/mont-saint-michel/mont.jpg");
  assert.equal(img.attrs.alt, "The Mont Saint Michel model, animated");
  const [anim, still] = [webp, img.attrs.src].map((f) => readFileSync(join(out, f.slice(1))));
  assert.ok(isAnimatedWebp(anim), "the WebP is animated");
  assert.deepEqual(imageSize(still), imageSize(anim));
  assert.deepEqual(imageSize(still), { width: 960, height: 540 });
});

test("archive pages: no two images of a page share an alt text", () => {
  for (const p of PROJECTS) {
    const alts = findAll(page(out, p.url).tree, (n) => n.tag === "img").map((n) => n.attrs.alt);
    assert.deepEqual(alts.filter((a, i) => alts.indexOf(a) !== i), [], p.url);
  }
});

test("every project page has its images folder in src/assets/archive, and no other folder is there", () => {
  const names = readdirSync(join(SRC, "assets", "archive")).sort();
  assert.deepEqual(names, PROJECTS.filter((p) => p.images).map((p) => slugOf(p.url)).sort());
});
