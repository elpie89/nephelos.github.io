// node --test   Site navigation: the main menu and its current item (child pages included), the /work and /writing
// index pages, breadcrumbs, Previous / All work / Next on the case pages, the site map in the footer, the short home
// page, and section labels without numbers.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  PAGES, ARTICLES, PROJECTS, CONFIG, buildTemp, cleanup, page, findAll, textOf, norm, mdFile, resolveInternal, plainText,
} from "./helpers.mjs";

let out;
before(() => {
  out = buildTemp();
});
after(cleanup);

const SITE = CONFIG.siteUrl;
const DEVLOG = "https://hectiqgames.substack.com/";
const classes = (n) => (n.attrs.class || "").split(/\s+/).filter(Boolean);
const byClass = (tree, c) => findAll(tree, (n) => classes(n).includes(c));
const tag = (tree, t) => findAll(tree, (n) => n.tag === t);
const text = (n) => norm(textOf(n));
const links = (n) => tag(n, "a").map((a) => ({ text: text(a), href: a.attrs.href, current: a.attrs["aria-current"] }));
const main = (tree) => tag(tree, "main")[0];
const navLabelled = (tree, label) => findAll(tree, (n) => n.tag === "nav" && n.attrs["aria-label"] === label);

const CASES = ["/work/luxottica", "/work/flight-simulator", "/work/hololens"];
const CASE_TITLES = {
  "/work/luxottica": "Luxottica: tools and 3D pipelines for 100+ artists",
  "/work/flight-simulator": "Microsoft Flight Simulator: the glTF pipeline",
  "/work/hololens": "HoloLens for industry",
};
const CASE_CRUMBS = { "/work/luxottica": "Luxottica", "/work/flight-simulator": "Flight Simulator", "/work/hololens": "HoloLens for industry" };
// The original project pages listed under Earlier projects on /work: those of the case pages (the others belong to /about)
const EARLIER = PROJECTS.filter((p) => CASES.includes(p.parent));
const MENU = [["Work", "/work"], ["Writing", "/writing"], ["Nephelos", "/nephelos"], ["About", "/about"],
  ["Work with me", "/work-with-me"]];

/** The item of the main menu that is current on a page: by its own path, or the one of its section. */
function currentItem(url) {
  if (url === "/") return null;
  if (url === "/work" || CASES.includes(url)) return "/work";
  if (url.startsWith("/work/archive/")) return PROJECTS.find((p) => p.url === url).parent === "/about" ? "/about" : "/work";
  if (url === "/writing" || url.startsWith("/writing/")) return "/writing";
  if (url === "/founder" || url === "/investor") return "/about";
  return url;
}

const ALL = [...PAGES, ...ARTICLES, ...PROJECTS].map((p) => p.url);

// ---------------------------------------------------------------- menu

for (const url of ALL) {
  test(`${url}: the main menu is Work, Writing, Nephelos, About and Work with me; the current item is marked`, () => {
    const { tree } = page(out, url);
    const header = tag(tree, "header")[0];
    const nav = navLabelled(header, "Main");
    assert.equal(nav.length, 1);
    const items = links(nav[0]);
    assert.deepEqual(items.map((l) => [l.text, l.href]), MENU);
    const want = currentItem(url);
    const marked = items.filter((l) => l.current);
    assert.deepEqual(marked.map((l) => l.href), want ? [want] : [], "one current item, the page or its section");
    if (want) assert.equal(marked[0].current, want === url ? "page" : "true", "aria-current=page on the page itself only");
  });

  test(`${url}: the phone menu lists the same items, then Founder and Investor, with the same current item`, () => {
    const { tree } = page(out, url);
    const panel = byClass(tag(tree, "header")[0], "mn-p")[0];
    const first = links(byClass(panel, "mn-1")[0]);
    assert.deepEqual(first.map((l) => [l.text, l.href]), MENU.slice(0, 4));
    const second = links(byClass(panel, "mn-2")[0]);
    assert.deepEqual(second.map((l) => [l.text, l.href]), [["Founder", "/founder"], ["Investor", "/investor"]]);
    const all = links(panel);
    assert.ok(all.some((l) => l.text === "Work with me" && l.href === "/work-with-me"));
    assert.ok(!all.some((l) => /^\d/.test(l.text)), "no numbers in the menu");
    assert.ok(!all.some((l) => (l.href || "").includes("#")), "no links into the home page");
    const want = currentItem(url);
    const marked = [...first, ...second].filter((l) => l.current).map((l) => l.href);
    if (want && want !== "/work-with-me") assert.ok(marked.includes(want), `${want} marked: ${marked}`);
  });
}

// ---------------------------------------------------------------- /work

test("/work: Selected cases, Also and Earlier projects, with a jump link to each", () => {
  const { tree } = page(out, "/work");
  const m = main(tree);
  const ids = findAll(m, (n) => n.tag === "section" && n.attrs.id).map((n) => n.attrs.id);
  for (const id of ["cases", "also", "earlier"]) assert.ok(ids.includes(id), `section #${id}`);
  const jump = navLabelled(m, "On this page");
  assert.equal(jump.length, 1);
  assert.deepEqual(links(jump[0]).map((l) => l.href), ["#cases", "#also", "#earlier"]);
  const headings = findAll(m, (n) => n.tag === "h2").map(text);
  assert.ok(headings.includes("Selected cases"));
  assert.ok(headings.includes("Also"));
  assert.ok(headings.some((h) => /^Earlier projects · 2016-2019$/.test(h)), headings.join(" | "));
});

test("/work: the three cases as cards with an image, a result line and Read the case", () => {
  const { tree } = page(out, "/work");
  const sec = findAll(tree, (n) => n.tag === "section" && n.attrs.id === "cases")[0];
  const cards = byClass(sec, "cc");
  assert.deepEqual(cards.map((c) => c.attrs.href), CASES);
  cards.forEach((c, i) => {
    assert.equal(tag(c, "img").length, 1, `${CASES[i]}: an image`);
    assert.ok(text(c).includes(CASE_TITLES[CASES[i]]), CASE_TITLES[CASES[i]]);
    assert.ok(text(c).endsWith("Read the case"), text(c));
  });
});

test("/work: Also links Hectiq to /founder; MSC and Design Connected have no page", () => {
  const { tree } = page(out, "/work");
  const sec = findAll(tree, (n) => n.tag === "section" && n.attrs.id === "also")[0];
  const t = text(sec);
  for (const name of ["Hectiq", "MSC cruise ships", "Design Connected"]) assert.ok(t.includes(name), name);
  assert.deepEqual(links(sec).map((l) => l.href), ["/founder"]);
});

test("/work: Earlier projects is a table of the original project pages: year, project, type", () => {
  const { tree } = page(out, "/work");
  const sec = findAll(tree, (n) => n.tag === "section" && n.attrs.id === "earlier")[0];
  const table = tag(sec, "table");
  assert.equal(table.length, 1);
  assert.deepEqual(tag(table[0], "th").map(text), ["Year", "Project", "Type"]);
  const rows = tag(tag(table[0], "tbody")[0], "tr");
  assert.equal(rows.length, 9);
  assert.equal(EARLIER.length, 9);
  rows.forEach((tr, i) => {
    const cells = tag(tr, "td");
    assert.equal(cells.length, 3);
    assert.equal(text(cells[0]), EARLIER[i].date.slice(0, 4));
    assert.deepEqual(links(tr).map((l) => l.href), [EARLIER[i].url]);
    assert.ok(text(cells[2]), "type");
  });
  const md = readFileSync(mdFile(out, "/work"), "utf-8");
  for (const p of EARLIER) assert.ok(md.includes(`](${SITE}${p.url})`), `markdown links ${p.url}`);
  assert.ok(!/\bClient\b/.test(md), "no Client column in the markdown copy");
});

// ---------------------------------------------------------------- /writing

test("/writing: the Hectiq Devlog first, then every article by year, newest first, with date and language", () => {
  const { tree } = page(out, "/writing");
  const m = main(tree);
  const hrefs = tag(m, "a").map((a) => a.attrs.href);
  const devlog = hrefs.indexOf(DEVLOG);
  assert.ok(devlog >= 0, "the devlog link");
  assert.ok(devlog < hrefs.indexOf(ARTICLES[0].url), "the devlog before the articles");
  assert.deepEqual(hrefs.filter((h) => h.startsWith("/writing/")), ARTICLES.map((a) => a.url));
  const years = [...new Set(ARTICLES.map((a) => a.date.slice(0, 4)))];
  assert.deepEqual(findAll(m, (n) => n.tag === "h3").map(text), years);
  for (const a of ARTICLES) {
    const link = tag(m, "a").find((x) => x.attrs.href === a.url);
    const li = findAll(m, (n) => n.tag === "li" && findAll(n, (x) => x === link).length)[0];
    assert.equal(tag(li, "time")[0].attrs.datetime, a.date);
    assert.ok(text(li).includes(a.title), a.title);
    assert.equal(text(li).includes("In Italian"), a.lang === "it", `${a.url}: language`);
  }
  const md = readFileSync(mdFile(out, "/writing"), "utf-8");
  for (const a of ARTICLES) assert.ok(md.includes(`](${SITE}${a.url})`), `markdown links ${a.url}`);
});

test("/writing/ (the old blog index) now redirects to the /writing page", () => {
  const html = readFileSync(join(out, "writing", "index.html"), "utf-8");
  assert.match(html, /<meta http-equiv="refresh" content="0; url=\/writing">/);
});

// ---------------------------------------------------------------- breadcrumbs

/** The breadcrumb of a page: [text, href or null for the current page]. */
function crumbs(url) {
  const nav = navLabelled(main(page(out, url).tree), "Breadcrumb");
  assert.equal(nav.length, 1, `${url}: one breadcrumb`);
  return tag(nav[0], "li").map((li) => {
    const a = tag(li, "a")[0];
    return [text(li), a ? a.attrs.href : null];
  });
}

for (const url of CASES) {
  test(`${url}: breadcrumb Work / ${CASE_CRUMBS[url]}`, () => {
    assert.deepEqual(crumbs(url), [["Work", "/work"], [CASE_CRUMBS[url], null]]);
  });
}
for (const p of PROJECTS) {
  const want = CASES.includes(p.parent)
    ? [["Work", "/work"], ["Earlier projects", "/work#earlier"], [p.title, null]]
    : [["About", "/about"], [p.title, null]];
  test(`${p.url}: breadcrumb ${want.map((c) => c[0]).join(" / ")}`, () => {
    assert.deepEqual(crumbs(p.url), want);
  });
}
for (const a of ARTICLES) {
  test(`${a.url}: breadcrumb Writing / title`, () => {
    assert.deepEqual(crumbs(a.url), [["Writing", "/writing"], [a.title, null]]);
  });
}
for (const url of ["/founder", "/investor"]) {
  test(`${url}: breadcrumb About / ${url === "/founder" ? "Founder" : "Investor"}`, () => {
    assert.deepEqual(crumbs(url), [["About", "/about"], [url === "/founder" ? "Founder" : "Investor", null]]);
  });
}

test("breadcrumbs and case navigation stay out of the markdown copies", () => {
  for (const url of [...CASES, ARTICLES[0].url, EARLIER[0].url]) {
    const md = readFileSync(mdFile(out, url), "utf-8");
    assert.ok(!md.includes(`[Work](${SITE}/work)`) && !md.includes(`[Writing](${SITE}/writing)`), url);
    assert.ok(!md.includes("Previous case") && !md.includes("Next case"), url);
  }
});

// ---------------------------------------------------------------- Previous / All work / Next

CASES.forEach((url, i) => {
  test(`${url}: Previous case, All work and Next case at the end, with the neighbours' titles`, () => {
    const nav = navLabelled(main(page(out, url).tree), "Cases");
    assert.equal(nav.length, 1);
    const prev = CASES[(i + CASES.length - 1) % CASES.length];
    const next = CASES[(i + 1) % CASES.length];
    const l = links(nav[0]);
    assert.deepEqual(l.map((x) => x.href), [prev, "/work", next]);
    assert.ok(l[0].text.startsWith("Previous case") && l[0].text.includes(CASE_TITLES[prev]), l[0].text);
    assert.equal(l[1].text, "All work");
    assert.ok(l[2].text.startsWith("Next case") && l[2].text.includes(CASE_TITLES[next]), l[2].text);
  });
});

for (const p of EARLIER) {
  test(`${p.url}: All work at the end`, () => {
    const m = main(page(out, p.url).tree);
    const nav = navLabelled(m, "Earlier projects");
    assert.equal(nav.length, 1);
    assert.deepEqual(links(nav[0]).map((l) => [l.text, l.href]), [["All work", "/work"]]);
  });
}

for (const a of ARTICLES) {
  test(`${a.url}: All writing goes to the /writing page`, () => {
    const nav = navLabelled(main(page(out, a.url).tree), "More writing")[0];
    assert.ok(links(nav).some((l) => l.text === "All writing" && l.href === "/writing"));
  });
}

// ---------------------------------------------------------------- footer

for (const url of ALL) {
  test(`${url}: the footer has a site map in four columns, Work, Writing, About and Contact`, () => {
    const { tree } = page(out, url);
    const footer = tag(tree, "footer")[0];
    const map = navLabelled(footer, "Site map");
    assert.equal(map.length, 1);
    assert.deepEqual(tag(map[0], "h2").map(text), ["Work", "Writing", "About", "Contact"]);
  });
}

test("the site map links every page but the home, Founder and Investor included, and every link resolves", () => {
  const { tree } = page(out, "/about");
  const map = navLabelled(tag(tree, "footer")[0], "Site map")[0];
  const l = links(map);
  const hrefs = l.map((x) => x.href);
  for (const p of PAGES.filter((x) => x.url !== "/")) assert.ok(hrefs.includes(p.url), `site map links ${p.url}`);
  assert.ok(hrefs.includes("/work#earlier"), "Earlier projects");
  assert.ok(hrefs.includes(DEVLOG), "Hectiq Devlog");
  assert.ok(hrefs.includes(CONFIG.bookingUrl), "Book a call");
  for (const href of hrefs.filter((h) => h.startsWith("/"))) {
    const file = resolveInternal(out, href);
    assert.ok(file, `${href} is a built page`);
    const hash = href.split("#")[1];
    if (hash) assert.ok(readFileSync(file, "utf-8").includes(`id="${hash}"`), `${href}: #${hash}`);
  }
  const md = readFileSync(mdFile(out, "/about"), "utf-8");
  assert.ok(!md.includes("Site map") && !md.includes(`[All work](${SITE}/work)`), "the site map is not in the markdown copy");
});

// ---------------------------------------------------------------- home

test("home: short; the cases, Also and the long texts of the other pages are no longer on it", () => {
  const { tree } = page(out, "/");
  const m = main(tree);
  const ids = findAll(m, (n) => n.tag === "section" && n.attrs.id).map((n) => n.attrs.id);
  for (const id of ["founder", "sovereignty", "investor", "about"]) assert.ok(!ids.includes(id), `section #${id} left the home`);
  assert.equal(tag(m, "h4").length, 0, "no Problem / What I did / Result");
  assert.equal(byClass(m, "pdr").length + byClass(m, "sks").length + byClass(m, "also").length, 0);
  const t = norm(plainText(m));
  for (const gone of ["Extended the open source BabylonJS glTF exporter", "MSC cruise ships", "Spiga is my holding",
    "Production tools and pipelines", "What ties them together"]) {
    assert.ok(!t.includes(gone), `"${gone}" left the home`);
  }
});

test("home: the four sides each link to their page, Engineer to /work", () => {
  const cards = byClass(page(out, "/").tree, "fc");
  assert.deepEqual(cards.map((c) => c.attrs.href), ["/work", "/founder", "/nephelos", "/investor"]);
});

test("home: Selected work, three cards with image, title, result and Read the case, and All work", () => {
  const { tree } = page(out, "/");
  const sec = findAll(tree, (n) => n.tag === "section" && n.attrs["aria-labelledby"] === "selected-h")[0];
  assert.ok(sec, "a Selected work section");
  assert.equal(text(findAll(sec, (n) => n.attrs.id === "selected-h")[0]), "Selected work");
  const cards = byClass(sec, "cc");
  assert.deepEqual(cards.map((c) => c.attrs.href), CASES);
  cards.forEach((c, i) => {
    assert.equal(tag(c, "img").length, 1);
    assert.ok(text(c).includes(CASE_TITLES[CASES[i]]));
    assert.ok(text(c).endsWith("Read the case"));
  });
  assert.ok(links(sec).some((l) => l.text === "All work" && l.href === "/work"));
});

test("home: Writing shows the three newest articles and All writing", () => {
  const { tree } = page(out, "/");
  const sec = findAll(tree, (n) => n.tag === "section" && n.attrs.id === "writing")[0];
  const hrefs = links(sec).map((l) => l.href);
  assert.deepEqual(hrefs.filter((h) => h.startsWith("/writing/")), ARTICLES.slice(0, 3).map((a) => a.url));
  assert.ok(links(sec).some((l) => l.text === "All writing" && l.href === "/writing"));
  assert.ok(hrefs.includes(DEVLOG));
});

test("home: Work with me, a line and the buttons, then the contacts", () => {
  const { tree } = page(out, "/");
  const sec = findAll(tree, (n) => n.tag === "section" && n.attrs.id === "work")[0];
  const hrefs = links(sec).map((l) => l.href);
  assert.ok(hrefs.includes("/work-with-me") && hrefs.includes(CONFIG.bookingUrl), hrefs.join(" "));
  assert.ok(findAll(tree, (n) => n.attrs && n.attrs.id === "contact").length === 1);
});

// ---------------------------------------------------------------- labels

for (const p of PAGES) {
  test(`${p.url}: no section number in the labels`, () => {
    const { tree } = page(out, p.url);
    const labels = [...byClass(main(tree), "eb"), ...byClass(main(tree), "cl")].map((n) => norm(plainText(n)));
    for (const l of labels) assert.ok(!/^\d{2}\b/.test(l), `"${l}"`);
  });
}

// ---------------------------------------------------------------- machines

test("sitemap.xml and llms.txt include /work and /writing", () => {
  const xml = readFileSync(join(out, "sitemap.xml"), "utf-8");
  const llms = readFileSync(join(out, "llms.txt"), "utf-8");
  for (const u of ["/work", "/writing"]) {
    assert.ok(xml.includes(`<loc>${SITE}${u}</loc>`), `sitemap ${u}`);
    assert.ok(llms.includes(`(${SITE}${u}.md)`), `llms.txt ${u}.md`);
  }
});
