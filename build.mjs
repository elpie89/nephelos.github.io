#!/usr/bin/env node
// Static build of pierabellaluca.com: node build.mjs [--out DIR] [--config FILE]   (Node 22+, no npm dependencies)
//
// Reads src/ (layout, partials, one HTML body per page, pages.json with URL/H1/title/description, llms.txt,
// assets) and config.json, and writes dist/ (or --out):
//   <path>.html         one page per entry of src/pages.json (home at /index.html), served as /<path> by GitHub Pages
//   <path>.md           a clean markdown copy of the same page (home: /index.md), linked with rel=alternate
//   llms.txt            src/llms.txt as is
//   sitemap.xml         the HTML pages only (no .md)
//   robots.txt          every crawler allowed, plus the Sitemap line
//   CNAME, .nojekyll    for GitHub Pages: the host of siteUrl, and an empty file that turns Jekyll off
//   assets/             CSS, fonts, favicon, share images (og/)
//
// Template syntax (src/*.html): {{name}} (a variable of the page), {{include:partial}}, {{url:pageId}},
// {{navcur:pageId}} (aria-current on the current page) and {{#if flag}}...{{/if}} (no nesting).
// Anything left unresolved fails the build. So does any U+2014 (em dash) or editorial note in the output.
import {
  readFileSync, writeFileSync, mkdirSync, mkdtempSync, readdirSync, statSync, existsSync, rmSync, renameSync, copyFileSync,
} from "node:fs";
import { basename, dirname, join, resolve, relative, extname } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = dirname(fileURLToPath(import.meta.url));
const SRC = join(ROOT, "src");
const MARKER = ".site-build";
// U+2014 as a character, or as an HTML reference to it: &mdash; &#8212; &#x2014; (any zero padding, any case,
// with or without the semicolon of a numeric reference)
export const EM_DASH_RE = /\u2014|&mdash;|&#0*8212(?![0-9])|&#x0*2014(?![0-9a-f])/i;
// An editorial note left in the copy: a bracket that opens with an all-caps word ("[TODO ...", "[FROM EDITOR: ..."),
// a link whose text opens with a marker word ("[TODO link](/x)", "<a href="/x">NOTE: ...</a>"), or the warning sign.
// A markdown link whose text starts with any other acronym ("[ADN forum](https://...)", in an article) is not a note.
export const NOTE_MARKERS = ["TODO", "TBD", "TBC", "FIXME", "NOTE", "XXX", "HACK", "VERIFY"];
const MARKER_WORD = `(?:${NOTE_MARKERS.join("|")})\\b`;
export const EDITORIAL_NOTE_RE = new RegExp(
  `\\[${MARKER_WORD}|<a\\b[^>]*>\\s*${MARKER_WORD}|\\[[A-Z]{2,}[\\s,:](?![^\\]\\n]*\\]\\()|\\u26a0`,
);
// Text files of the output: checked for the em dash and the editorial notes.
export const TEXT_EXT = new Set([".html", ".md", ".txt", ".xml", ".css", ".svg", ".js", ".json", ".webmanifest"]);
export const DEVLOG_URL = "https://hectiqgames.substack.com/";

const readJson = (p) => JSON.parse(readFileSync(p, "utf-8"));
export const escHtml = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export const PAGES = readJson(join(SRC, "pages.json"));
const PAGE_BY_ID = Object.fromEntries(PAGES.map((p) => [p.id, p]));
for (const p of PAGES) validatePagePath(p.path); // before anything is written from them

/**
 * Content imported from the old site, kept as it was published: an index (JSON) and one HTML body per entry,
 * src/<collection>/<slug>.html. Each entry is served at <base><slug>, and its old URL (oldPath, a folder URL) gets a
 * small redirect page. Newest first.
 *   writing: the blog articles, src/writing/articles.json (slug, title, date YYYY-MM-DD, lang, oldPath like
 *            /2019/05/13/Name/), at /writing/<slug>
 *   archive: the project pages of the old portfolio, src/archive/projects.json (slug, title, date YYYY-MM, oldPath like
 *            /portfolio/2019-01-01-Name/, parent: the id of the page they belong to), at /work/archive/<slug>
 */
export const COLLECTIONS = {
  writing: {
    index: "articles.json", base: "/writing/", date: /^\d{4}-\d{2}-\d{2}$/,
    oldPath: /^\/\d{4}\/\d{2}\/\d{2}\/[A-Za-z0-9_-]+\/$/,
  },
  archive: {
    // the old portfolio URLs are file names, one of them with spaces (served as is by GitHub Pages)
    index: "projects.json", base: "/work/archive/", date: /^\d{4}-\d{2}$/, parent: true,
    oldPath: /^\/portfolio\/[A-Za-z0-9][A-Za-z0-9 ._-]*\/$/,
  },
};

export function loadCollection(name, file = join(SRC, name, COLLECTIONS[name].index)) {
  const kind = COLLECTIONS[name];
  const list = readJson(file);
  const slugs = new Set();
  const olds = new Set();
  for (const a of list) {
    const where = `${kind.index} ${JSON.stringify(a.slug)}`;
    if (typeof a.slug !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(a.slug)) throw new Error(`${where}: bad slug`);
    if (typeof a.title !== "string" || !a.title.trim()) throw new Error(`${where}: no title`);
    if (!kind.date.test(a.date) || Number.isNaN(Date.parse(a.date))) throw new Error(`${where}: bad date`);
    if (!["en", "it"].includes(a.lang)) throw new Error(`${where}: lang must be en or it`);
    if (typeof a.oldPath !== "string" || !kind.oldPath.test(a.oldPath)) throw new Error(`${where}: bad oldPath`);
    if (kind.parent && !Object.hasOwn(PAGE_BY_ID, a.parent)) throw new Error(`${where}: parent must be a page id`);
    if (slugs.has(a.slug) || olds.has(a.oldPath)) throw new Error(`${where}: duplicate`);
    slugs.add(a.slug);
    olds.add(a.oldPath);
  }
  return list.map((a) => ({ ...a, path: validatePagePath(`${kind.base}${a.slug}`) }))
    .sort((x, y) => y.date.localeCompare(x.date));
}
export const loadArticles = (file) => loadCollection("writing", file);
export const ARTICLES = loadArticles();
/** Every imported collection, with its entries. */
export const PROJECTS = loadCollection("archive");
export const IMPORTED = [{ name: "writing", entries: ARTICLES }, { name: "archive", entries: PROJECTS }];
// The back link of an archived project page: the short name of its case page.
const CASE_LABELS = { "flight-simulator": "Microsoft Flight Simulator", hololens: "HoloLens for industry" };
// The old blog index (/writing/) now points to the Writing section of the home page.
export const OLD_WRITING_INDEX = { from: "/writing/", to: "/#writing", title: "Writing" };
// The old portfolio index (/portfolio/) now points to the HoloLens case page, which lists most of its projects.
export const OLD_PORTFOLIO_INDEX = { from: "/portfolio/", to: "/work/hololens", title: CASE_LABELS.hololens };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
  "November", "December"];
/** "2014-05-04" -> "4 May 2014", "2019-01" -> "January 2019" */
export const longDate = (iso) => `${iso.length > 7 ? `${+iso.slice(8, 10)} ` : ""}${MONTHS[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}`;

/**
 * Meta description of an imported page: its first paragraph of at least `minChars` characters, cut at a word boundary
 * to fit 155 characters; else `fallback` (the title by default).
 */
export function articleDescription(bodyHtml, title, { minChars = 1, fallback = title } = {}) {
  const text = findAll(parseHtml(bodyHtml), (n) => n.tag === "p").map((p) => textOf(p).replace(/\s+/g, " ").trim())
    .find((t) => t.length >= minChars) || "";
  if (!text) return fallback;
  if (text.length <= 155) return text;
  const cut = text.slice(0, 154);
  return `${cut.slice(0, cut.lastIndexOf(" ")).trimEnd()}…`;
}

// ---------------------------------------------------------------- config

function httpsUrl(key, value, { allowEmpty = true } = {}) {
  if (!value) {
    if (allowEmpty) return "";
    throw new Error(`${key} is required`);
  }
  let u;
  try {
    u = new URL(value);
  } catch {
    throw new Error(`${key} must be an https URL, got "${value}"`);
  }
  if (u.protocol !== "https:" || u.username || u.password || /[\s"'<>`\\]/.test(value)) {
    throw new Error(`${key} must be an https URL, got "${value}"`);
  }
  return u.href;
}

/** A share image: a path on the site (an image put in src/assets/) made absolute, or an absolute https URL. */
function shareImageUrl(key, value, siteUrl) {
  const og = String(value || "");
  if (og.startsWith("/") && !og.startsWith("//")) return httpsUrl(key, siteUrl + og);
  return httpsUrl(key, og);
}

/**
 * The share image of a page: its own ogImage (pages.json) or the site default, with its alt text and, for a PNG of
 * src/assets, its size. A site image that is not in src/assets fails the build.
 */
function shareImage(page, cfg) {
  const url = page.ogImage ? shareImageUrl(`pages.json ${page.id}.ogImage`, page.ogImage, cfg.siteUrl) : cfg.ogImage;
  const img = { url, alt: url ? String(page.ogImageAlt || cfg.ogImageAlt || "") : "", width: 0, height: 0 };
  if (!url || !url.startsWith(`${cfg.siteUrl}/`)) return img;
  const path = decodeURIComponent(new URL(url).pathname);
  const file = join(SRC, path.slice(1));
  if (!path.startsWith("/assets/") || path.includes("..") || !existsSync(file)) {
    throw new Error(`share image ${path} (page ${page.id}) is not a file of src/assets`);
  }
  const buf = readFileSync(file);
  if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47 && buf.toString("latin1", 12, 16) === "IHDR") {
    img.width = buf.readUInt32BE(16);
    img.height = buf.readUInt32BE(20);
  }
  return img;
}

/** Normalised configuration: config.json (or the object/file given), checked. */
export function loadConfig(config) {
  const raw = typeof config === "object" && config !== null
    ? config
    : readJson(config ? resolve(config) : join(ROOT, "config.json"));
  const cfg = { ...raw, flags: { ...(raw.flags || {}) } };
  const site = httpsUrl("siteUrl", String(cfg.siteUrl || ""), { allowEmpty: false });
  if (new URL(site).pathname !== "/" || new URL(site).search || new URL(site).hash) {
    throw new Error(`siteUrl must be an origin like https://example.org, got "${cfg.siteUrl}"`);
  }
  cfg.siteUrl = new URL(site).origin;
  cfg.email = String(cfg.email || "");
  if (!/^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(cfg.email)) {
    throw new Error(`email must be an email address, got "${cfg.email}"`);
  }
  cfg.bookingUrl = httpsUrl("bookingUrl", String(cfg.bookingUrl || ""));
  cfg.linkedinUrl = httpsUrl("linkedinUrl", String(cfg.linkedinUrl || ""));
  cfg.githubUrl = httpsUrl("githubUrl", String(cfg.githubUrl || ""));
  cfg.ogImage = shareImageUrl("ogImage", cfg.ogImage, cfg.siteUrl);
  cfg.ogImageAlt = String(cfg.ogImageAlt || "");
  for (const flag of ["italianByOrigin", "writingNephelosSoon"]) {
    cfg.flags[flag] = cfg.flags[flag] !== false;
  }
  return cfg;
}

/** "Book a call": the booking page when configured, else an email with a subject. */
export const bookingHref = (cfg) => cfg.bookingUrl || `mailto:${cfg.email}?subject=Book%20a%20call`;

// ---------------------------------------------------------------- templates

const partialCache = new Map();
function partial(name) {
  if (!/^[\w-]+$/.test(name)) throw new Error(`bad partial name ${name}`);
  if (!partialCache.has(name)) {
    const file = join(SRC, "partials", `${name}.html`);
    if (!existsSync(file)) throw new Error(`partial not found: ${name}`);
    partialCache.set(name, readFileSync(file, "utf-8").replace(/\n$/, ""));
  }
  return partialCache.get(name);
}

export function pageUrl(id) {
  const page = PAGE_BY_ID[id];
  if (!page) throw new Error(`unknown page ${id}`);
  return page.path;
}

/** Substitutes the placeholders of `tpl` (see the header). Throws on anything unknown or left over. */
export function render(tpl, ctx) {
  let out = tpl;
  for (let pass = 0; pass < 10; pass++) {
    const before = out;
    out = out.replace(/\{\{#if (\w+)\}\}([\s\S]*?)\{\{\/if\}\}/g, (_, flag, inner) => {
      if (!(flag in ctx.flags)) throw new Error(`${ctx.where}: unknown flag ${flag}`);
      return ctx.flags[flag] ? inner : "";
    });
    out = out.replace(/\{\{([^{}#/][^{}]*)\}\}/g, (_, expr) => resolveExpr(expr.trim(), ctx));
    if (out === before) break;
  }
  const left = out.match(/\{\{[^}]*\}\}/g);
  if (left) throw new Error(`${ctx.where}: unresolved ${[...new Set(left)].join(", ")}`);
  return out;
}

function resolveExpr(expr, ctx) {
  const i = expr.indexOf(":");
  const [kind, arg] = i < 0 ? [expr, null] : [expr.slice(0, i), expr.slice(i + 1)];
  switch (kind) {
    case "include":
      return partial(arg);
    case "url":
      return pageUrl(arg);
    case "navcur":
      pageUrl(arg);
      return ctx.page && ctx.page.id === arg ? ' aria-current="page"' : "";
    default:
      if (arg === null && Object.hasOwn(ctx.vars, expr)) return ctx.vars[expr];
      throw new Error(`${ctx.where}: unknown placeholder {{${expr}}}`);
  }
}

// ---------------------------------------------------------------- JSON-LD

const KNOWS_ABOUT = [
  "3ds Max", "3D pipelines", "glTF", "photogrammetry", "Gaussian splatting", "real-time graphics", "Unity",
  "Unreal Engine", "AI agents", "self-hosting", "digital sovereignty", "value investing",
];

export function personLd(cfg) {
  const site = cfg.siteUrl;
  return {
    "@type": "Person",
    "@id": `${site}/#person`,
    name: "Luca Pierabella",
    url: `${site}/`,
    email: cfg.email,
    jobTitle: "Engineer",
    address: { "@type": "PostalAddress", addressLocality: "Bordeaux", addressCountry: "FR" },
    // schema.org Role pattern: Luca works for Hectiq in the role of CEO
    worksFor: {
      "@type": "EmployeeRole",
      roleName: "CEO",
      startDate: "2023",
      worksFor: { "@type": "Organization", name: "Hectiq", foundingDate: "2023", foundingLocation: "Bordeaux" },
    },
    alumniOf: [
      { "@type": "EducationalOrganization", name: "BigRock", address: { "@type": "PostalAddress", addressLocality: "Treviso" } },
      { "@type": "CollegeOrUniversity", name: "University of L'Aquila", alternateName: "Università degli Studi dell'Aquila" },
    ],
    knowsAbout: KNOWS_ABOUT,
    sameAs: [cfg.linkedinUrl, cfg.githubUrl, DEVLOG_URL].filter(Boolean),
  };
}

export function websiteLd(cfg) {
  return {
    "@type": "WebSite",
    "@id": `${cfg.siteUrl}/#website`,
    url: `${cfg.siteUrl}/`,
    name: "Luca Pierabella",
    description: PAGE_BY_ID.home.description,
    inLanguage: "en",
    author: { "@id": `${cfg.siteUrl}/#person` },
    publisher: { "@id": `${cfg.siteUrl}/#person` },
  };
}

function jsonLdTags(page, cfg) {
  const items = (page.jsonld || []).map((kind) => {
    if (kind === "person") return personLd(cfg);
    if (kind === "website") return websiteLd(cfg);
    throw new Error(`unknown jsonld kind ${kind}`);
  });
  if (!items.length) return "";
  const data = items.length === 1 ? { "@context": "https://schema.org", ...items[0] } : { "@context": "https://schema.org", "@graph": items };
  // "<" escaped so the JSON can never close the script element
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>\n`;
}

// ---------------------------------------------------------------- HTML -> markdown

const VOID = new Set(["br", "img", "meta", "link", "hr", "input", "source", "wbr", "path", "circle", "rect"]);
const BLOCK = new Set([
  "main", "section", "article", "aside", "header", "footer", "div", "nav", "figure", "details", "p", "ul", "ol", "li",
  "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "dl", "dt", "dd", "pre", "table",
]);
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
  if (e[0] === "#") return String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  return ENTITIES[e.toLowerCase()] ?? m;
});

/** A small parser for the site's own (well-formed) markup: a tree of {tag, attrs, children} and strings. */
export function parseHtml(html) {
  const root = { tag: "#root", attrs: {}, children: [] };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)((?:\s+[^\s=/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)|(<)/g;
  let m;
  while ((m = re.exec(html))) {
    const top = stack[stack.length - 1];
    if (m[5] !== undefined || m[6] !== undefined) {
      top.children.push(m[5] ?? m[6]);
      continue;
    }
    if (!m[2]) continue; // comment
    const tag = m[2].toLowerCase();
    if (m[1]) {
      // closing tag: pop to the matching element
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tag === tag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const attrs = {};
    for (const a of m[3].matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      attrs[a[1].toLowerCase()] = decode(a[2] ?? a[3] ?? a[4] ?? "");
    }
    const el = { tag, attrs, children: [] };
    top.children.push(el);
    if (!m[4] && !VOID.has(tag)) stack.push(el);
  }
  return root;
}

export function findAll(node, pred, acc = []) {
  if (typeof node === "string") return acc;
  if (pred(node)) acc.push(node);
  for (const c of node.children) findAll(c, pred, acc);
  return acc;
}

export function textOf(node) {
  if (typeof node === "string") return decode(node);
  if (node.tag === "svg" || node.tag === "style") return "";
  return node.children.map(textOf).join("");
}

// data-nomd keeps a label out of the markdown copy. Only a span or p with one of these classes may carry it, or the
// caption the build adds under an imported image (figcaption.fz).
export const NOMD_CLASSES = ["eb", "cs-m", "cl", "fig", "bkp"];
function noMd(n) {
  if (!("data-nomd" in n.attrs)) return false;
  const cls = (n.attrs.class || "").split(/\s+/);
  if (n.tag === "figcaption" && cls.includes("fz")) return true;
  if (!["span", "p"].includes(n.tag) || !cls.some((c) => NOMD_CLASSES.includes(c))) {
    throw new Error(`data-nomd is only for labels (a span or p with class ${NOMD_CLASSES.join(", ")}), found on <${n.tag} class="${n.attrs.class || ""}">`);
  }
  return true;
}
// A <summary> is the toggle of a folded block ("Show 7 older articles"): the markdown copy keeps the content only.
// The Older/Newer/All writing links at the end of an article (nav.an) are site navigation, not part of the article.
const isArticleNav = (n) => n.tag === "nav" && (n.attrs.class || "").split(/\s+/).includes("an");
const skipMd = (n) => typeof n !== "string"
  && (n.tag === "svg" || n.tag === "script" || n.tag === "style" || n.tag === "summary" || isArticleNav(n) || noMd(n)
    || n.attrs["aria-hidden"] === "true");
const mdEscape = (s) => s.replace(/([\\*_[\]`])/g, "\\$1");

function absUrl(href, cfg) {
  if (href.startsWith("/") && !href.startsWith("//")) return cfg.siteUrl + href;
  if (href.startsWith("#")) return href.length > 1 ? cfg.siteUrl + (cfg.pagePath || "/") + href : null;
  return href;
}
const unbold = (s) => s.replace(/\*\*/g, "");
// a link target that cannot end the markdown link early: ( ) < > and whitespace percent-encoded
const mdUrl = (href) => href.replace(/[()<>\s]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);

function inlineMd(node, cfg) {
  if (typeof node === "string") return mdEscape(decode(node).replace(/\s+/g, " "));
  if (skipMd(node)) return "";
  if ("data-label" in node.attrs) {
    // a small label before its sentence ("Why games", a card title): "**Why games.** " in the copy
    const t = unbold(node.children.map((c) => inlineMd(c, cfg)).join("")).replace(/\s+/g, " ").trim().replace(/[.:]$/, "");
    return t ? `**${t}.** ` : "";
  }
  if (node.tag === "a" && "data-md-card" in node.attrs) {
    // a card that is one big link: "**Label.** text [call to action](url)"
    const href = absUrl(node.attrs.href || "", cfg);
    const go = node.children.find((c) => typeof c !== "string" && c.tag === "em");
    const body = node.children.filter((c) => c !== go).map((c) => inlineMd(c, cfg)).join("").replace(/\s+/g, " ").trim();
    const t = go ? textOf(go).replace(/\s+/g, " ").trim() : "";
    return href && t ? `${body} [${mdEscape(t)}](${mdUrl(href)})` : body;
  }
  const inner = node.children.map((c) => inlineMd(c, cfg)).join("");
  switch (node.tag) {
    case "br":
      return "\n";
    case "b":
    case "strong": {
      const t = inner.trim();
      return t ? `**${t}**${/\s$/.test(inner) ? " " : ""}` : inner;
    }
    case "em":
    case "i":
      return inner.trim() ? `*${inner.trim()}*` : inner;
    case "code": {
      // inline code, as written: no escaping inside the backticks
      const t = textOf(node).replace(/\s+/g, " ");
      const tick = t.includes("`") ? "``" : "`";
      return t ? `${tick}${t}${tick}` : "";
    }
    case "img": {
      const src = absUrl(node.attrs.src || "", cfg);
      return src ? `![${mdEscape(node.attrs.alt || "")}](${mdUrl(src)})` : "";
    }
    case "a": {
      const href = absUrl(node.attrs.href || "", cfg);
      const t = unbold(inner).replace(/\s+/g, " ").trim();
      return href && t ? `[${t}](${mdUrl(href)})` : inner;
    }
    default:
      return inner;
  }
}

function blocksMd(node, cfg, out) {
  // runs of inline content between block children become paragraphs
  let run = [];
  const flush = () => {
    const t = run.map((c) => inlineMd(c, cfg)).join("").replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").trim();
    if (t) out.push(t);
    run = [];
  };
  for (const c of node.children) {
    if (typeof c !== "string" && skipMd(c)) continue;
    if (typeof c === "string" || !BLOCK.has(c.tag)) {
      run.push(c);
      continue;
    }
    flush();
    const h = /^h([1-6])$/.exec(c.tag);
    if (h) out.push(`${"#".repeat(+h[1])} ${unbold(inlineMd(c, cfg)).replace(/\s+/g, " ").trim()}`);
    else if ((c.tag === "ul" || c.tag === "ol") && findAll(c, (n) => /^h[1-6]$/.test(n.tag)).length) {
      // a list of titled items (areas, steps, cards): each item is rendered as its heading and paragraphs
      blocksMd(c, cfg, out);
    } else if (c.tag === "ul" || c.tag === "ol") {
      const items = c.children.filter((li) => typeof li !== "string" && li.tag === "li" && !skipMd(li));
      const start = c.tag === "ol" && /^\d+$/.test(c.attrs.start || "") ? +c.attrs.start : 1;
      out.push(items.map((li, i) => {
        const parts = [];
        blocksMd(li, cfg, parts);
        return `${c.tag === "ol" ? `${start + i}.` : "-"} ${parts.join(" ").replace(/\s+/g, " ").trim()}`;
      }).join("\n"));
    } else if (c.tag === "p" || c.tag === "dt" || c.tag === "dd") {
      run.push(...c.children);
      flush();
    } else if (c.tag === "pre") {
      // a code block, fenced, its text untouched (entities decoded)
      const code = findAll(c, (n) => n.tag === "code")[0];
      const lang = /(?:^|\s)language-([\w+-]+)/.exec((code && code.attrs.class) || "");
      out.push(`\`\`\`${lang ? lang[1] : ""}\n${textOf(c).replace(/^\n+|\s+$/g, "")}\n\`\`\``);
    } else if (c.tag === "table") {
      const rows = findAll(c, (n) => n.tag === "tr").map((tr) => tr.children
        .filter((td) => typeof td !== "string" && (td.tag === "td" || td.tag === "th"))
        .map((td) => td.children.map((x) => inlineMd(x, cfg)).join("").replace(/\s+/g, " ").trim().replace(/\|/g, "\\|")));
      const line = (cells) => `|${cells.map((x) => (x ? ` ${x} ` : " ")).join("|")}|`;
      if (rows.length) out.push([line(rows[0]), line(rows[0].map(() => "---")), ...rows.slice(1).map(line)].join("\n"));
    } else if (c.tag === "blockquote") {
      const parts = [];
      blocksMd(c, cfg, parts);
      out.push(parts.map((p) => `> ${p}`).join("\n>\n"));
    } else blocksMd(c, cfg, out);
  }
  flush();
  return out;
}

/** Markdown copy of a built page: its <main> and the contact block of the footer. */
export function pageMarkdown(html, cfg, pagePath = "/") {
  cfg = { ...cfg, pagePath };
  const tree = parseHtml(html);
  const parts = [];
  for (const el of findAll(tree, (n) => n.tag === "main" || "data-md" in n.attrs)) blocksMd(el, cfg, parts);
  // extra blank lines are collapsed outside the code blocks only: a fenced block keeps its text as it is
  const md = parts.join("\n\n").split(/(^```[^\n]*\n[\s\S]*?\n```$)/m)
    .map((s, i) => (i % 2 ? s : s.replace(/\n{3,}/g, "\n\n"))).join("");
  return `${md.trim()}\n`;
}

// ---------------------------------------------------------------- output checks

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

/** Throws if a text file of `dir` holds an em dash, an editorial note or a placeholder. */
export function checkOutput(dir) {
  const problems = [];
  for (const file of walk(dir)) {
    if (!TEXT_EXT.has(extname(file))) continue;
    const text = readFileSync(file, "utf-8");
    const rel = relative(dir, file);
    const lines = text.split("\n");
    lines.forEach((line, i) => {
      if (EM_DASH_RE.test(line)) problems.push(`${rel}:${i + 1}: em dash (U+2014): ${line.match(EM_DASH_RE)[0]}`);
      if (EDITORIAL_NOTE_RE.test(line)) problems.push(`${rel}:${i + 1}: editorial note`);
      if (/\{\{[^}]*\}\}/.test(line)) problems.push(`${rel}:${i + 1}: unresolved placeholder`);
    });
  }
  if (problems.length) throw new Error(`output check failed:\n  ${problems.join("\n  ")}`);
}

// ---------------------------------------------------------------- build

function checkOut(out) {
  if (!existsSync(out)) return;
  const entries = readdirSync(out);
  if (entries.length && !entries.includes(MARKER)) {
    throw new Error(`${out} is not empty and not a previous site build: refusing to clean it`);
  }
}

function copyDir(from, to) {
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) {
    const src = join(from, name);
    const dst = join(to, name);
    if (statSync(src).isDirectory()) copyDir(src, dst);
    else copyFileSync(src, dst);
  }
}

/** A page path is "/" or lowercase segments of [a-z0-9-] ("/work/luxottica"): no "..", no empty segment. */
export function validatePagePath(path) {
  if (typeof path !== "string" || path.includes("..") || !/^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/.test(path)) {
    throw new Error(`bad page path ${JSON.stringify(path)}: expected "/" or "/segment[/segment]" of a-z, 0-9 and "-"`);
  }
  return path;
}
// GitHub Pages serves /about from about.html with no redirect, while a directory about/ would answer /about with a
// 301 to /about/: the canonical URLs have no trailing slash, so every page but the home is a <path>.html file.
export const htmlFile = (path) => (validatePagePath(path) === "/" ? "index.html" : `${path.slice(1)}.html`);
export const mdPath = (path) => (validatePagePath(path) === "/" ? "/index.md" : `${path}.md`);

function brandHtml(page) {
  return page.brand === "nephelos"
    ? '<span><b class="nw">NEPHELOS</b><small>by Luca Pierabella</small></span>'
    : "<span><b>Luca Pierabella</b></span>";
}

// The home page lists this many older articles; the others are folded (open on desktop, see site.css).
export const OLDER_WRITING_SHOWN = 4;

/** The "Older writing" list of the home page: every article, newest first, with its date. */
function olderWritingHtml() {
  const items = ARTICLES.map((a) => `<li><a href="${a.path}"><time datetime="${a.date}">${longDate(a.date)}</time> `
    + `<span lang="${a.lang}">${escHtml(a.title)}</span>${a.lang === "it" ? " <small>(in Italian)</small>" : ""}</a></li>`);
  const shown = items.slice(0, OLDER_WRITING_SHOWN);
  const rest = items.slice(OLDER_WRITING_SHOWN);
  let html = `<h3 class="ow-h" id="older-writing-h">Older writing</h3>\n<ol class="ow" aria-labelledby="older-writing-h">\n${shown.join("\n")}\n</ol>`;
  if (rest.length) {
    html += `\n<details class="ow-m dt"><summary>Show ${rest.length} older article${rest.length > 1 ? "s" : ""}</summary>\n`
      + `<ol class="ow" start="${OLDER_WRITING_SHOWN + 1}" aria-labelledby="older-writing-h">\n${rest.join("\n")}\n</ol>\n</details>`;
  }
  return html;
}

/** Older / Newer links at the end of an article (articles.json order, newest first), and the way back to the list. */
function moreWritingHtml(i) {
  const link = (a, label) => `<a class="an-${label === "Older" ? "o" : "n"}" href="${a.path}"><small>${label}</small> `
    + `<b lang="${a.lang}">${escHtml(a.title)}</b> <span>${longDate(a.date)}</span></a>`;
  const links = [];
  if (i < ARTICLES.length - 1) links.push(link(ARTICLES[i + 1], "Older"));
  if (i > 0) links.push(link(ARTICLES[i - 1], "Newer"));
  links.push(`<a class="lk an-a" href="/#writing">All writing ${partial("arrow")}</a>`);
  return `<nav class="an" aria-label="More writing">\n${links.join("\n")}\n</nav>`;
}

/**
 * An imported body with a caption under each image of a figure: its alt text and a link to the full size file (the
 * img src, the largest one). The text of the body itself is left as published.
 */
export function captionFigures(body) {
  return body.replace(/<figure>((?:(?!<\/figure>)[\s\S])*?)<\/figure>/g, (m, inner) => {
    const imgs = [...inner.matchAll(/<img\b[^>]*>/g)];
    if (imgs.length !== 1 || /<figcaption/.test(inner)) return m;
    const src = /\ssrc="([^"]+)"/.exec(imgs[0][0]);
    const alt = /\salt="([^"]*)"/.exec(imgs[0][0]);
    if (!src) return m;
    // the alt is attribute text: decoded, then escaped again for the caption text and the link label
    const text = alt && alt[1] ? escHtml(decode(alt[1])) : "";
    const label = text ? ` aria-label="Full size: ${text}"` : "";
    const cap = text ? `<span aria-hidden="true">${text}</span> ` : "";
    return `<figure>${inner}<figcaption class="fz" data-nomd>${cap}<a href="${src[1]}"${label}>Full size</a></figcaption></figure>`;
  });
}

/**
 * The page left at an old URL: an immediate refresh to the new page, its canonical URL, a visible link, and noindex.
 * GitHub Pages cannot answer with a 301, so this is the closest thing.
 */
function redirectHtml(r, cfg, csp) {
  const to = escHtml(r.to);
  const canonical = escHtml(cfg.siteUrl + r.to);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="referrer" content="strict-origin-when-cross-origin">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0; url=${to}">
<title>${escHtml(r.title)} | Luca Pierabella</title>
<link rel="canonical" href="${canonical}">
</head>
<body>
<p>This page has moved to <a href="${to}">${canonical}</a>.</p>
</body>
</html>
`;
}

function writeSite(out, cfg) {
  const layout = readFileSync(join(SRC, "layout.html"), "utf-8");
  const written = [];
  const flags = {
    ...cfg.flags,
    linkedin: Boolean(cfg.linkedinUrl),
    github: Boolean(cfg.githubUrl),
  };
  const olderWriting = olderWritingHtml();
  /** Renders one page (a page of pages.json or an article) into the layout; writes it and its markdown copy. */
  const writePage = (page, where, content, extra = { vars: {}, flags: {}, ogType: "website" }) => {
    const canonical = cfg.siteUrl + page.path;
    const og = shareImage(page, cfg);
    const vars = {
      ogLocale: "en_US",
      ...extra.vars,
      ogType: extra.ogType,
      olderWriting,
      h1: escHtml(page.h1),
      title: escHtml(page.title),
      description: escHtml(page.description),
      canonical: escHtml(canonical),
      mdHref: mdPath(page.path),
      email: escHtml(cfg.email),
      bookingHref: escHtml(bookingHref(cfg)),
      linkedinUrl: escHtml(cfg.linkedinUrl),
      githubUrl: escHtml(cfg.githubUrl),
      devlogUrl: DEVLOG_URL,
      ogImage: escHtml(og.url),
      ogImageAlt: escHtml(og.alt),
      ogImageWidth: String(og.width),
      ogImageHeight: String(og.height),
      twitterCard: og.url ? "summary_large_image" : "summary",
      brand: brandHtml(page),
      jsonld: jsonLdTags(page, cfg),
    };
    const pageFlags = {
      ...flags, ...extra.flags, ogImage: Boolean(og.url), ogImageSize: Boolean(og.width), ogImageAlt: Boolean(og.alt),
    };
    const ctx = { page, where, flags: pageFlags, vars };
    vars.body = render(content, ctx);
    let html = render(layout, ctx);
    // An article body is inserted as is, after the templates ran: its text is never read as a placeholder.
    if (extra.articleBody !== undefined) html = html.replace("<!--article-body-->", () => extra.articleBody);
    const dest = join(out, htmlFile(page.path));
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, html);
    const md = join(out, mdPath(page.path).slice(1));
    mkdirSync(dirname(md), { recursive: true });
    writeFileSync(md, pageMarkdown(html, cfg, page.path));
    written.push(relative(out, dest), relative(out, md));
  };
  for (const page of PAGES) {
    const content = readFileSync(join(SRC, "pages", page.file), "utf-8").replace(/\n$/, "");
    writePage(page, `pages/${page.file}`, content);
  }
  // The imported pages (older writing, archived projects): one page each, and a redirect page at each old URL. Their
  // bodies are checked by checkOutput like every other page (no em dash, no editorial note): the imported text has none.
  const articleTpl = readFileSync(join(SRC, "article.html"), "utf-8").replace(/\n$/, "");
  for (const { name, entries } of IMPORTED) {
    for (const [i, a] of entries.entries()) {
      const body = readFileSync(join(SRC, name, `${a.slug}.html`), "utf-8").replace(/\n$/, "");
      const title = `${a.title} | Luca Pierabella`;
      const archived = name === "archive";
      const description = archived
        ? articleDescription(body, a.title, { minChars: 60, fallback: `${a.title}: project notes from ${longDate(a.date)}, at Asobo Studio.` })
        : articleDescription(body, a.title);
      const page = { id: `${name}-${a.slug}`, path: a.path, h1: a.title, title, description };
      const back = archived ? { backHref: pageUrl(a.parent), backText: CASE_LABELS[a.parent] || PAGE_BY_ID[a.parent].h1 }
        : { backHref: "/#writing", backText: "Writing" };
      writePage(page, `${name}/${a.slug}.html`, articleTpl, {
        ogType: "article",
        vars: {
          ...back, lang: a.lang, date: a.date, dateText: longDate(a.date), ogLocale: a.lang === "it" ? "it_IT" : "en_US",
          moreWriting: archived ? "" : moreWritingHtml(i),
        },
        flags: { italian: a.lang === "it", archived },
        articleBody: captionFigures(body),
      });
    }
  }
  const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(layout)[1];
  const moved = IMPORTED.flatMap(({ entries }) => entries.map((a) => ({ from: a.oldPath, to: a.path, title: a.title })));
  for (const r of [...moved, OLD_WRITING_INDEX, OLD_PORTFOLIO_INDEX]) {
    const dest = join(out, r.from.slice(1), "index.html");
    if (existsSync(dest)) throw new Error(`redirect ${r.from}: ${relative(out, dest)} already exists`);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, redirectHtml(r, cfg, csp));
    written.push(relative(out, dest));
  }
  copyDir(join(SRC, "assets"), join(out, "assets"));
  writeFileSync(join(out, "llms.txt"), readFileSync(join(SRC, "llms.txt"), "utf-8"));
  const urls = [...PAGES, ...IMPORTED.flatMap((c) => c.entries)].map((p) => `  <url><loc>${escHtml(cfg.siteUrl + p.path)}</loc></url>`);
  writeFileSync(join(out, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`);
  // Every crawler is welcome, AI crawlers included (training, search and answer bots): no Disallow at all.
  writeFileSync(join(out, "robots.txt"), `User-agent: *\nAllow: /\n\nSitemap: ${cfg.siteUrl}/sitemap.xml\n`);
  // GitHub Pages: the custom domain (the host of siteUrl) and no Jekyll processing of the output
  writeFileSync(join(out, "CNAME"), new URL(cfg.siteUrl).hostname);
  writeFileSync(join(out, ".nojekyll"), "");
  written.push("llms.txt", "sitemap.xml", "robots.txt", "CNAME", ".nojekyll");
  return written;
}

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--out" || a === "--config") {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      opts[a.slice(2)] = argv[++i];
    } else if (a === "-h" || a === "--help") opts.help = true;
    else throw new Error(`unknown option ${a}`);
  }
  return opts;
}

/**
 * Builds the site. `opts.out`: output dir (default dist/); `opts.config`: a config file path or object.
 * The site is written to a sibling temp dir, checked, and only then renamed over `out`: a failed build leaves
 * the previous one untouched.
 */
export function build(opts = {}) {
  const cfg = loadConfig(opts.config);
  const out = opts.out ? resolve(opts.out) : join(ROOT, "dist");
  checkOut(out);
  mkdirSync(dirname(out), { recursive: true });
  const tmp = mkdtempSync(join(dirname(out), `.${basename(out)}.tmp-`));
  try {
    writeFileSync(join(tmp, MARKER), "generated by build.mjs\n");
    const written = writeSite(tmp, cfg);
    checkOutput(tmp);
    checkOut(out);
    rmSync(out, { recursive: true, force: true });
    renameSync(tmp, out);
    return { out, written, cfg };
  } catch (err) {
    rmSync(tmp, { recursive: true, force: true });
    throw err;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      const lines = readFileSync(fileURLToPath(import.meta.url), "utf-8").split("\n");
      console.log(lines.slice(1, lines.findIndex((l) => l.startsWith("import "))).join("\n"));
    } else {
      const res = build(opts);
      console.log(`site: ${PAGES.length} pages and ${ARTICLES.length} articles and ${PROJECTS.length} project pages (+ markdown copies) -> ${res.out}`);
      if (!res.cfg.bookingUrl) console.warn("site: bookingUrl is empty: \"Book a call\" opens an email instead");
      if (!res.cfg.linkedinUrl || !res.cfg.githubUrl) console.warn("site: linkedinUrl/githubUrl empty: those links and sameAs entries are omitted");
    }
  } catch (err) {
    console.error(`site build failed: ${err.message}`);
    process.exit(1);
  }
}
