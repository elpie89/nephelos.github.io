// node --test   The local preview server (preview.mjs): like GitHub Pages, /x is served from x.html without
// a redirect, *.md as text/markdown, only on 127.0.0.1, nothing outside the build.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { buildTemp, cleanup } from "./helpers.mjs";

let server;
let base;
let mod;
let dir;
before(async () => {
  mod = await import("../preview.mjs");
  dir = buildTemp();
  server = mod.createPreviewServer(dir);
  await new Promise((ok) => server.listen(0, mod.HOST, ok));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  if (server) await new Promise((ok) => server.close(ok));
  cleanup();
});

const get = (path, init = {}) => fetch(base + path, { redirect: "manual", ...init });

test("preview listens on 127.0.0.1 only", () => {
  assert.equal(mod.HOST, "127.0.0.1");
  assert.equal(server.address().address, "127.0.0.1");
});

test("preview serves /x from x.html with no redirect (like GitHub Pages), and the home", async () => {
  for (const [path, h1] of [["/", "I&#39;m Luca Pierabella"], ["/about", "<h1>About</h1>"], ["/work/luxottica", "<h1>Tools and 3D"],
    ["/about.html", "<h1>About</h1>"], ["/index.html", "I&#39;m Luca Pierabella"]]) {
    const r = await get(path);
    assert.equal(r.status, 200, path);
    assert.equal(r.headers.get("location"), null, path);
    assert.equal(r.headers.get("content-type"), "text/html; charset=utf-8", path);
    assert.ok((await r.text()).includes(h1), path);
  }
  assert.equal(mod.resolveFile(dir, "/about"), join(dir, "about.html"));
  assert.equal(mod.resolveFile(dir, "/work/luxottica"), join(dir, "work", "luxottica.html"));
});

test("preview serves CNAME as GitHub Pages does, and hides .nojekyll with the other hidden files", async () => {
  const r = await get("/CNAME");
  assert.equal(r.status, 200);
  assert.equal(await r.text(), "pierabellaluca.com");
  for (const path of ["/.nojekyll", "/.site-build"]) {
    const h = await get(path);
    assert.equal(h.status, 404, path);
    await h.arrayBuffer();
  }
});

test("preview serves the markdown copies, llms.txt, sitemap and assets with their types", async () => {
  for (const [path, type] of [["/about.md", "text/markdown; charset=utf-8"], ["/index.md", "text/markdown; charset=utf-8"],
    ["/work/luxottica.md", "text/markdown; charset=utf-8"], ["/llms.txt", "text/plain; charset=utf-8"],
    ["/sitemap.xml", "application/xml; charset=utf-8"], ["/assets/site.css", "text/css; charset=utf-8"],
    ["/assets/fonts/inter-latin.woff2", "font/woff2"]]) {
    const r = await get(path);
    assert.equal(r.status, 200, path);
    assert.equal(r.headers.get("content-type"), type, path);
    await r.arrayBuffer();
  }
  assert.ok((await (await get("/about.md")).text()).startsWith("# About\n"));
});

test("preview answers 404 outside the build and for hidden files, 405 for writes", async () => {
  for (const path of ["/nope", "/about/", "/about/index.html", "/work/archive", "/work/archive/", "/work/", "/about.md/", "/../package.json", "/%2e%2e/package.json", "/assets/%2e%2e/%2e%2e/build.mjs",
    "/.site-build", "/%00", "/%E0%A4%A"]) {
    const r = await get(path);
    assert.equal(r.status, 404, path);
    await r.arrayBuffer();
  }
  const r = await get("/about", { method: "POST" });
  assert.equal(r.status, 405);
  await r.arrayBuffer();
});

test("preview never serves a directory index: /x and /x/ answer 404 when only x/index.html exists", async () => {
  const root = mkdtempSync(join(tmpdir(), "plsite-dirindex-"));
  const srv = mod.createPreviewServer(root);
  try {
    mkdirSync(join(root, "x"));
    writeFileSync(join(root, "x", "index.html"), "<h1>x</h1>");
    writeFileSync(join(root, "index.html"), "<h1>home</h1>");
    await new Promise((ok) => srv.listen(0, mod.HOST, ok));
    const at = `http://127.0.0.1:${srv.address().port}`;
    for (const path of ["/x", "/x/"]) {
      const r = await fetch(at + path, { redirect: "manual" });
      assert.equal(r.status, 404, path);
      assert.equal(r.headers.get("location"), null, path);
      await r.arrayBuffer();
    }
    const ok = await fetch(`${at}/x/index.html`, { redirect: "manual" });
    assert.equal(ok.status, 200, "the file itself is still served");
    await ok.arrayBuffer();
  } finally {
    if (srv.listening) await new Promise((ok) => srv.close(ok));
    rmSync(root, { recursive: true, force: true });
  }
});

test("npm run preview builds and starts the Node preview (no python)", () => {
  const pkg = JSON.parse(readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf-8"));
  assert.equal(pkg.scripts.preview, "node build.mjs && node preview.mjs");
  assert.ok(!/python3? -m http\.server/.test(readFileSync(fileURLToPath(new URL("../README.md", import.meta.url)), "utf-8")));
});
