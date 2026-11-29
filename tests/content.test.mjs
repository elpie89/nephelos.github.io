// node --test   What may never reach the output: em dash, private addresses, hosts outside the allowlist, other
// emails, editorial notes, external resources, dead internal links. Private terms come from SITE_FORBIDDEN.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  APPROVED, CONFIG, buildTemp, cleanup, textFiles, walk, page, findAll, resolveInternal, htmlPath, existsSync,
} from "./helpers.mjs";

let out;
before(() => {
  out = buildTemp();
});
after(cleanup);

const EMAIL = "hello@nephelos.com";
const PRIVATE_ADDRESS = /\b100\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/;
const SUBDOMAIN = /\b[a-z0-9-]+(\.[a-z0-9-]+)*\.nephelos\.com\b/i;
// The only hosts an absolute URL of the output may name. nephelos.com appears only as the mail domain and as a
// name in the copy, never as a link host; any subdomain of it fails.
const ALLOWED_HOSTS = [
  "pierabellaluca.com", // the site itself
  "cal.com", // bookingUrl
  "www.linkedin.com", // linkedinUrl
  "github.com", // githubUrl
  "hectiqgames.substack.com", // the devlog (Writing, JSON-LD sameAs, llms.txt)
  "schema.org", // JSON-LD @context
  "www.sitemaps.org", // sitemap.xml namespace
  "www.w3.org", // SVG namespace
  "openfontlicense.org", // font licence texts
  "scripts.sil.org", // font licence texts
];

/** Every host named by an absolute URL (http, https, or protocol-relative in an attribute or a link) in `text`. */
function urlHosts(text) {
  const hosts = new Set();
  for (const m of text.matchAll(/(?:\bhttps?:|(?<=["'=(]))\/\/([^/\s"'<>()[\]\\?#]+)/gi)) {
    hosts.add(m[1].replace(/^[^@]*@/, "").replace(/:\d+$/, "").replace(/\.$/, "").toLowerCase());
  }
  return hosts;
}

// U+2014 as a character or as any HTML reference to it (&mdash; &#8212; &#x2014;, any zero padding, any case)
const EM_DASH_ANY = /\u2014|&mdash;|&#0*8212(?![0-9])|&#x0*2014(?![0-9a-f])/i;

test("no em dash (U+2014, or an entity for it) in any text file of the output", () => {
  assert.ok(textFiles(out).length > 15);
  const hits = textFiles(out).filter((f) => EM_DASH_ANY.test(f.text)).map((f) => `${f.file}: ${f.text.match(EM_DASH_ANY)[0]}`);
  assert.deepEqual(hits, []);
});

test("no em dash in the sources either", () => {
  const files = [...walk(fileURLToPath(new URL("../src/", import.meta.url)))]
    .filter((f) => /\.(html|css|json|txt|svg)$/.test(f));
  assert.ok(files.length > 10);
  const hits = files.filter((f) => EM_DASH_ANY.test(readFileSync(f, "utf-8")));
  assert.deepEqual(hits, []);
});

test("no private 100.x address in the output", () => {
  const hits = textFiles(out).filter((f) => PRIVATE_ADDRESS.test(f.text)).map((f) => `${f.file}: ${f.text.match(PRIVATE_ADDRESS)[0]}`);
  assert.deepEqual(hits, []);
});

test("no editorial note in the output (a bracketed all-caps marker, the warning sign)", () => {
  const re = /\[[A-Z]{2,}[\s,:]|\u26a0/;
  const hits = textFiles(out).filter((f) => re.test(f.text)).map((f) => `${f.file}: ${f.text.match(re)[0]}`);
  assert.deepEqual(hits, []);
});

test("urlHosts finds the hosts of absolute URLs in attributes, markdown and plain text", () => {
  const t = `<a href="https://A.example.org/x">a</a> [b](http://b.example.org:8080/y) see https://user@c.example.org.
    <img src="//d.example.org/i.png"> // not a url`;
  assert.deepEqual([...urlHosts(t)].sort(), ["a.example.org", "b.example.org", "c.example.org", "d.example.org"]);
});

test("every absolute URL of the output names an allowed host, and no subdomain of nephelos.com appears", () => {
  const files = textFiles(out);
  for (const f of ["llms.txt", "sitemap.xml", "robots.txt", "index.html", "index.md"]) assert.ok(files.some((x) => x.file === f), f);
  const bad = [];
  for (const f of files) {
    for (const h of urlHosts(f.text)) if (!ALLOWED_HOSTS.includes(h)) bad.push(`${f.file}: ${h}`);
    if (SUBDOMAIN.test(f.text)) bad.push(`${f.file}: ${f.text.match(SUBDOMAIN)[0]}`);
  }
  assert.deepEqual(bad, []);
});

// Optional: SITE_FORBIDDEN=/path/to/terms.txt node --test   (one case-insensitive regex per line, # comments allowed)
const FORBIDDEN_FILE = process.env.SITE_FORBIDDEN;
test("no term of the SITE_FORBIDDEN list in the output", { skip: !FORBIDDEN_FILE && "SITE_FORBIDDEN not set" }, () => {
  const terms = readFileSync(FORBIDDEN_FILE, "utf-8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  assert.ok(terms.length > 0, "the SITE_FORBIDDEN file lists no term");
  const hits = [];
  for (const t of terms) {
    const re = new RegExp(t, "i");
    for (const f of textFiles(out)) if (re.test(f.text)) hits.push(`${f.file}: ${f.text.match(re)[0]}`);
  }
  assert.deepEqual(hits, []);
});

test(`the only email address in the output is ${EMAIL}`, () => {
  const others = new Set();
  for (const f of textFiles(out)) {
    for (const m of f.text.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/gi)) {
      if (m[0].toLowerCase() !== EMAIL) others.add(`${f.file}: ${m[0]}`);
    }
  }
  assert.deepEqual([...others], []);
  // and it is there as text, not only inside a link
  assert.ok(readFileSync(htmlPath(out, "/"), "utf-8").includes(`>${EMAIL}</a>`));
});

/** A site path as the site links it: `/`, or no `.html` and no trailing slash (query and fragment ignored). */
const isCanonicalPath = (ref) => {
  const path = ref.split(/[?#]/)[0];
  return path === "/" || !/(\.html|\/)$/.test(path);
};

test("every internal link, stylesheet, icon and font resolves to a built file", () => {
  const broken = [];
  for (const p of APPROVED) {
    const { tree } = page(out, p.url);
    for (const n of findAll(tree, (x) => x.attrs && (x.attrs.href !== undefined || x.attrs.src !== undefined))) {
      let ref = n.attrs.href ?? n.attrs.src;
      // an absolute link to the site itself is checked like an internal one
      if (ref === CONFIG.siteUrl || ref.startsWith(`${CONFIG.siteUrl}/`)) ref = ref.slice(CONFIG.siteUrl.length) || "/";
      if (/^(https?:|mailto:)/.test(ref)) continue;
      if (ref.startsWith("#")) {
        if (ref.length > 1 && !findAll(tree, (x) => x.attrs && x.attrs.id === ref.slice(1)).length) broken.push(`${p.url} -> ${ref}`);
        continue;
      }
      if (!isCanonicalPath(ref)) {
        broken.push(`${p.url} -> ${ref} (no .html, no trailing slash)`);
        continue;
      }
      const target = resolveInternal(out, ref);
      if (!target) {
        broken.push(`${p.url} -> ${ref}`);
        continue;
      }
      const hash = ref.split("#")[1];
      if (hash && target.endsWith(".html")) {
        const html = readFileSync(target, "utf-8");
        if (!html.includes(`id="${hash}"`)) broken.push(`${p.url} -> ${ref} (no #${hash})`);
      }
    }
  }
  const css = readFileSync(join(out, "assets", "site.css"), "utf-8");
  for (const m of css.matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
    if (!resolveInternal(out, m[1])) broken.push(`site.css -> ${m[1]}`);
  }
  assert.deepEqual(broken, []);
});

test("absolute links of the markdown copies and of llms.txt point to built pages", () => {
  const broken = [];
  const files = textFiles(out).filter((f) => f.file.endsWith(".md") || f.file === "llms.txt");
  assert.ok(files.length >= 10);
  for (const f of files) {
    for (const m of f.text.matchAll(/\]\((https:\/\/[^)\s]+)\)/g)) {
      if (!m[1].startsWith(CONFIG.siteUrl)) continue;
      const path = m[1].slice(CONFIG.siteUrl.length) || "/";
      if (!isCanonicalPath(path) || !resolveInternal(out, path)) broken.push(`${f.file} -> ${m[1]}`);
    }
  }
  assert.deepEqual(broken, []);
});

test("no external resources at runtime: stylesheets, scripts, images, fonts and icons are local", () => {
  const external = [];
  for (const p of APPROVED) {
    const { tree } = page(out, p.url);
    for (const n of findAll(tree, (x) => ["link", "script", "img", "iframe", "source", "video", "audio"].includes(x.tag))) {
      const ref = n.attrs.src ?? (n.tag === "link" && n.attrs.rel !== "canonical" ? n.attrs.href : undefined);
      if (ref && /^(https?:)?\/\//.test(ref)) external.push(`${p.url}: <${n.tag}> ${ref}`);
    }
  }
  const css = readFileSync(join(out, "assets", "site.css"), "utf-8");
  if (/url\(["']?(https?:)?\/\//.test(css) || /@import/.test(css)) external.push("site.css loads a remote resource");
  assert.deepEqual(external, []);
});

test("mailto links only ever write to the contact address", () => {
  for (const p of APPROVED) {
    const { tree } = page(out, p.url);
    for (const a of findAll(tree, (n) => n.tag === "a" && /^mailto:/.test(n.attrs.href || ""))) {
      assert.match(a.attrs.href, /^mailto:hello@nephelos\.com(\?subject=[\w%.-]+)?$/);
    }
  }
});

test("the fonts are shipped with their licence", () => {
  for (const f of ["inter-latin.woff2", "geist-mono-latin.woff2", "LICENSE-Inter.txt", "LICENSE-GeistMono.txt"]) {
    assert.ok(existsSync(join(out, "assets", "fonts", f)), f);
  }
  assert.match(readFileSync(join(out, "assets", "fonts", "LICENSE-Inter.txt"), "utf-8"), /SIL Open Font License/);
});
