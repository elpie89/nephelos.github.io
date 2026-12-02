// node --test   The generator: templates, config, flags and the output checks.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  build, render, checkOutput, loadConfig, bookingHref, pageMarkdown, mdPath, PAGES,
} from "../build.mjs";
import * as B from "../build.mjs";
import { buildTemp, cleanup, page, findAll, textOf, mdFile, htmlPath, CONFIG } from "./helpers.mjs";

after(cleanup);

const ctx = (vars = {}, flags = {}) => ({ page: { id: "about" }, where: "test", vars, flags });

test("render substitutes variables, urls, includes and flags", () => {
  assert.equal(render("<a href=\"{{url:founder}}\"{{navcur:about}}>{{x}}</a>", ctx({ x: "Hi" })),
    '<a href="/founder" aria-current="page">Hi</a>');
  assert.equal(render("A{{#if on}} B{{/if}}{{#if off}} C{{/if}}", ctx({}, { on: true, off: false })), "A B");
  assert.match(render("{{include:arrow}}", ctx()), /^<svg class="ar"/);
});

test("render numbers the images in page order: a picture inside a partial comes before one written after it", () => {
  const html = render("{{include:case-cards}}<p>{{picture:painted-kingdoms-7}}</p>", ctx());
  const imgs = [...html.matchAll(/<img [^>]*>/g)].map((m) => m[0]);
  assert.equal(imgs.length, 4, "three case cards and the picture after them");
  assert.match(imgs[0], /luxottica/, "the first image of the page is the first card's");
  assert.ok(!imgs[0].includes('loading="lazy"'), "the first image (in the partial) loads eagerly");
  assert.match(imgs[3], /painted-kingdoms-7/);
  assert.ok(imgs[3].includes('loading="lazy"'), "the picture written after the partial loads lazily");
});

test("an archived project's parent must be a case page or work", () => {
  const dir = mkdtempSync(join(tmpdir(), "plsite-parent-"));
  try {
    const file = join(dir, "projects.json");
    const entry = (parent) => [{ slug: "x", title: "X", date: "2017-05", lang: "en", oldPath: "/portfolio/x/", parent }];
    for (const ok of ["hololens", "flight-simulator", "luxottica", "work"]) {
      writeFileSync(file, JSON.stringify(entry(ok)));
      assert.equal(B.loadCollection("archive", file)[0].parent, ok);
    }
    for (const bad of ["about", "founder", "home", "writing", "nope", undefined]) {
      writeFileSync(file, JSON.stringify(entry(bad)));
      assert.throws(() => B.loadCollection("archive", file), /parent must be a case page id or work/, String(bad));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("render fails on anything unknown", () => {
  assert.throws(() => render("{{nope}}", ctx()), /unknown placeholder/);
  assert.throws(() => render("{{url:nope}}", ctx()), /unknown page/);
  assert.throws(() => render("{{#if nope}}x{{/if}}", ctx()), /unknown flag/);
  assert.throws(() => render("{{include:nope}}", ctx()), /partial not found/);
});

test("checkOutput fails the build on an em dash, an editorial note or a placeholder", () => {
  const dir = mkdtempSync(join(tmpdir(), "plsite-check-"));
  try {
    writeFileSync(join(dir, "ok.html"), "<p>Fine - a hyphen, and an en dash \u2013 too.</p>");
    checkOutput(dir);
    writeFileSync(join(dir, "a.html"), "<p>one \u2014 two</p>");
    assert.throws(() => checkOutput(dir), /em dash/);
    rmSync(join(dir, "a.html"));
    mkdirSync(join(dir, "sub"));
    // an editorial note: a bracketed all-caps marker at the start of a bracket, or the warning sign
    for (const note of ["Result. [TODO add a number]", "Result. [NOTE: check]", "[FROM EDITOR, optional: a number]", "Careful \u26a0 here"]) {
      writeFileSync(join(dir, "sub", "b.md"), note);
      assert.throws(() => checkOutput(dir), /editorial note/, note);
    }
    // ordinary brackets are fine: markdown links (an acronym first too), a capitalised word, a single capital
    writeFileSync(join(dir, "sub", "b.md"), "[Selected work](https://example.org) [A] [AI] [Case 01] [ADN forum](https://e.org)");
    checkOutput(dir);
    // but not a note that merely sits next to a link
    writeFileSync(join(dir, "sub", "b.md"), "[TODO fix] [link](https://e.org)");
    assert.throws(() => checkOutput(dir), /editorial note/);
    // a link whose text starts with a marker word is a note, in markdown or in HTML
    for (const note of ["[NOTE: verify](later)", "See [TODO link this](/about).", "[FIXME](x)", "[TBD later](/a)",
      "[XXX check](/a)", '<a href="/about">TODO link this</a>', '<p>See <a class="x" href="/a"> FIXME</a></p>']) {
      writeFileSync(join(dir, "sub", "b.md"), note);
      assert.throws(() => checkOutput(dir), /editorial note/, note);
    }
    // an acronym or a word that merely starts with a marker is not
    writeFileSync(join(dir, "sub", "b.md"),
      '[ADN forum](https://e.org) [NOTES on Max](/a) [TODOS](/b) <a href="/c">ADN forum</a> <a href="/d">Notes</a> NOTE: plain text');
    checkOutput(dir);
    rmSync(join(dir, "sub", "b.md"));
    writeFileSync(join(dir, "c.txt"), "{{left}}");
    assert.throws(() => checkOutput(dir), /placeholder/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("checkOutput fails on the em dash written as an entity, in text, attributes and markdown copies", () => {
  const dir = mkdtempSync(join(tmpdir(), "plsite-check-"));
  const variants = ["&mdash;", "&MDash;", "&#8212;", "&#08212;", "&#000008212;", "&#x2014;", "&#X2014;", "&#x02014;",
    "&#x0002014;", "&#8212", "&#x2014"];
  try {
    // en dashes and other numbers are fine
    writeFileSync(join(dir, "ok.html"), "<p title=\"&ndash;\">&ndash; &#8211; &#x2013; &#82120; &#x20140;</p>");
    checkOutput(dir);
    for (const v of variants) {
      for (const [name, body] of [["t.html", `<p>one ${v} two</p>`], ["a.html", `<a title="one ${v} two" href="/">x</a>`],
        ["c.md", `one ${v} two`], ["d.xml", `<loc>x${v}</loc>`]]) {
        writeFileSync(join(dir, name), body);
        assert.throws(() => checkOutput(dir), /em dash/, `${name}: ${v}`);
        rmSync(join(dir, name));
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("page paths are validated: lowercase segments only, no '..', no empty segment", () => {
  for (const ok of ["/", "/about", "/work/luxottica", "/work-with-me", "/a1/b-2"]) {
    assert.doesNotThrow(() => mdPath(ok), ok);
    assert.doesNotThrow(() => B.htmlFile(ok), ok);
  }
  for (const bad of ["", "about", "/../x", "/a/../b", "/a/..", "/..", "/A", "/x.md", "//evil", "/a/", "/a//b", "/a b",
    "/a\\b", "/%2e%2e", "/a?b", "/a#b"]) {
    assert.throws(() => mdPath(bad), /page path/, JSON.stringify(bad));
    assert.throws(() => B.htmlFile(bad), /page path/, JSON.stringify(bad));
  }
  for (const p of PAGES) assert.doesNotThrow(() => B.validatePagePath(p.path), p.path);
});

test("output file of a page: index.html for the home, <path>.html for the others", () => {
  assert.equal(B.htmlFile("/"), "index.html");
  assert.equal(B.htmlFile("/about"), "about.html");
  assert.equal(B.htmlFile("/work/luxottica"), "work/luxottica.html");
  assert.equal(mdPath("/"), "/index.md");
  assert.equal(mdPath("/work/luxottica"), "/work/luxottica.md");
});

test("markdown link targets are escaped: parentheses, spaces and angle brackets cannot break a link", () => {
  const html = '<main><p><a href="https://e.org/a_(b)?q=1 2">x</a> and <a href="/p(1)">y</a> and <a href="https://e.org/&lt;z&gt;">z</a></p></main>';
  assert.equal(pageMarkdown(html, { siteUrl: "https://e.org" }, "/"),
    "[x](https://e.org/a_%28b%29?q=1%202) and [y](https://e.org/p%281%29) and [z](https://e.org/%3Cz%3E)\n");
});

test("config: defaults, validation and the Book a call fallback", () => {
  const cfg = loadConfig(CONFIG);
  assert.equal(cfg.siteUrl, "https://pierabellaluca.com");
  assert.equal(cfg.email, "hello@nephelos.com");
  assert.equal(bookingHref(loadConfig({ ...CONFIG, bookingUrl: "" })), "mailto:hello@nephelos.com?subject=Book%20a%20call");
  assert.equal(bookingHref(loadConfig({ ...CONFIG, bookingUrl: "https://cal.example.org/luca" })), "https://cal.example.org/luca");
  assert.throws(() => loadConfig({ ...CONFIG, siteUrl: "https://pierabellaluca.com/x" }), /origin/);
  assert.throws(() => loadConfig({ ...CONFIG, bookingUrl: "javascript:alert(1)" }), /https URL/);
  assert.throws(() => loadConfig({ ...CONFIG, linkedinUrl: "http://linkedin.example" }), /https URL/);
  assert.throws(() => loadConfig({ ...CONFIG, email: "not an email" }), /email/);
  assert.equal(loadConfig({ ...CONFIG, ogImage: "/assets/og.png" }).ogImage, "https://pierabellaluca.com/assets/og.png");
  assert.throws(() => loadConfig({ ...CONFIG, ogImage: "http://example.org/og.png" }), /https URL/);
});

test("the pages of the build are the twelve of the page table", () => {
  assert.deepEqual(PAGES.map((p) => p.path), ["/", "/work", "/work/luxottica", "/work/flight-simulator", "/work/hololens",
    "/work/design-connected",
    "/writing", "/founder", "/nephelos", "/investor", "/work-with-me", "/about"]);
});

const BOOKING = "https://cal.com/luca-pierabella/quick-chat";
const LINKEDIN = "https://www.linkedin.com/in/luca-pierabella-93308413/";
const GITHUB = "https://github.com/elpie89";

test("config.json holds the real booking, LinkedIn and GitHub URLs", () => {
  assert.equal(CONFIG.bookingUrl, BOOKING);
  assert.equal(CONFIG.linkedinUrl, LINKEDIN);
  assert.equal(CONFIG.githubUrl, GITHUB);
});

test("default build: Book a call opens the booking page, footer links LinkedIn and GitHub, sameAs lists them", () => {
  const out = buildTemp();
  for (const p of PAGES) {
    const { html, tree } = page(out, p.path);
    const book = findAll(tree, (n) => n.tag === "a" && textOf(n).trim() === "Book a call");
    assert.ok(book.length >= 1, p.path);
    for (const a of book) assert.equal(a.attrs.href, BOOKING, p.path);
    const footer = findAll(tree, (n) => n.tag === "footer")[0];
    const link = (label) => findAll(footer, (n) => n.tag === "a" && textOf(n).trim() === label).map((a) => a.attrs.href);
    // contact block and the site map's Contact column
    assert.deepEqual(link("Book a call"), [BOOKING, BOOKING], p.path);
    assert.deepEqual(link("LinkedIn"), [LINKEDIN], p.path);
    assert.deepEqual(link("GitHub"), [GITHUB], p.path);
    // a link only: no booking widget script or embed
    assert.ok(!/<script(?![^>]*application\/ld\+json)|<iframe|embed\.js|cal\.com\/embed/i.test(html), p.path);
  }
  for (const url of ["/", "/about"]) {
    const ld = JSON.parse(textOf(findAll(page(out, url).tree, (n) => n.tag === "script")[0]));
    const person = (ld["@graph"] || [ld]).find((i) => i["@type"] === "Person");
    assert.deepEqual(person.sameAs, [LINKEDIN, GITHUB, "https://hectiqgames.substack.com/"], url);
  }
  const home = page(out, "/").html;
  assert.match(home, /<meta property="og:image" content="https:\/\/pierabellaluca.com\/assets\/og\/og-home.png">/);
  assert.match(home, /<meta name="twitter:card" content="summary_large_image">/);
});

test("no ogImage configured: no share image on pages without their own, a small card; page overrides still apply", () => {
  const out = buildTemp({ ogImage: "" });
  const home = page(out, "/").html;
  assert.ok(!/og:image|twitter:image/.test(home));
  assert.match(home, /<meta name="twitter:card" content="summary">/);
  const neph = page(out, "/nephelos").html;
  assert.match(neph, /<meta property="og:image" content="https:\/\/pierabellaluca.com\/assets\/og\/og-nephelos.png">/);
  assert.match(neph, /<meta name="twitter:card" content="summary_large_image">/);
});

test("a site-relative ogImage must be a file of src/assets", () => {
  assert.throws(() => buildTemp({ ogImage: "/assets/og/missing.png" }), /missing\.png/);
  // a file of src/ that exists but is outside assets/ is refused too
  assert.throws(() => buildTemp({ ogImage: "/pages.json" }), /pages\.json .*not a file of src\/assets/);
  assert.throws(() => buildTemp({ ogImage: "/layout.html" }), /not a file of src\/assets/);
});

test("og:image:alt and twitter:image:alt are HTML-escaped", () => {
  const out = buildTemp({ ogImageAlt: `Luca's "site" <c> & more` });
  const html = page(out, "/").html;
  const esc = "Luca&#39;s &quot;site&quot; &lt;c&gt; &amp; more";
  assert.ok(html.includes(`<meta property="og:image:alt" content="${esc}">`), "og:image:alt");
  assert.ok(html.includes(`<meta name="twitter:image:alt" content="${esc}">`), "twitter:image:alt");
  assert.ok(!html.includes("<c>"));
});

test("empty links: Book a call writes an email; no LinkedIn or GitHub link and no sameAs for them", () => {
  const out = buildTemp({ bookingUrl: "", linkedinUrl: "", githubUrl: "" });
  const { html, tree } = page(out, "/work-with-me");
  const book = findAll(tree, (n) => n.tag === "a" && textOf(n).trim() === "Book a call");
  assert.ok(book.length >= 2);
  for (const a of book) assert.equal(a.attrs.href, "mailto:hello@nephelos.com?subject=Book%20a%20call");
  assert.ok(!/>LinkedIn</.test(html) && !/>GitHub</.test(html));
  assert.ok(!/linkedin|github/i.test(page(out, "/").html));
});

test("node build.mjs with the default config prints no warning", () => {
  const base = mkdtempSync(join(tmpdir(), "plsite-cli-"));
  try {
    const r = spawnSync(process.execPath, [fileURLToPath(new URL("../build.mjs", import.meta.url)), "--out", join(base, "dist")],
      { encoding: "utf-8" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, "");
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("configured links: booking page, LinkedIn, GitHub (also in sameAs) and og:image", () => {
  const out = buildTemp({
    bookingUrl: "https://cal.example.org/luca",
    linkedinUrl: "https://www.linkedin.com/in/example",
    githubUrl: "https://github.com/example",
    ogImage: "/assets/og/og-luxottica.png",
  });
  const { html, tree } = page(out, "/");
  const book = findAll(tree, (n) => n.tag === "a" && textOf(n).trim() === "Book a call");
  for (const a of book) assert.equal(a.attrs.href, "https://cal.example.org/luca");
  assert.match(html, /<a class="btn gh ln" href="https:\/\/www.linkedin.com\/in\/example" rel="me">LinkedIn<\/a>/);
  assert.match(html, /<a class="btn gh ln" href="https:\/\/github.com\/example" rel="me">GitHub<\/a>/);
  const ld = JSON.parse(textOf(findAll(tree, (n) => n.tag === "script")[0]));
  const person = ld["@graph"].find((i) => i["@type"] === "Person");
  assert.deepEqual(person.sameAs, ["https://www.linkedin.com/in/example", "https://github.com/example", "https://hectiqgames.substack.com/"]);
  assert.match(html, /<meta property="og:image" content="https:\/\/pierabellaluca.com\/assets\/og\/og-luxottica.png">/);
  assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
});

test("flag italianByOrigin removes the sentence everywhere, and only it", () => {
  const on = buildTemp();
  const off = buildTemp({ flags: { italianByOrigin: false } });
  for (const url of ["/about"]) {
    assert.ok(page(on, url).html.includes("Italian by origin."));
    assert.ok(!page(off, url).html.includes("Italian by origin"));
    assert.ok(!readFileSync(mdFile(off, url), "utf-8").includes("Italian by origin"));
    assert.ok(page(off, url).html.includes("an engineer based in Bordeaux, France.</p>"));
  }
});

test("flag writingNephelosSoon removes the Soon sentence of Writing, and only it", () => {
  const off = buildTemp({ flags: { writingNephelosSoon: false } });
  const html = page(off, "/").html;
  assert.ok(!html.includes("Soon, on Nephelos"));
  assert.ok(html.includes("how a small studio ships games.</p>"));
  assert.ok(page(buildTemp(), "/").html.includes("Soon, on Nephelos: digital sovereignty and AI agents."));
});

test("GitHub Pages files: CNAME holds the host of siteUrl, .nojekyll is empty", () => {
  const out = buildTemp();
  assert.equal(readFileSync(join(out, "CNAME"), "utf-8"), "pierabellaluca.com");
  assert.equal(readFileSync(join(out, ".nojekyll"), "utf-8"), "");
  const other = buildTemp({ siteUrl: "https://www.example.org" });
  assert.equal(readFileSync(join(other, "CNAME"), "utf-8"), "www.example.org");
});

test("a failed build leaves the previous output untouched", () => {
  const out = buildTemp();
  const before = readFileSync(htmlPath(out, "/"), "utf-8");
  assert.throws(() => build({ out, config: { ...CONFIG, email: "" } }), /email/);
  assert.equal(readFileSync(htmlPath(out, "/"), "utf-8"), before);
});

test("markdown conversion: code blocks, inline code, images and tables", () => {
  const html = '<main><p>Run <code>a_b *c*</code> now.</p><pre><code class="language-python">\nif x:\n    print("a &lt; b")\n</code></pre>'
    + '<figure><picture><source type="image/webp" srcset="/i.webp"><img src="/i.jpg" alt="An [image]" width="2" height="1"></picture></figure>'
    + '<table><thead><tr><th> </th><th class="c">SDK</th></tr></thead><tbody><tr><td>c++</td><td class="c">yes | no</td></tr></tbody></table></main>';
  assert.equal(pageMarkdown(html, { siteUrl: "https://e.org" }, "/p"),
    "Run `a_b *c*` now.\n\n```python\nif x:\n    print(\"a < b\")\n```\n\n![An \\[image\\]](https://e.org/i.jpg)\n\n"
    + "| | SDK |\n| --- | --- |\n| c++ | yes \\| no |\n");
});

test("markdown conversion: headings, lists, links made absolute, skipped chrome", () => {
  const html = '<main><p class="eb" data-nomd>01</p><h1>T &amp; U</h1><p>See <a href="/about">this</a> and <a href="#x">that</a>.</p>'
    + "<ul><li>one;</li><li>two</li></ul><svg aria-hidden=\"true\"><path d=\"M0\"/></svg></main><footer><p>not this</p></footer>";
  assert.equal(pageMarkdown(html, { siteUrl: "https://e.org" }, "/p"),
    "# T & U\n\nSee [this](https://e.org/about) and [that](https://e.org/p#x).\n\n- one;\n- two\n");
});
