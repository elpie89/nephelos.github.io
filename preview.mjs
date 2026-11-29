#!/usr/bin/env node
// Local preview of the build: node preview.mjs [--dir DIR] [--port N]   (Node 22+, no npm dependencies)
//
// Serves dist/ (or --dir) on http://127.0.0.1:8000 (or --port / PORT), and on 127.0.0.1 only. Like GitHub Pages:
// /x is served from x.html with no redirect, any existing file as is (x.html, x.md, CNAME); /x.md as text/markdown
// and llms.txt as text/plain; hidden files (.nojekyll, the build marker), directories and anything outside the
// directory answer 404.
import { createServer } from "node:http";
import { readFileSync, statSync } from "node:fs";
import { join, resolve, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const HOST = "127.0.0.1";
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

const isFile = (p) => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};

/** The file of `root` that answers the URL path `urlPath`, or null. */
export function resolveFile(root, urlPath) {
  let path;
  try {
    path = decodeURIComponent(urlPath.split(/[?#]/)[0]);
  } catch {
    return null;
  }
  if (!path.startsWith("/") || path.includes("\0") || path.includes("\\")) return null;
  const segments = path.split("/").slice(1);
  // no "..", no hidden file or directory (".site-build")
  if (segments.some((s) => s.startsWith("."))) return null;
  // "/" is the home; any other path is the file itself or <path>.html (never a directory index)
  const candidates = path === "/" ? ["/index.html"] : path.endsWith("/") ? [] : [path, `${path}.html`];
  for (const c of candidates) {
    const full = resolve(root, `.${c}`);
    if (full !== root && !full.startsWith(root + sep)) continue;
    if (isFile(full)) return full;
  }
  return null;
}

export function createPreviewServer(dir) {
  const root = resolve(dir);
  return createServer((req, res) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { allow: "GET, HEAD", "content-type": "text/plain; charset=utf-8" }).end("405 method not allowed\n");
      return;
    }
    const file = resolveFile(root, req.url || "/");
    if (!file) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("404 not found\n");
      return;
    }
    const body = readFileSync(file);
    res.writeHead(200, {
      "content-type": TYPES[extname(file)] || "application/octet-stream",
      "content-length": body.length,
      "cache-control": "no-store",
    });
    res.end(req.method === "HEAD" ? undefined : body);
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const dir = resolve(opt("--dir") || join(fileURLToPath(new URL(".", import.meta.url)), "dist"));
  const port = Number(opt("--port") || process.env.PORT || 8000);
  if (!isFile(join(dir, "index.html"))) {
    console.error(`preview: ${dir}/index.html not found: run node build.mjs first`);
    process.exit(1);
  }
  createPreviewServer(dir).listen(port, HOST, () => console.log(`preview: http://${HOST}:${port}/  (${dir}, Ctrl-C to stop)`));
}
