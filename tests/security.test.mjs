// node --test   Content-Security-Policy and referrer policy as <meta> (GitHub Pages cannot set headers), and nothing
// in the pages that the policy would block: no inline style, no script but JSON-LD data blocks, no event handlers.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseHtml } from "../build.mjs";
import { PAGES, ARTICLES, PROJECTS, REDIRECTS, buildTemp, cleanup, page, findAll, headTag, redirectFile } from "./helpers.mjs";

let out;
before(() => {
  out = buildTemp();
});
after(cleanup);

const CSP = [
  "default-src 'none'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
];

// every built HTML page: the site pages, the imported pages and the redirect pages of the old URLs
const ALL = [...PAGES, ...ARTICLES, ...PROJECTS].map((p) => ({ url: p.url, load: () => page(out, p.url) }))
  .concat(REDIRECTS.map((r) => ({ url: r.from, load: () => {
    const html = readFileSync(redirectFile(out, r.from), "utf-8");
    return { html, tree: parseHtml(html) };
  } })));

test("the CSP checks cover the site pages, the imported pages and the redirect pages", () => {
  assert.equal(ALL.length, PAGES.length + ARTICLES.length + PROJECTS.length + REDIRECTS.length);
});

for (const p of ALL) {
  const page = () => p.load();
  test(`${p.url}: CSP meta with exactly the site's directives, before any resource`, () => {
    const { html, tree } = page(out, p.url);
    const csp = findAll(tree, (n) => n.tag === "meta" && (n.attrs["http-equiv"] || "").toLowerCase() === "content-security-policy");
    assert.equal(csp.length, 1);
    const directives = csp[0].attrs.content.split(";").map((d) => d.trim().replace(/\s+/g, " ")).filter(Boolean);
    assert.deepEqual(directives, CSP);
    // a meta CSP only covers what comes after it: it must precede every link, style and script
    const at = html.search(/<meta http-equiv="Content-Security-Policy"/);
    assert.ok(at > 0, "CSP meta written as http-equiv=\"Content-Security-Policy\"");
    const firstResource = html.search(/<(link|script|style)\b/);
    assert.ok(at < firstResource, "CSP meta comes before the first link/script/style");
    const head = findAll(tree, (n) => n.tag === "head")[0];
    assert.ok(findAll(head, (n) => n === csp[0]).length === 1, "CSP meta is in the head");
  });

  test(`${p.url}: referrer policy strict-origin-when-cross-origin`, () => {
    const { tree } = page(out, p.url);
    assert.deepEqual(headTag(tree, "meta", "name", "referrer").map((n) => n.attrs.content), ["strict-origin-when-cross-origin"]);
  });

  test(`${p.url}: nothing the CSP would block: no inline style, no script but JSON-LD, no handler, no frame`, () => {
    const { tree } = page(out, p.url);
    const bad = [];
    for (const n of findAll(tree, () => true)) {
      if (n.tag === "#root") continue;
      if (n.tag === "style") bad.push("<style> element");
      if (n.tag === "script" && n.attrs.type !== "application/ld+json") bad.push(`<script type="${n.attrs.type || ""}">`);
      if (n.tag === "script" && n.attrs.src !== undefined) bad.push("<script src>");
      if (["iframe", "frame", "object", "embed", "form", "base"].includes(n.tag)) bad.push(`<${n.tag}>`);
      if ("style" in n.attrs) bad.push(`<${n.tag} style="${n.attrs.style}">`);
      for (const a of Object.keys(n.attrs)) if (/^on/.test(a)) bad.push(`<${n.tag} ${a}>`);
      for (const a of ["href", "src", "action"]) {
        if (/^\s*(javascript|data):/i.test(n.attrs[a] || "")) bad.push(`<${n.tag} ${a}="${n.attrs[a]}">`);
      }
      // images, fonts and stylesheets only from the site itself ('self')
      if ((n.tag === "img" || n.tag === "source") && n.attrs.src && !/^\/(?!\/)/.test(n.attrs.src)) bad.push(`<${n.tag} src="${n.attrs.src}">`);
      if (n.tag === "link" && /\b(stylesheet|preload|icon)\b/.test(n.attrs.rel || "") && !/^\/(?!\/)/.test(n.attrs.href || "")) {
        bad.push(`<link rel="${n.attrs.rel}" href="${n.attrs.href}">`);
      }
    }
    assert.deepEqual(bad, []);
  });
}
