// node --test   The GitHub Pages workflow (.github/workflows/pages.yml) against its golden copy.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const FILE = fileURLToPath(new URL("../.github/workflows/pages.yml", import.meta.url));

// The whole workflow, byte for byte (line endings aside).
const GOLDEN = [
  "# Tests, builds and publishes the site on GitHub Pages (Settings > Pages > Source: GitHub Actions).",
  "name: Pages",
  "",
  "on:",
  "  push:",
  "    branches: [master]",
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

test("the golden workflow: no tab, no em dash, write permissions only on deploy", () => {
  assert.ok(!/\t/.test(GOLDEN), "tabs are invalid in YAML");
  assert.ok(!/\u2014/.test(GOLDEN));
  const jobs = GOLDEN.split("\njobs:\n")[1].split(/\n(?= {2}\w)/);
  assert.equal(jobs.length, 2);
  const top = GOLDEN.split("\njobs:\n")[0];
  assert.ok(!/write/.test(top), "no write permission at the top level");
  assert.ok(!/write/.test(jobs[0]), "no write permission in build");
});
