# pierabellaluca.com

Source of [pierabellaluca.com](https://pierabellaluca.com), the personal site of Luca Pierabella.

A small Node script turns the pages in `src/` into static HTML. For every page it also writes a markdown copy
(`/about` and `/about.md`), plus `llms.txt`, `sitemap.xml` and `robots.txt`. There are no npm dependencies and the
pages ship no JavaScript.

## Requirements

Node 22 or newer.

## Commands

- `npm run build` (or `node build.mjs`): builds the site into `dist/`
- `npm run preview`: builds, then serves `dist/` on http://127.0.0.1:8000
- `npm test` (or `node --test`): runs the tests

`node build.mjs --out DIR --config FILE` builds elsewhere or with another config; `node preview.mjs --port N`
picks another port. `BLOCKLIST=terms.txt node --test` also fails on any term of that file (one case-insensitive
regex per line).

## Layout

- `src/pages.json`: one entry per page, with its URL, H1, title and description
- `src/pages/*.html`: the body of each page
- `src/layout.html`, `src/partials/`: shared markup
- `src/assets/`: stylesheet, fonts, favicon
- `src/llms.txt`: copied to the output as is
- `config.json`:
  - `siteUrl`, `email`: site address and contact email
  - `bookingUrl`, `linkedinUrl`, `githubUrl`: booking page and profile links
  - `ogImage`: optional Open Graph image (a site path or an https URL)
  - `flags`: switches for optional bits of copy

## Editing copy

The tests check the page text against `tests/fixtures/`. When you change the text of a page, update
`tests/fixtures/copy.json` too (and `tests/fixtures/pages.json` or `tests/fixtures/llms.txt` if needed).

## Publishing

Every push to `master` runs `.github/workflows/pages.yml`, which tests, builds and deploys `dist/` to GitHub Pages.
In the repository settings, Pages > Source must be set to GitHub Actions.

## Fonts

The site uses Inter and Geist Mono, both under the SIL Open Font License 1.1. The licence texts are in
`src/assets/fonts/`.
