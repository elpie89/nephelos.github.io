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

- `src/pages.json`: one entry per page, with its URL, H1, title and description, and optionally its own share image
  (`ogImage`, `ogImageAlt`)
- `src/pages/*.html`: the body of each page
- `src/layout.html`, `src/partials/`: shared markup
- `src/assets/`: stylesheet, fonts, favicon; share images go in `src/assets/og/`
- `src/llms.txt`: copied to the output as is
- `src/writing/`: the older articles (see below)
- `src/archive/`: the project pages of the old portfolio (see below)
- `config.json`:
  - `siteUrl`, `email`: site address and contact email
  - `bookingUrl`, `linkedinUrl`, `githubUrl`: booking page and profile links
  - `ogImage`, `ogImageAlt`: default Open Graph image (a site path or an https URL) and its alt text
  - `flags`: switches for optional bits of copy

A share image given as a site path must be a file under `src/assets/`, or the build fails.

## Images

The images of the pages live in `src/assets/img/<group>/` (one folder per page or topic). Each one is listed in
`src/figures.json` under an id, with its `src` (for a photo the path without the width, for a schema the `.svg` path), an `alt` text, an
optional `caption`, and either a `credit` or `"own": true`. A photo comes as `<stem>-<width>.jpg` (720 and 1440 wide,
or the source width when smaller), the same widths in `.webp` and
optionally `.avif`, plus `<stem>-full.jpg`, the full size file the figure links to. A schema is an `.svg` with its
colors written in the file; give it a `phone` version 360 wide and it switches below 760 px. In a page,
`{{figure:id fig=2 class=a,b}}` writes a captioned figure (FIG n, the caption, the credit; an own image with neither
caption nor `fig=` gets no caption), `{{picture:id}}` the bare image for cards and thumbnails, `{{image:id}}` the
image linked to its full size, for galleries with one caption.
Strip the metadata before adding a file: the tests fail on EXIF, XMP or files no page uses.

## Writing

The articles imported from the old blog live in `src/writing/`: `articles.json` lists them (slug, title, date,
language, old URL) and each one has its HTML body in `<slug>.html`. Images go in `src/assets/writing/<slug>/`.
Every article is built at `/writing/<slug>`, and its old URL gets a small redirect page to it.

The bodies are kept as published: `tests/fixtures/article-bodies.json` holds their hashes, so an edit on purpose
means updating that file too.

## Archive

The project pages of the old portfolio live in `src/archive/`: `projects.json` lists them (slug, title, month,
language, old URL, and `parent`, the id of the page they belong to: a case page, or `about` for the earlier Unity
work) and each one has its HTML body in `<slug>.html`. Images go in `src/assets/archive/<slug>/`. Every page is built
at `/work/archive/<slug>`, links back to its parent page, and its old URL gets a small redirect page to it. The old
videos are plain links to YouTube or Vimeo.

The bodies are kept as published: `tests/fixtures/archive-bodies.json` holds their hashes.

## Editing copy

The tests check the page text against `tests/fixtures/`. When you change the text of a page, update
`tests/fixtures/copy.json` too (and `tests/fixtures/pages.json` or `tests/fixtures/llms.txt` if needed).

## Publishing

Every push to `master` runs `.github/workflows/pages.yml`, which tests, builds and deploys `dist/` to GitHub Pages.
In the repository settings, Pages > Source must be set to GitHub Actions.

## Fonts

The site uses Inter and Geist Mono, both under the SIL Open Font License 1.1. The licence texts are in
`src/assets/fonts/`.
