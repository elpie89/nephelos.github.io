// The images of the pages, placed with src/figures.json: how many figures and images each page has, their captions
// ("FIG n", unique on the page) and the credit of every image that is not Luca's own.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { buildTemp, cleanup, page, norm, PROJECTS } from "./helpers.mjs";
import { textOf } from "../build.mjs";

let out;
before(() => {
  out = buildTemp();
});
after(cleanup);

// Pages: the <figure> elements and the images of /assets/img/ expected on each.
const PAGES = {
  // four thumbnails, then FIG 1-7: Luxottica, Flight Simulator, HoloLens, the Hectiq headers and shots, Nephelos, portrait
  "/": { figures: 7, images: 15 },
  "/work/luxottica": { figures: 2, images: 3 },
  "/work/flight-simulator": { figures: 3, images: 5 },
  "/work/hololens": { figures: 2, images: 11 },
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
  const labels = figures.map((f) => /^FIG ([\w.]+)/.exec(caption(f))?.[1]);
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
    const covers = [...walkUp(tree)].map(([n]) => n).filter((n) => n.tag === "figure" && cls(n).includes("arc-c"));
    assert.equal(covers.length + credits.length, want ? 1 : 0);
    if (!want) return;
    if (credits.length) {
      assert.match(norm(textOf(credits[0])), /^Image: HoloForge\b/);
      const art = [...walkUp(tree)].map(([n]) => n).find((n) => cls(n).includes("art-b"));
      const first = art.children.find((c) => typeof c !== "string");
      assert.equal(first.tag, "figure", "the body opens with the image the credit is for");
      return;
    }
    const [{ img, link }] = images(covers[0]);
    assert.match(img.attrs.src, new RegExp(`^/assets/img/hololens/${slug}-cover-\\d+\\.jpg$`));
    assert.equal(img.attrs.loading, undefined, "the cover is the first image: not lazy");
    assert.ok(link, "linked to the full image");
    assert.match(caption(covers[0]), /^FIG 0 .*HoloForge/);
  });
}
