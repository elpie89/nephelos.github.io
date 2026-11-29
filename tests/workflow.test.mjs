// node --test   The GitHub Pages workflow (.github/workflows/pages.yml) against its golden copy, and the Deploy
// section of the README. Any change to the workflow must be made here too, on purpose.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const FILE = fileURLToPath(new URL("../.github/workflows/pages.yml", import.meta.url));

// The whole workflow, byte for byte (line endings aside). Reasons for each line:
// - triggers: push to main and by hand, never pull_request;
// - top-level permissions: contents read only; the deploy job alone gets pages/id-token write; the build job
//   reads the Pages settings (configure-pages);
// - every job carries the github.com guard: other forges that also read .github/workflows never run it;
// - the build marker is removed before the upload, and upload-pages-artifact v5 leaves dotfiles out anyway.
const GOLDEN = [
  "# Tests, builds and publishes the site on GitHub Pages (Settings > Pages > Source: GitHub Actions).",
  "# Every job is guarded by the server URL: other forges that also read .github/workflows never run it.",
  "name: Pages",
  "",
  "on:",
  "  push:",
  "    branches: [main]",
  "  workflow_dispatch:",
  "",
  "permissions:",
  "  contents: read",
  "",
  "concurrency:",
  "  group: pages",
  "  cancel-in-progress: false",
  "",
  "jobs:",
  "  build:",
  "    if: github.server_url == 'https://github.com'",
  "    runs-on: ubuntu-latest",
  "    permissions:",
  "      contents: read",
  "      pages: read",
  "    steps:",
  "      - uses: actions/checkout@v7",
  "      - uses: actions/setup-node@v7",
  "        with:",
  "          node-version: 22",
  "      - name: Test",
  "        run: node --test",
  "      - name: Build",
  "        run: node build.mjs",
  "      - name: Keep the build marker out of the artifact",
  "        run: rm -f dist/.site-build",
  "      - uses: actions/configure-pages@v6",
  "      # v5 leaves dotfiles out of the artifact (.nojekyll too: an Actions deployment never runs Jekyll)",
  "      - uses: actions/upload-pages-artifact@v5",
  "        with:",
  "          path: dist",
  "",
  "  deploy:",
  "    if: github.server_url == 'https://github.com'",
  "    needs: build",
  "    runs-on: ubuntu-latest",
  "    permissions:",
  "      pages: write",
  "      id-token: write",
  "    environment:",
  "      name: github-pages",
  "      url: ${{ steps.deployment.outputs.page_url }}",
  "    steps:",
  "      - id: deployment",
  "        uses: actions/deploy-pages@v5",
  "",
].join("\n");

test("pages.yml equals its golden copy (line endings aside)", () => {
  assert.ok(existsSync(FILE));
  assert.equal(readFileSync(FILE, "utf-8").replace(/\r\n?/g, "\n"), GOLDEN);
});

test("the golden workflow: no tab, no em dash, the guard on every job, write permissions only on deploy", () => {
  assert.ok(!/\t/.test(GOLDEN), "tabs are invalid in YAML");
  assert.ok(!/\u2014/.test(GOLDEN));
  const jobs = GOLDEN.split("\njobs:\n")[1].split(/\n(?= {2}\w)/);
  assert.equal(jobs.length, 2);
  for (const j of jobs) assert.ok(j.includes("\n    if: github.server_url == 'https://github.com'\n"), j.split("\n")[0]);
  const top = GOLDEN.split("\njobs:\n")[0];
  assert.ok(!/write/.test(top), "no write permission at the top level");
  assert.ok(!/write/.test(jobs[0]), "no write permission in build");
});

const readme = readFileSync(fileURLToPath(new URL("../README.md", import.meta.url)), "utf-8");
const deploy = readme.split("\n## Deploy\n")[1].split("\n## ")[0];
const lines = deploy.split("\n").map((l) => l.trim());

test("README Deploy: the GitHub Pages DNS records, as exact table rows", () => {
  for (const row of [
    "| Type | Name | Content |",
    "| A | `pierabellaluca.com` | `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153` |",
    "| AAAA | `pierabellaluca.com` | `2606:50c0:8000::153`, `2606:50c0:8001::153`, `2606:50c0:8002::153`, `2606:50c0:8003::153` |",
    "| CNAME | `www` | `elpie89.github.io` |",
  ]) assert.ok(lines.includes(row), `Deploy section misses the row: ${row}`);
});

test("README Deploy: publishing sends snapshots of the tree, never this repository's history", () => {
  const pub = deploy.split("\n### Publishing\n")[1]?.split("\n### ")[0];
  assert.ok(pub, "no ### Publishing subsection");
  for (const s of ["git archive main | tar -x -C", "root commit", "except `.git`", "git push origin master:archive-2017"]) {
    assert.ok(pub.includes(s), `Publishing misses: ${s}`);
  }
  assert.ok(!/git push github main|git remote add github/.test(deploy), "the Deploy section still pushes this history");
});

test("README Deploy: one-time setup, environment branch rule, verified domain, own-server examples", () => {
  for (const s of ["elpie89/elpie89.github.io", "default branch", "Source: GitHub Actions", "Enforce HTTPS", "Actions tab",
    "Settings > Environments > github-pages", "Deployment branches", "`main`", "verified domains", "domain takeover",
    "DNS only", "Redirect Rule", "https://pierabellaluca.com/nephelos", "curl -sI https://pierabellaluca.com/about.md",
    "### Alternative: own server", "try_files {path} {path}.html", "try_files $uri $uri.html =404"]) {
    assert.ok(deploy.includes(s), `Deploy section misses: ${s}`);
  }
  assert.ok(!/index\.html/.test(deploy.split("### Alternative: own server")[1]), "own-server examples still use <path>/index.html");
});
