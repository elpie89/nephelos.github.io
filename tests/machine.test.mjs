// node --test   What crawlers and agents read: JSON-LD, sitemap.xml, robots.txt, llms.txt, markdown copies.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import {
  APPROVED, CONFIG, FIXTURES, buildTemp, cleanup, page, findAll, textOf, mdFile, norm,
} from "./helpers.mjs";

let out;
before(() => {
  out = buildTemp();
});
after(cleanup);

const SITE = CONFIG.siteUrl;

/** Parsed JSON-LD objects of a page (a @graph is flattened). */
function jsonLd(url) {
  const { tree } = page(out, url);
  const items = [];
  for (const s of findAll(tree, (n) => n.tag === "script" && n.attrs.type === "application/ld+json")) {
    const data = JSON.parse(textOf(s)); // throws (and fails the test) on invalid JSON
    assert.equal(data["@context"], "https://schema.org");
    items.push(...(data["@graph"] || [data]));
  }
  return items;
}

function checkPerson(p) {
  assert.equal(p.name, "Luca Pierabella");
  assert.equal(p.url, `${SITE}/`);
  assert.equal(p.jobTitle, "Engineer");
  assert.equal(p.email, "hello@nephelos.com");
  assert.equal(p.address.addressLocality, "Bordeaux");
  assert.equal(p.address.addressCountry, "FR");
  const works = JSON.stringify(p.worksFor);
  assert.match(works, /"name":"Hectiq"/);
  assert.match(works, /"roleName":"CEO"/);
  const alumni = p.alumniOf.map((a) => a.name).join(" | ");
  assert.match(alumni, /BigRock/);
  assert.match(alumni, /L'Aquila/);
  for (const k of ["3ds Max", "3D pipelines", "glTF", "photogrammetry", "Gaussian splatting", "real-time graphics", "Unity",
    "Unreal Engine", "AI agents", "self-hosting", "digital sovereignty", "value investing"]) {
    assert.ok(p.knowsAbout.includes(k), `knowsAbout misses ${k}`);
  }
  assert.ok(Array.isArray(p.sameAs) && p.sameAs.includes("https://hectiqgames.substack.com/"));
  for (const u of p.sameAs) assert.match(u, /^https:\/\//);
}

test("home: JSON-LD Person and WebSite with the required fields", () => {
  const items = jsonLd("/");
  const person = items.filter((i) => i["@type"] === "Person");
  const site = items.filter((i) => i["@type"] === "WebSite");
  assert.equal(person.length, 1);
  assert.equal(site.length, 1);
  checkPerson(person[0]);
  assert.equal(site[0].url, `${SITE}/`);
  assert.equal(site[0].name, "Luca Pierabella");
  assert.equal(site[0].inLanguage, "en");
});

test("/about: JSON-LD Person with the required fields", () => {
  const items = jsonLd("/about");
  assert.deepEqual(items.map((i) => i["@type"]), ["Person"]);
  checkPerson(items[0]);
});

test("the other pages carry no Person (title and H1 are enough there)", () => {
  for (const p of APPROVED.filter((x) => x.url !== "/" && x.url !== "/about")) {
    assert.deepEqual(jsonLd(p.url), [], p.url);
  }
});

test("sitemap.xml lists exactly the pages of the approved table, no markdown", () => {
  const xml = readFileSync(join(out, "sitemap.xml"), "utf-8");
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9">/);
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual([...locs].sort(), APPROVED.map((p) => SITE + p.url).sort());
  assert.ok(!xml.includes(".md<"));
});

test("robots.txt lets every crawler in, AI crawlers included, and names the sitemap", () => {
  const txt = readFileSync(join(out, "robots.txt"), "utf-8");
  assert.match(txt, /^User-agent: \*$/m);
  const disallows = txt.split("\n").filter((l) => /^\s*disallow\s*:\s*\S/i.test(l));
  assert.deepEqual(disallows, [], "no Disallow rule with a path");
  for (const bot of ["GPTBot", "ClaudeBot", "Google-Extended", "CCBot", "OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot",
    "Claude-User", "PerplexityBot"]) {
    // a bot-specific group could only restrict it: there must be none
    assert.ok(!new RegExp(`user-agent:\\s*${bot}`, "i").test(txt), `${bot} has its own group`);
  }
  assert.match(txt, new RegExp(`^Sitemap: ${SITE}/sitemap\\.xml$`, "m"));
});

test("llms.txt is the approved text (section 11), byte for byte", () => {
  assert.equal(readFileSync(join(out, "llms.txt"), "utf-8"), readFileSync(join(FIXTURES, "llms.txt"), "utf-8"));
});

for (const p of APPROVED) {
  test(`${p.url}: the markdown copy is clean and starts with the H1`, () => {
    const md = readFileSync(mdFile(out, p.url), "utf-8");
    assert.ok(md.startsWith(`# ${p.h1}\n\n`), md.slice(0, 80));
    assert.equal((md.match(/^# /gm) || []).length, 1, "one H1");
    assert.ok(!/<\/?[a-z][^>]*>/i.test(md), "no HTML tags");
    assert.ok(!/&(amp|lt|gt|quot|#\d+);/.test(md), "no HTML entities");
    assert.ok(md.includes("## Let's talk."), "contact block");
    assert.ok(md.includes("hello@nephelos.com"));
    // the text of every paragraph of <main> is in the copy
    const { tree } = page(out, p.url);
    const main = findAll(tree, (n) => n.tag === "main")[0];
    const plain = md.replace(/\\([\\*_[\]`])/g, "$1").replace(/\*\*/g, "").replace(/\]\([^)]*\)/g, "").replace(/\[/g, "");
    // (data-nomd is limited to label classes by the build; copy.test.mjs checks the approved copy itself)
    for (const para of findAll(main, (n) => n.tag === "p" && !("data-nomd" in n.attrs))) {
      // a data-label ("Why games") is written as "**Why games.**" before its sentence: compare the sentence
      const t = norm(para.children.filter((c) => typeof c === "string" || !("data-label" in c.attrs)).map(textOf).join(""));
      if (t) assert.ok(norm(plain).includes(t), `missing in ${p.url}.md: ${t.slice(0, 60)}`);
    }
  });
}

test("llms.txt links to markdown copies that exist", () => {
  const txt = readFileSync(join(out, "llms.txt"), "utf-8");
  const md = [...txt.matchAll(/\]\((https:\/\/pierabellaluca\.com\/[^)]+\.md)\)/g)].map((m) => m[1]);
  assert.equal(md.length, 8);
  for (const u of md) assert.ok(existsSync(join(out, u.slice(SITE.length + 1))), u);
});

// Optional cross-check against the approved texts file itself: SITE_TEXTS=/path/to/texts.md node --test
const TEXTS = process.env.SITE_TEXTS;
test("the fixtures match the approved texts file (SITE_TEXTS)", { skip: !TEXTS && "SITE_TEXTS not set" }, () => {
  const t = readFileSync(TEXTS, "utf-8");
  const llms = t.split("## 11.")[1].match(/```markdown\n([\s\S]*?)\n```/)[1];
  assert.equal(readFileSync(join(FIXTURES, "llms.txt"), "utf-8"), `${llms}\n`);
  const rows = t.split("\n").filter((l) => l.startsWith("| `/")).map((l) => {
    const c = l.split(/(?<!\\)\|/).map((s) => s.trim());
    return {
      url: c[1].match(/`([^`]+)`/)[1], h1: c[2], title: c[3].replace(/`/g, "").replace(/\\\|/g, "|"), description: c[4].replace(/`/g, ""),
    };
  });
  assert.deepEqual(rows, APPROVED);
});
