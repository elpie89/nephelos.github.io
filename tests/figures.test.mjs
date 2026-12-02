// The images of the pages, placed with src/figures.json: how many figures and images each page has, their captions
// ("FIG n", unique on the page) and the credit of every image that is not Luca's own.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildTemp, cleanup, page, norm, PROJECTS, walk, mdFile, parseCss, cascade } from "./helpers.mjs";
import { checkImageDir } from "./images.mjs";
import { textOf, parseHtml, FIGURES, figureFiles, archiveCover, highlightCode } from "../build.mjs";

let out;
before(() => {
  out = buildTemp();
});
after(cleanup);

// Pages: the <figure> elements and the images of /assets/img/ expected on each.
const PAGES = {
  // four thumbnails and the images of the three case cards, no figure
  "/": { figures: 0, images: 7 },
  "/work": { figures: 0, images: 14 },
  "/work/luxottica": { figures: 2, images: 3 },
  "/work/flight-simulator": { figures: 3, images: 5 },
  "/work/hololens": { figures: 2, images: 11 },
  "/work/design-connected": { figures: 2, images: 2 },
  "/founder": { figures: 3, images: 9 },
  "/nephelos": { figures: 1, images: 1 },
};
// The images of others, by folder, and the words their credit must hold. Mont Saint Michel is Luca's own capture.
const CREDITS = [
  { re: /^\/assets\/img\/flight-simulator\/msfs-/, credit: "Microsoft / Asobo Studio" },
  { re: /^\/assets\/img\/hectiq\//, credit: "Hectiq" },
  { re: /^\/assets\/img\/hololens\/(?!mont-saint-michel)/, credit: "HoloForge" },
];
// The archived HoloLens pages with a cover above the body; Le Mont Saint Michel has its own captures in the text.
// These bodies already open with the cover image, so the page shows its credit only.
const COVERS = ["holotour", "nomadeec", "naval-group", "vinci", "upsa", "holocrane-simulator", "bgc-engineering"];

const cls = (n) => (n.attrs.class || "").split(/\s+/);
/** Every element of `node` with the chain of its ancestors. */
function* walkUp(node, up = []) {
  if (typeof node === "string") return;
  yield [node, up];
  for (const c of node.children) yield* walkUp(c, [...up, node]);
}
/** The images of /assets/img/ in `tree`, each with its figure (or null) and whether it is linked to a larger file. */
function images(tree) {
  const imgs = [];
  for (const [n, up] of walkUp(tree)) {
    if (n.tag !== "img" || !n.attrs.src.startsWith("/assets/img/")) continue;
    const fig = [...up].reverse().find((a) => a.tag === "figure") || null;
    const link = [...up].reverse().find((a) => a.tag === "a") || null;
    imgs.push({ img: n, fig, link });
  }
  return imgs;
}
const caption = (fig) => norm(textOf(fig.children.find((c) => typeof c !== "string" && c.tag === "figcaption") || { children: [] }));
const main = (tree) => [...walkUp(tree)].find(([n]) => n.tag === "main")[0];

/** Checks the figures and images of a page: counts, captions, credits, loading, sizes, links. */
function checkPage(url, want) {
  const { tree } = page(out, url);
  const m = main(tree);
  const figures = [...walkUp(m)].map(([n]) => n).filter((n) => n.tag === "figure");
  const imgs = images(m);
  if (want) {
    assert.equal(figures.length, want.figures, `${url}: figures`);
    assert.equal(imgs.length, want.images, `${url}: images of /assets/img/`);
  }
  // a figure of Luca's own image with nothing to say has no caption (the portrait); a third-party image still needs one
  const captioned = figures.filter((f) => f.children.some((c) => typeof c !== "string" && c.tag === "figcaption"));
  const labels = captioned.map((f) => /^FIG ([\w.]+)/.exec(caption(f))?.[1]);
  assert.ok(labels.every(Boolean), `${url}: every figure has a FIG caption: ${labels}`);
  assert.equal(new Set(labels).size, labels.length, `${url}: FIG labels are unique: ${labels}`);
  const pageText = norm(textOf(m));
  for (const { img, fig, link } of imgs) {
    const src = img.attrs.src;
    assert.ok(img.attrs.alt && img.attrs.alt.trim(), `${url}: ${src} has an alt text`);
    assert.ok(+img.attrs.width > 0 && +img.attrs.height > 0, `${url}: ${src} has its width and height`);
    const who = CREDITS.find((c) => c.re.test(src));
    if (who) {
      // the credit is in the image's caption; a thumbnail without a caption has it in the text of the page
      const where = fig ? caption(fig) : pageText;
      assert.ok(where.includes(who.credit), `${url}: ${src} is credited (${who.credit})`);
    }
    if (!src.endsWith(".svg")) {
      assert.ok(fig === null || link !== null, `${url}: ${src} in a figure links to a larger file`);
      if (link && link.attrs.class === "fg-a") assert.match(link.attrs.href, /^\/assets\/img\/[a-z-]+\/[a-z0-9-]+-(full|\d+)\.jpg$/);
    }
  }
  const all = imgs.map((i) => i.img);
  if (all.length) {
    const first = [...walkUp(m)].map(([n]) => n).find((n) => n.tag === "img");
    for (const img of all) {
      assert.equal(img.attrs.loading, img === first ? undefined : "lazy", `${url}: ${img.attrs.src} loading`);
    }
  }
}

for (const [url, want] of Object.entries(PAGES)) {
  test(`${url}: ${want.figures} figures and ${want.images} images, captioned, third-party images credited`, () => {
    checkPage(url, want);
  });
}

test("/work/hololens: a card with a 16:9 cover for each original project page", () => {
  const { tree } = page(out, "/work/hololens");
  const cards = [...walkUp(tree)].map(([n]) => n).filter((n) => n.tag === "a" && cls(n).includes("arc"));
  const slugs = ["mont-saint-michel", ...COVERS];
  assert.deepEqual(cards.map((a) => a.attrs.href), slugs.map((s) => `/work/archive/${s}`));
  for (const a of cards) assert.equal(images(a).length, 1, a.attrs.href);
});

for (const p of PROJECTS) {
  const slug = p.url.split("/").pop();
  const want = COVERS.includes(slug);
  test(`${p.url}: ${want ? "the cover image credited above the body" : "no cover"}`, () => {
    const { tree } = page(out, p.url);
    const credits = [...walkUp(tree)].map(([n]) => n).filter((n) => cls(n).includes("art-cr"));
    assert.equal(credits.length, want ? 1 : 0);
    if (!want) return;
    assert.match(norm(textOf(credits[0])), /^Image: HoloForge\b/);
    const art = [...walkUp(tree)].map(([n]) => n).find((n) => cls(n).includes("art-b"));
    const first = art.children.find((c) => typeof c !== "string");
    assert.equal(first.tag, "figure", "the body opens with the image the credit is for");
  });
}

// Every built page: a picture of figures.json with a credit is credited next to it, by a credit line ("Image: ...",
// "Images: ...", "Flight Simulator image: ...") naming the credit's author: in the caption of its figure or, for a card
// or a thumbnail without a figure, in the section that holds it, not only somewhere else on the page.
const BY_SRC = new Map(Object.values(FIGURES).filter((f) => f.credit).map((f) => [f.src, f.credit]));
const figSrc = (src) => src.replace(/-(\d+|full)\.(jpg|webp|avif)$/, "");
const author = (credit) => credit.replace(/^Image:\s*/, "").split(" / ")[0];
// A credit line is an element whose own text opens with the credit ("Image: ...", "Flight Simulator image: ..."), so
// a wrapper holding a title and a credit line never counts.
const isCreditLine = (n) => ["div", "p", "span", "small", "figcaption"].includes(n.tag)
  && /^[^:]{0,40}\bimages?:/i.test(norm(textOf(n)));
const creditLines = (box) => [...walkUp(box)].map(([n]) => n)
  .filter(isCreditLine)
  .map((n) => norm(textOf(n)).match(/^[^:]{0,40}\bimages?:(.*)$/i)[1]).join(" | ");

test("every built page: each credited picture of figures.json has its credit in its caption or its section", () => {
  const pages = [...walk(out)].filter((f) => f.endsWith(".html"));
  assert.ok(pages.length > 10, "the built pages");
  let checked = 0;
  for (const file of pages) {
    const tree = parseHtml(readFileSync(file, "utf-8"));
    for (const [n, up] of walkUp(tree)) {
      if (n.tag !== "img" || !n.attrs.src) continue;
      const credit = BY_SRC.get(figSrc(n.attrs.src));
      if (!credit) continue;
      checked++;
      const box = [...up].reverse().find((a) => ["figure", "section", "article", "aside", "main"].includes(a.tag)) || tree;
      assert.ok(creditLines(box).includes(author(credit)), `${file.slice(out.length)}: ${n.attrs.src} is credited (${credit})`);
    }
  }
  assert.ok(checked > 20, `credited pictures checked: ${checked}`);
});

test("archiveCover: a page with a cover whose body does not open with it is a build error, not a FIG 0 figure", () => {
  assert.throws(() => archiveCover("holotour", "<p>No image first.</p>"), /holotour.*cover/);
  assert.match(archiveCover("holotour", "<figure><img src=\"/a.jpg\" alt=\"a\"></figure>"), /^<p class="art-cr">Image: HoloForge/);
  assert.equal(archiveCover("mont-saint-michel", "<p>text</p>"), "");
});

test("figureFiles: an entry without src is a clear build error", () => {
  assert.throws(() => figureFiles("x", { alt: "An image", own: true }), /figures\.json "x": no src/);
  assert.throws(() => figureFiles("x", { alt: "An image", own: true, src: 3 }), /figures\.json "x": no src/);
});

// ---------------------------------------------------------------- the files of /assets/img/

const builtPages = () => [...walk(out)].filter((f) => f.endsWith(".html")).map((f) => readFileSync(f, "utf-8"));

test("/assets/img/: every file used, no EXIF or XMP, static SVG, WebP and AVIF no heavier than the JPEG", () => {
  const files = checkImageDir(out, "img", builtPages(), { variants: true });
  for (const ext of [".jpg", ".webp", ".avif", ".svg"]) assert.ok(files.some((f) => f.endsWith(ext)), `some ${ext} files`);
});

test("a schema with a vertical version switches to it below 760 px wherever it is shown", () => {
  const withPhone = Object.entries(FIGURES).filter(([, f]) => f.phone);
  assert.ok(withPhone.length >= 3);
  for (const [id, f] of withPhone) {
    let seen = 0;
    for (const f2 of [...walk(out)].filter((x) => x.endsWith(".html"))) {
      const tree = parseHtml(readFileSync(f2, "utf-8"));
      for (const [n, up] of walkUp(tree)) {
        if (n.tag !== "img" || n.attrs.src !== f.src) continue;
        seen++;
        const pic = up[up.length - 1];
        assert.equal(pic.tag, "picture", `${id} in a <picture>`);
        const src = pic.children.find((c) => typeof c !== "string" && c.tag === "source");
        assert.ok(src, `${id}: a <source> for the phone`);
        assert.equal(src.attrs.media, "(max-width: 760px)", id);
        assert.equal(src.attrs.srcset, f.phone, id);
      }
    }
    assert.ok(seen > 0, `${id} is shown on a page`);
  }
});

// ---------------------------------------------------------------- the stylesheet as built

const RULES = () => parseCss(readFileSync(join(out, "assets", "site.css"), "utf-8"));
const marginTop = (d) => (d.margin ? d.margin.split(/\s+/)[0] : undefined);
/** The element and its ancestors, root first. */
const chainOf = (tree, pred) => {
  for (const [n, up] of walkUp(tree)) if (pred(n)) return [...up, n];
  return null;
};

for (const url of ["/work/flight-simulator", "/work/luxottica", "/work/hololens", "/work/design-connected", "/founder", "/nephelos"]) {
  test(`${url}: the figure under the title keeps its space from the heading (40 px, 24 px on a phone)`, () => {
    const { tree } = page(out, url);
    const chain = chainOf(tree, (n) => n.tag === "figure" && cls(n).includes("cs-fig"));
    assert.ok(chain, `${url}: a figure under the title`);
    const rules = RULES();
    assert.equal(cascade(rules, chain, 1440, "margin-top", { shorthand: marginTop }), "40px", "desktop");
    assert.equal(cascade(rules, chain, 390, "margin-top", { shorthand: marginTop }), "24px", "phone");
  });
}

test("/work/hololens: the cards of the original pages have no list dash", () => {
  const { tree } = page(out, "/work/hololens");
  const chain = chainOf(tree, (n) => n.tag === "li" && up1(tree, n));
  assert.ok(chain);
  const rules = RULES();
  for (const w of [1440, 390]) {
    assert.equal(cascade(rules, chain, w, "content", { pseudo: "before" }), "none", `${w}: no ::before`);
    const pad = cascade(rules, chain, w, "padding-left", { shorthand: (d) => d.padding?.split(/\s+/)[[0, 0, 1, 1, 3][d.padding.split(/\s+/).length]] });
    assert.ok(pad === undefined || pad === "0", `${w}: padding-left ${pad}`);
  }
});
/** Is `li` a child of ul.arcs? */
function up1(tree, li) {
  for (const [n] of walkUp(tree)) if (n.tag === "ul" && cls(n).includes("arcs") && n.children.includes(li)) return true;
  return false;
}

// ---------------------------------------------------------------- captions and the markdown copies

test("credits in captions: no separator in the markup, none doubled in the markdown copies", () => {
  for (const f of [...walk(out)].filter((x) => x.endsWith(".html"))) {
    const tree = parseHtml(readFileSync(f, "utf-8"));
    for (const [n] of walkUp(tree)) {
      if (cls(n).includes("fg-c")) assert.doesNotMatch(norm(textOf(n)), /^·/, `${f}: ${norm(textOf(n))}`);
    }
  }
  for (const f of [...walk(out)].filter((x) => x.endsWith(".md"))) {
    const md = readFileSync(f, "utf-8");
    assert.doesNotMatch(md, /\. ·/, f);
    assert.doesNotMatch(md, /FIG \d/, `${f}: FIG labels stay out of the markdown copy`);
  }
});

// ---------------------------------------------------------------- code blocks colored at build time

test("highlightCode: keywords, strings, comments and numbers as classed spans, the text unchanged", () => {
  const py = highlightCode("python", "import os # a &lt;note&gt;\nx = &quot;a#b&quot; + 'c' + 12");
  assert.match(py, /<span class="tk-k">import<\/span> os <span class="tk-c"># a &lt;note&gt;<\/span>/);
  assert.match(py, /<span class="tk-s">"a#b"<\/span>/);
  assert.match(py, /<span class="tk-s">'c'<\/span>/);
  assert.match(py, /<span class="tk-n">12<\/span>/);
  assert.match(highlightCode("maxscript", "fn f x = (local y = 1) -- done"), /^<span class="tk-k">fn<\/span>.*<span class="tk-c">-- done<\/span>$/);
  assert.match(highlightCode("batch", "set P=%localappdata%\\x\nREM note"), /<span class="tk-k">set<\/span> P=<span class="tk-v">%localappdata%<\/span>.*<span class="tk-c">REM note<\/span>/s);
  assert.match(highlightCode("c", "float a = 1.5; // b\n/* c */"), /<span class="tk-k">float<\/span>.*<span class="tk-c">\/\/ b<\/span>\n<span class="tk-c">\/\* c \*\/<\/span>/);
  assert.equal(highlightCode("cobol", "a &lt; b"), "a &lt; b", "unknown languages are left as they are");
  for (const [lang, src] of [["python", "a = 'x' # y\nimport z"], ["c", "int a; // b"], ["batch", "echo %a%"]]) {
    assert.equal(textOf(parseHtml(`<code>${highlightCode(lang, src)}</code>`)), textOf(parseHtml(`<code>${src}</code>`)), lang);
  }
});

test("/writing/tool-development-in-3ds-max: code blocks colored, the markdown copy keeps plain fenced code", () => {
  const { tree } = page(out, "/writing/tool-development-in-3ds-max");
  const codes = [...walkUp(tree)].map(([n]) => n).filter((n) => n.tag === "code" && /language-/.test(n.attrs.class || ""));
  assert.equal(codes.length, 6);
  const spans = codes.flatMap((c) => [...walkUp(c)].map(([n]) => n).filter((n) => n.tag === "span"));
  for (const k of ["tk-k", "tk-s", "tk-c"]) assert.ok(spans.some((s) => cls(s).includes(k)), k);
  assert.ok(spans.every((s) => Object.keys(s.attrs).join() === "class"), "spans carry a class only");
  const md = readFileSync(mdFile(out, "/writing/tool-development-in-3ds-max"), "utf-8");
  assert.ok(!md.includes("tk-"), "no markup in the markdown copy");
  assert.match(md, /```python\nimport MaxPlus as mp\n/);
});

test("README: an Images section explains where the files go and how a page places them", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf-8");
  const m = /\n## Images\n([\s\S]*?)(\n## |$)/.exec(readme);
  assert.ok(m, "a ## Images section");
  for (const s of ["src/assets/img/", "src/figures.json", "-full.jpg", "{{figure:", "{{picture:", "{{image:", "360"]) {
    assert.ok(m[1].includes(s), `Images section mentions ${s}`);
  }
});

test("the portrait: Luca's own photo, a figure with no caption and no credit on /about", () => {
  assert.equal(FIGURES["luca-portrait"].own, true);
  assert.equal(FIGURES["luca-portrait"].credit, undefined);
  assert.equal(FIGURES["luca-portrait"].caption, undefined);
  for (const url of ["/about"]) {
    const { tree } = page(out, url);
    const portrait = images(main(tree)).filter((i) => i.img.attrs.src.includes("/luca-portrait-"));
    assert.equal(portrait.length, 1, url);
    const { fig, link } = portrait[0];
    assert.ok(fig && cls(fig).includes("fg"), `${url}: the portrait keeps its figure (layout of .ab and .abp)`);
    assert.ok(link, `${url}: the portrait links to its full size file`);
    assert.ok(!fig.children.some((c) => typeof c !== "string" && c.tag === "figcaption"), `${url}: no caption`);
    assert.doesNotMatch(norm(textOf(main(tree))), /\bPhoto:/, `${url}: no photo credit`);
    assert.doesNotMatch(readFileSync(mdFile(out, url), "utf-8"), /\bPhoto:/, `${url}: no photo credit in the markdown copy`);
  }
});

test("home: the credit line of the four thumbnails names the sides in the markdown copy", () => {
  const md = readFileSync(mdFile(out, "/"), "utf-8");
  assert.match(md, /Engineer image: Microsoft \/ Asobo Studio · Founder image: Hectiq/);
});
