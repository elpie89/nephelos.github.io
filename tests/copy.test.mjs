// node --test   The copy of every page against the approved texts (tests/fixtures/approved-copy.json):
// verbatim and in order in the visible text and in the markdown copy, no paragraph outside it, no label glued to
// the next sentence, data-nomd only on labels, the four-sides cards and the footer row in the markdown copies.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pageMarkdown, DEVLOG_URL } from "../build.mjs";
import {
  APPROVED, FIXTURES, buildTemp, cleanup, page, findAll, textOf, mdFile, norm, plainText, mdPlain,
} from "./helpers.mjs";

const COPY = JSON.parse(readFileSync(join(FIXTURES, "approved-copy.json"), "utf-8"));
// Short UI labels allowed in a paragraph next to the approved copy (buttons, link labels, small labels).
const UI_LABELS = ["See what I build", "Work with me", "Read the case", "Hectiq and Spiga", "Investor", "About", "Nephelos",
  "Who's behind it", "Book a call", "All work", "Substack", "Hectiq Devlog", "How we did it", "Why games", "Proof",
  "Writing"];
// Label elements: the only ones that may carry data-nomd (kept out of the markdown copy).
const NOMD_CLASSES = ["eb", "cs-m", "cl", "fig", "bkp"];
// Label paragraphs (eyebrows, case metadata): not copy, so not checked against it.
const LABEL_P = ["eb", "cs-m", "cl", "bkp"];

let out;
before(() => {
  out = buildTemp();
});
after(cleanup);

const classes = (n) => (n.attrs.class || "").split(/\s+/).filter(Boolean);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** main + footer of a built page */
const regions = (tree) => findAll(tree, (n) => n.tag === "main" || n.tag === "footer");
const visible = (tree) => norm(regions(tree).map(plainText).join("\n"));

function assertInOrder(text, strings, where) {
  let pos = 0;
  for (const s of strings) {
    const i = text.indexOf(s, pos);
    assert.ok(i >= 0, `${where}: ${text.includes(s) ? "out of order" : "missing or changed"}: "${s.slice(0, 90)}"`);
    pos = i + s.length;
  }
}

test("every page of the approved table has its approved copy", () => {
  assert.deepEqual(Object.keys(COPY.pages).sort(), APPROVED.map((p) => p.url).sort());
});

for (const p of APPROVED) {
  const strings = [...COPY.pages[p.url], ...COPY.footer];

  test(`${p.url}: the approved copy is in the visible text, verbatim and in order`, () => {
    assertInOrder(visible(page(out, p.url).tree), strings, `${p.url} (html)`);
  });

  test(`${p.url}: the approved copy is in the markdown copy, verbatim and in order`, () => {
    assertInOrder(mdPlain(readFileSync(mdFile(out, p.url), "utf-8")), strings, `${p.url}.md`);
  });

  test(`${p.url}: no paragraph outside the approved copy and the UI labels`, () => {
    const { tree } = page(out, p.url);
    const known = [...strings].sort((a, b) => b.length - a.length);
    const extra = [];
    for (const r of regions(tree)) {
      for (const para of findAll(r, (n) => n.tag === "p" && !classes(n).some((c) => LABEL_P.includes(c)))) {
        let rest = norm(plainText(para));
        for (const s of known) rest = rest.split(s).join(" ");
        for (const l of UI_LABELS) rest = rest.split(l).join(" ");
        if (!/^[\s·:.,]*$/.test(rest)) extra.push(`${norm(plainText(para)).slice(0, 90)}  [left: ${norm(rest).slice(0, 60)}]`);
      }
    }
    assert.deepEqual(extra, []);
  });

  test(`${p.url}: no label is glued to the next word, in the text or in the markdown copy`, () => {
    const { tree } = page(out, p.url);
    const labels = new Set(["Why games", "Proof"]);
    for (const n of findAll(tree, (x) => classes(x).some((c) => ["fig", "cl", "nm-l"].includes(c)) || "data-label" in x.attrs)) {
      labels.add(norm(plainText(n)));
    }
    for (const n of findAll(tree, (x) => classes(x).some((c) => ["eb", "cs-m"].includes(c)))) {
      for (const s of findAll(n, (x) => x.tag === "span")) labels.add(norm(plainText(s)));
    }
    labels.delete("");
    const text = regions(tree).map(plainText).join("\n");
    const md = mdPlain(readFileSync(mdFile(out, p.url), "utf-8"));
    const glued = [];
    for (const l of labels) {
      const re = new RegExp(`${esc(l)}(?=[A-Z])`);
      if (re.test(text)) glued.push(`html: ${text.match(new RegExp(`${esc(l)}[A-Z]\\S*`))[0]}`);
      if (re.test(md)) glued.push(`md: ${md.match(new RegExp(`${esc(l)}[A-Z]\\S*`))[0]}`);
    }
    assert.deepEqual(glued, []);
  });

  test(`${p.url}: data-nomd only on label elements (${NOMD_CLASSES.join(", ")})`, () => {
    const { tree } = page(out, p.url);
    const bad = findAll(tree, (n) => "data-nomd" in n.attrs
      && !(["span", "p"].includes(n.tag) && classes(n).some((c) => NOMD_CLASSES.includes(c))))
      .map((n) => `<${n.tag} class="${n.attrs.class || ""}"> ${norm(textOf(n)).slice(0, 40)}`);
    assert.deepEqual(bad, []);
  });

  test(`${p.url}: the markdown copy ends with the footer row, the Writing link and the contact email`, () => {
    const md = readFileSync(mdFile(out, p.url), "utf-8");
    assert.ok(md.includes("[hello@nephelos.com](mailto:hello@nephelos.com)"), "contact email");
    assert.ok(md.includes("\n\nLuca Pierabella · Bordeaux, France\n"), "footer row");
    assert.ok(md.endsWith(`\n\nWriting: [Hectiq Devlog](${DEVLOG_URL})\n`), md.slice(-120));
    const { tree } = page(out, p.url);
    const ft = findAll(tree, (n) => classes(n).includes("ft"))[0];
    const devlog = findAll(ft, (n) => n.tag === "a" && n.attrs.href === DEVLOG_URL);
    assert.equal(devlog.length, 1);
    assert.equal(norm(textOf(devlog[0])), "Hectiq Devlog");
  });
}

test("a data-nomd on anything but a label fails the markdown conversion", () => {
  assert.throws(() => pageMarkdown('<main><p data-nomd>Approved text.</p></main>', { siteUrl: "https://e.org" }), /data-nomd/);
  assert.throws(() => pageMarkdown('<main><h2 class="fig" data-nomd>Spiga</h2></main>', { siteUrl: "https://e.org" }), /data-nomd/);
  assert.equal(pageMarkdown('<main><p class="eb" data-nomd>01</p><p>Text.</p></main>', { siteUrl: "https://e.org" }), "Text.\n");
});

test("eyebrows read as in the approved texts once extracted (NEPHELOS · DIGITAL SOVEREIGNTY)", () => {
  const eb = (url) => findAll(page(out, url).tree, (n) => classes(n).includes("eb")).map((n) => norm(plainText(n)).toUpperCase());
  assert.deepEqual(eb("/nephelos"), ["NEPHELOS · DIGITAL SOVEREIGNTY"]);
  assert.ok(eb("/").includes("01 ENGINEER"), eb("/").join(" | "));
  assert.ok(eb("/").includes("03 NEPHELOS · DIGITAL SOVEREIGNTY"));
});

test("home: the four-sides cards in the markdown copy read **Label.** text [link](url); FIG labels hidden", () => {
  const md = readFileSync(mdFile(out, "/"), "utf-8");
  const site = "https://pierabellaluca.com";
  for (const [label, start, url] of [["Engineer", "Tools, 3D pipelines", "/#engineer"], ["Founder", "Hectiq, the game studio", "/founder"],
    ["Digital sovereignty", "Nephelos: my own", "/nephelos"], ["Investor", "Value investor", "/investor"]]) {
    assert.match(md, new RegExp(`^- \\*\\*${label}\\.\\*\\* ${esc(start)}[^\\n]*\\. \\[[A-Z][^\\]]+\\]\\(${esc(site + url)}\\)$`, "m"), label);
  }
  const figs = findAll(page(out, "/").tree, (n) => classes(n).includes("fc")).map((a) => findAll(a, (n) => classes(n).includes("fig"))[0]);
  assert.equal(figs.length, 4);
  for (const f of figs) assert.equal(f.attrs["aria-hidden"], "true", norm(textOf(f)));
});

test("/nephelos: the blocks section is not labelled 'How it works' (that is a section of /work-with-me)", () => {
  const labels = findAll(page(out, "/nephelos").tree, (n) => n.tag === "section" && n.attrs["aria-label"]).map((n) => n.attrs["aria-label"]);
  assert.deepEqual(labels, ["In practice"]);
});

// Optional: SITE_TEXTS=/path/to/texts.md node --test
const TEXTS = process.env.SITE_TEXTS;
test("every string of approved-copy.json is verbatim in the approved texts file (SITE_TEXTS)", { skip: !TEXTS && "SITE_TEXTS not set" }, () => {
  const t = readFileSync(TEXTS, "utf-8");
  const missing = [COPY.footer, ...Object.values(COPY.pages)].flat().filter((s) => !t.includes(s));
  assert.deepEqual(missing, []);
});
