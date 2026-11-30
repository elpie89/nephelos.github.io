// node --test   The older writing imported from the old blog: one page per article at /writing/<slug>, a redirect
// page at every old URL, the list on the home page, and the article images (WebP + fallback, sizes, alt, no metadata).
// The article text is Luca's own, imported as it was published: it is checked against its source in src/writing/,
// not against the copy fixture of the site pages.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import {
  ARTICLES, REDIRECTS, CONFIG, buildTemp, cleanup, page, findAll, textOf, norm, mdFile, existsSync, headTag, walk,
  checkRedirect,
  withoutCaptions,
} from "./helpers.mjs";
import { imageSize, imageMetadata, checkImages, checkImageDir } from "./images.mjs";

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
    assert.ok(withoutCaptions(page(out, a.url).html).includes(src), "the body, plus the image captions only");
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
    checkImages(out, art, { count: a.images, dir: "writing", bareGif: true, where: a.url });
  });

  test(`${a.url}: the old URL ${a.oldPath} has a redirect page to it`, () => {
    checkRedirect(out, a.oldPath, a.url);
  });

  test(`${a.url}: markdown copy starts with the title and the date, code blocks fenced`, () => {
    const md = readFileSync(mdFile(out, a.url), "utf-8");
    assert.ok(md.startsWith(`# ${a.title.replace(/([\\*_[\]`])/g, "\\$1")}\n\n`), md.slice(0, 80));
    assert.ok(md.includes(longDate(a.date)));
    assert.ok(!/<\/?[a-z][^>]*>/i.test(md.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "")), "no HTML tags");
    assert.equal((md.match(/!\[/g) || []).length, a.images, "one markdown image per image");
  });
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

test("the old /writing/ index redirects to the Writing section of the home", () => {
  checkRedirect(out, "/writing/", "/#writing");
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
  // the first articles, then the older ones in a second list (folded on the phone)
  const lists = findAll(sec, (n) => (n.tag === "ol" || n.tag === "ul") && findAll(n, (x) => x.tag === "a"
    && (x.attrs.href || "").startsWith("/writing/")).length);
  const items = lists.flatMap((list) => findAll(list, (n) => n.tag === "li"));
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

test("article images: every file of assets/writing is used, and carries no metadata (EXIF, XMP, ICC, comments)", () => {
  const files = checkImageDir(out, "writing", ARTICLES.map((a) => page(out, a.url).html));
  assert.ok(files.length >= 21);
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
