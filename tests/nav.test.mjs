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

// The cases, in the order of /work and of the Previous / Next loop; the home shows the first three only
const CASES = ["/work/luxottica", "/work/flight-simulator", "/work/hololens", "/work/design-connected"];
const HOME_CASES = CASES.slice(0, 3);
const CASE_TITLES = {
  "/work/luxottica": "Luxottica: tools and 3D pipelines for 100+ artists",
  "/work/flight-simulator": "Microsoft Flight Simulator: the glTF pipeline",
  "/work/hololens": "HoloLens for industry",
  "/work/design-connected": "Design Connected: Connecter for 3ds Max",
};
const CASE_CRUMBS = { "/work/luxottica": "Luxottica", "/work/flight-simulator": "Flight Simulator", "/work/hololens": "HoloLens for industry",
  "/work/design-connected": "Design Connected" };
// The original project pages listed under Earlier projects on /work: those of the case pages
const EARLIER = PROJECTS.filter((p) => CASES.includes(p.parent));
// The earlier Unity pages, a minor section at the end of /work
const UNITY = PROJECTS.filter((p) => p.parent === "/work");
// The names of the earlier projects on their cards
const EARLIER_NAMES = ["Microsoft Flight Simulator", "Le Mont Saint Michel", "HoloTour", "Nomadeec", "Naval Group", "Vinci",
  "UPSA", "Holocrane Simulator", "BGC Engineering"];
const MENU = [["Work", "/work"], ["Writing", "/writing"], ["Nephelos", "/nephelos"], ["About", "/about"],
  ["Work with me", "/work-with-me"]];

/** The item of the main menu that is current on a page: by its own path, or the one of its section. */
function currentItem(url) {
  if (url === "/") return null;
  if (url === "/work" || CASES.includes(url)) return "/work";
  if (url.startsWith("/work/archive/")) return "/work";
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

test("/work: Selected cases with the earlier projects under them, then Also and Earlier Unity work, with a jump link to each", () => {
  const { tree } = page(out, "/work");
  const m = main(tree);
  const ids = findAll(m, (n) => n.tag === "section" && n.attrs.id).map((n) => n.attrs.id);
  assert.deepEqual(ids, ["cases", "also", "unity"]);
  const jump = navLabelled(m, "On this page");
  assert.equal(jump.length, 1);
  assert.deepEqual(links(jump[0]).map((l) => [l.text, l.href]), [["Selected cases 4", "#cases"], ["Earlier projects 9", "#earlier"],
    ["Also 1", "#also"], ["Earlier Unity work 5", "#unity"]]);
  const headings = findAll(m, (n) => n.tag === "h2").map(text);
  assert.ok(headings.includes("Selected cases"));
  assert.ok(headings.includes("Also"));
  assert.ok(headings.some((h) => /^Earlier projects · 2016-2019$/.test(h)), headings.join(" | "));
  assert.ok(headings.includes("Earlier Unity work"));
});

test("/work: Earlier projects is a sub-heading of the cases section, after the case cards, styled as an eyebrow", () => {
  const sec = findAll(page(out, "/work").tree, (n) => n.tag === "section" && n.attrs.id === "cases")[0];
  const w = sec.children.find((c) => c.tag);
  const kids = w.children.filter((c) => c.tag);
  const at = (pred) => kids.findIndex(pred);
  const caseList = at((n) => n.tag === "ul" && classes(n).includes("big"));
  const earlier = at((n) => n.attrs.id === "earlier");
  assert.ok(caseList >= 0 && earlier > caseList, "the earlier projects come after the case cards");
  assert.equal(kids[earlier].tag, "h2");
  assert.ok(classes(kids[earlier]).includes("eb"), "same eyebrow style");
  assert.equal(text(kids[earlier]), "Earlier projects · 2016-2019");
  assert.ok(classes(kids[earlier + 1]).includes("intro"), "then the intro line");
  assert.equal(kids[earlier + 2].tag, "ul", "then the cards");
  assert.ok(text(kids[earlier + 3]).startsWith("Flight Simulator image: Microsoft / Asobo Studio · Images: HoloForge"), "then the credit");
});

/** The section of /work with this id. */
const section = (id) => findAll(page(out, "/work").tree, (n) => n.tag === "section" && n.attrs.id === id)[0];
/** The two card lists of the cases section: the cases, then the earlier projects. */
const caseLists = () => tag(section("cases"), "ul").filter((n) => classes(n).includes("ccs"));
/** The cards of a section of /work: the .cc elements, links or not. */
const sectionCards = (id) => {
  if (id === "cases") return byClass(caseLists()[0], "cc");
  if (id === "earlier") return byClass(caseLists()[1], "cc");
  return byClass(section(id), "cc");
};
/** The parts of a card shared with the case cards: image box, label row, title. */
function assertCaseLike(card, where) {
  const kids = card.children.filter((c) => c.tag);
  assert.ok(classes(kids[0]).includes("fth"), `${where}: opens with the image box`);
  assert.equal(byClass(card, "cs-m").length, 1, `${where}: a label row`);
  assert.equal(tag(card, "h3").length, 1, `${where}: a title`);
}

test("/work: Also is the Hectiq card alone, built like the case cards, linking to /founder; no MSC card", () => {
  const cards = sectionCards("also");
  assert.equal(cards.length, 1);
  assert.deepEqual(cards.map((c) => text(tag(c, "h3")[0])), ["Hectiq"]);
  cards.forEach((c, i) => assertCaseLike(c, `Also ${i + 1}`));
  assert.deepEqual(cards.map((c) => (c.tag === "a" ? c.attrs.href : null)), ["/founder"]);
  assert.equal(tag(cards[0], "img").length, 1, "Hectiq has a picture");
  // full width on the phone like the other cards, not the 56 px thumbnail of the home page
  assert.equal(tag(cards[0], "img")[0].attrs.sizes, "(max-width: 760px) 100vw, 340px", "Hectiq image sizes");
  for (const s of tag(cards[0], "source")) assert.equal(s.attrs.sizes, "(max-width: 760px) 100vw, 340px", "Hectiq source sizes");
  const sec = findAll(page(out, "/work").tree, (n) => n.tag === "section" && n.attrs.id === "also")[0];
  assert.deepEqual(links(sec).map((l) => l.href), ["/founder"]);
  assert.equal(byClass(sec, "al").length + byClass(sec, "als").length, 0, "no more small boxes");
  const md = readFileSync(mdFile(out, "/work"), "utf-8");
  assert.ok(!md.includes("MSC cruise ships") && !md.includes("Real-time content for the live shows"), "no MSC card in the markdown copy");
  assert.ok(!norm(plainText(main(page(out, "/work").tree))).includes("MSC"), "no MSC card on /work");
});

test("home and Work with me keep their MSC mentions", () => {
  assert.ok(norm(plainText(main(page(out, "/").tree))).includes("MSC"), "home clients");
  assert.ok(norm(plainText(main(page(out, "/work-with-me").tree))).includes("MSC"), "Work with me proof line");
});

test("/work: Earlier projects is nine cards like the case cards, one per original project page, no table", () => {
  const cards = sectionCards("earlier");
  assert.equal(caseLists().length, 2, "the cases, then the earlier projects");
  assert.equal(EARLIER.length, 9);
  assert.deepEqual(cards.map((c) => c.attrs.href), EARLIER.map((p) => p.url));
  cards.forEach((c, i) => {
    assertCaseLike(c, EARLIER[i].url);
    assert.equal(tag(c, "img").length, 1, `${EARLIER[i].url}: a picture`);
    assert.equal(text(tag(c, "h3")[0]), EARLIER_NAMES[i]);
    assert.ok(text(byClass(c, "cs-m")[0]).startsWith(EARLIER[i].date.slice(0, 4)), `${EARLIER[i].url}: the year first`);
  });
  assert.equal(tag(section("cases"), "table").length, 0);
  const md = readFileSync(mdFile(out, "/work"), "utf-8");
  for (const p of EARLIER) assert.ok(md.includes(`](${SITE}${p.url})`), `markdown links ${p.url}`);
  assert.ok(!/\bClient\b/.test(md), "no Client column in the markdown copy");
});

test("/work: Earlier Unity work is a minor section, a plain list of the five Unity pages, newest first", () => {
  const { tree } = page(out, "/work");
  const sec = findAll(tree, (n) => n.tag === "section" && n.attrs.id === "unity")[0];
  assert.equal(UNITY.length, 5);
  assert.deepEqual(links(sec).map((l) => [l.text, l.href]), UNITY.map((p) => [p.title, p.url]));
  assert.equal(byClass(sec, "cc").length + tag(sec, "img").length, 0, "no cards, no pictures");
  const md = readFileSync(mdFile(out, "/work"), "utf-8");
  for (const p of UNITY) assert.ok(md.includes(`](${SITE}${p.url})`), `markdown links ${p.url}`);
});

test("/about: the earlier Unity work moved to /work", () => {
  const { tree } = page(out, "/about");
  assert.ok(!text(main(tree)).includes("Earlier Unity work"));
  for (const p of UNITY) assert.ok(!links(main(tree)).some((l) => l.href === p.url), p.url);
});

test("/work: the four cases as cards with an image, a result line and Read the case", () => {
  const cards = sectionCards("cases");
  assert.deepEqual(cards.map((c) => c.attrs.href), CASES);
  cards.forEach((c, i) => {
    assert.equal(tag(c, "img").length, 1, `${CASES[i]}: an image`);
    assert.ok(text(c).includes(CASE_TITLES[CASES[i]]), CASE_TITLES[CASES[i]]);
    assert.ok(text(c).endsWith("Read the case"), text(c));
    assert.ok(text(byClass(c, "cs-m")[0]).startsWith(`Case 0${i + 1} `), `${CASES[i]}: Case 0${i + 1}`);
  });
});

test("/work: Design Connected is Case 04, with the Connecter capture and its result line", () => {
  const c = sectionCards("cases")[3];
  assert.equal(c.attrs.href, "/work/design-connected");
  assert.deepEqual(byClass(c, "cs-m")[0].children.filter((x) => x.tag).map(text), ["Case 04", "Design Connected · 2021-2023"]);
  assert.equal(text(tag(c, "h3")[0]), "Design Connected: Connecter for 3ds Max");
  assert.match(tag(c, "img")[0].attrs.src, /^\/assets\/img\/design-connected\/connecter-add-asset-\d+\.jpg$/);
  assert.equal(text(byClass(c, "cc-r")[0]), "A new release of the plugin with more features, then support and improvements until 2023.");
  const md = readFileSync(mdFile(out, "/work"), "utf-8");
  assert.ok(md.includes(`](${SITE}/work/design-connected)`), "the markdown copy links the case");
});

test("/work/design-connected: Case 04 meta, two figures, At a glance, no original project pages", () => {
  const { tree } = page(out, "/work/design-connected");
  const m = main(tree);
  assert.deepEqual(byClass(m, "cs-m")[0].children.filter((x) => x.tag).map(text), ["Case 04", "Design Connected", "2021-2023"]);
  assert.equal(text(tag(m, "h1")[0]), "Connecter, the 3ds Max plugin of Design Connected");
  assert.equal(tag(m, "figure").length, 2);
  assert.ok(!text(m).includes("Original project pages"));
  assert.equal(byClass(m, "arcs").length, 0);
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
    : [["Work", "/work"], ["Earlier Unity work", "/work#unity"], [p.title, null]];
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

for (const p of PROJECTS) {
  // the nav is named after the section of /work the page is listed under
  const section = CASES.includes(p.parent) ? "Earlier projects" : "Earlier Unity work";
  test(`${p.url}: All work at the end, in a nav named ${section}`, () => {
    const m = main(page(out, p.url).tree);
    const nav = navLabelled(m, section);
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

test("the Work column of the site map: All work, the four cases in order, Earlier projects", () => {
  const map = navLabelled(tag(page(out, "/about").tree, "footer")[0], "Site map")[0];
  const col = tag(map, "ul").find((u) => u.attrs["aria-labelledby"] === "smap-work");
  assert.deepEqual(links(col).map((l) => [l.text, l.href]), [["All work", "/work"], ...CASES.map((u) => [CASE_CRUMBS[u], u]),
    ["Earlier projects", "/work#earlier"]]);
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
  assert.deepEqual(cards.map((c) => c.attrs.href), HOME_CASES, "the first three cases only");
  cards.forEach((c, i) => {
    assert.equal(tag(c, "img").length, 1);
    assert.ok(text(c).includes(CASE_TITLES[HOME_CASES[i]]));
    assert.ok(text(c).endsWith("Read the case"));
  });
  assert.ok(links(sec).some((l) => l.text === "All work" && l.href === "/work"));
});

test("home: Writing is the intro and All writing; no devlog box, no article cards", () => {
  const { tree } = page(out, "/");
  const sec = findAll(tree, (n) => n.tag === "section" && n.attrs.id === "writing")[0];
  const hrefs = links(sec).map((l) => l.href);
  assert.deepEqual(hrefs.filter((h) => h.startsWith("/writing/")), []);
  assert.ok(links(sec).some((l) => l.text === "All writing" && l.href === "/writing"));
  assert.equal(byClass(sec, "wf").length + byClass(sec, "ocs").length + tag(sec, "img").length, 0);
  assert.equal(hrefs.filter((h) => h === DEVLOG).length, 1, "only the devlog link of the intro");
  const md = readFileSync(mdFile(out, "/"), "utf-8");
  for (const a of ARTICLES) assert.ok(!md.includes(`](${SITE}${a.url})`), `no article in the markdown copy: ${a.url}`);
});

test("home: Naval Group and Vinci are no longer in the clients", () => {
  const { tree } = page(out, "/");
  const strip = byClass(main(tree), "nm")[0];
  const names = tag(strip, "li").map(text);
  assert.deepEqual(names, ["Luxottica", "Microsoft Flight Simulator (at Asobo Studio)", "MSC", "Design Connected"]);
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

test("sitemap.xml and llms.txt include /work, /writing and every case, each with its markdown copy", () => {
  const xml = readFileSync(join(out, "sitemap.xml"), "utf-8");
  const llms = readFileSync(join(out, "llms.txt"), "utf-8");
  for (const u of ["/work", "/writing", ...CASES]) {
    assert.ok(readFileSync(mdFile(out, u), "utf-8").length > 0, `${u}.md`);
    assert.ok(xml.includes(`<loc>${SITE}${u}</loc>`), `sitemap ${u}`);
    assert.ok(llms.includes(`(${SITE}${u}.md)`), `llms.txt ${u}.md`);
  }
});
