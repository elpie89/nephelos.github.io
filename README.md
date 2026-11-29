# pierabellaluca.com

Static site of Luca Pierabella: one site, two domains (`pierabellaluca.com` is canonical, `nephelos.com` lands on
`/nephelos`). A small Node generator turns HTML templates into plain HTML pages, a markdown copy of each page,
`llms.txt`, `sitemap.xml`, `robots.txt`, and for GitHub Pages a `CNAME` (the host of `siteUrl`) and an empty
`.nojekyll`. No npm dependencies, no JavaScript in the pages, no external resources.

## Build and preview

Node 22 or newer.

```sh
node build.mjs     # writes dist/
npm run preview    # builds, then serves dist/ on http://127.0.0.1:8000 (node preview.mjs)
node --test        # the test suite (builds into temp dirs)
```

`node build.mjs --out DIR --config FILE` builds elsewhere or with another config. The build is written to a temp dir,
checked, and only then moved over `dist/`: a failed build leaves the previous one in place. The build fails on any
unresolved `{{placeholder}}`, on any em dash in the output (the U+2014 character or an entity for it: `&mdash;`,
`&#8212;`, `&#x2014;`, in text, attributes and markdown copies alike), on any editorial note that slipped into the
copy (a bracket that opens with an all-caps marker, such as `[TODO ...]` or `[NOTE: ...]`, or the warning sign),
and on a page path in `src/pages.json` that is not `/` or lowercase `/segment[/segment]` of `a-z`, `0-9` and `-`.

`preview.mjs` is a small zero-dependency server for local checks, bound to 127.0.0.1 only (`--port N` or `PORT`,
`--dir DIR`). It behaves like GitHub Pages: `/about` is served from `about.html` with no redirect, any existing
file as is (`/about.html`, `/CNAME`), `/about.md` as `text/markdown`, `llms.txt` as `text/plain`; hidden files
(`.nojekyll`, the build marker), directories and `/about/` answer 404. A generic static server (for example
Python's `http.server`) does not map `/about` to `about.html`.

## Pages

| URL | Source | Output |
|---|---|---|
| `/` | `src/pages/home.html` | `dist/index.html`, `dist/index.md` |
| `/work/luxottica` | `src/pages/luxottica.html` | `dist/work/luxottica.html`, `dist/work/luxottica.md` |
| `/work/flight-simulator` | `src/pages/flight-simulator.html` | `dist/work/flight-simulator.html`, `.md` |
| `/work/hololens` | `src/pages/hololens.html` | `dist/work/hololens.html`, `.md` |
| `/founder` | `src/pages/founder.html` | `dist/founder.html`, `dist/founder.md` |
| `/nephelos` | `src/pages/nephelos.html` | `dist/nephelos.html`, `dist/nephelos.md` |
| `/investor` | `src/pages/investor.html` | `dist/investor.html`, `dist/investor.md` |
| `/work-with-me` | `src/pages/work-with-me.html` | `dist/work-with-me.html`, `dist/work-with-me.md` |
| `/about` | `src/pages/about.html` | `dist/about.html`, `dist/about.md` |

Every page but the home is written as `<path>.html`, never as `<path>/index.html`: GitHub Pages serves `/about`
from `about.html` with a 200 and no redirect, while a directory `about/` would answer `/about` with a 301 to
`/about/`, and the canonical URLs have no trailing slash.

URL, H1, title and description of every page live in `src/pages.json`. Writing and Contact are sections of the home;
the contact block (`src/partials/footer.html`) closes every page. JSON-LD: `Person` on `/` and `/about`, `WebSite`
on `/` (built in `build.mjs`).

The markdown copies are generated from the built HTML (the `<main>` element plus the footer: contact block and the
`Luca Pierabella · Bordeaux, France` / Writing row), so the copy is written once. Elements marked `data-nomd`
(eyebrows, figure numbers, "Case 01" labels) stay out of them; the build only accepts `data-nomd` on a `span` or `p`
with one of the label classes `eb`, `cs-m`, `cl`, `fig`, `bkp`, so it can never drop a paragraph of copy. A
`data-label` element ("Why games", a card title) becomes `**Why games.**` before its sentence, and a card link
marked `data-md-card` becomes `**Engineer.** text [Selected work](url)`. Link targets are percent-encoded where
markdown needs it (`(`, `)`, `<`, `>`, spaces). `src/llms.txt` is copied as is.

Every page carries its security policy as `<meta>` tags, since GitHub Pages cannot set response headers:
`Content-Security-Policy: default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none';
form-action 'none'` (the site has no JavaScript; the JSON-LD blocks are data, never executed) and
`referrer: strict-origin-when-cross-origin`. So no inline `style` attribute, `<style>` element, script (other than
JSON-LD), event handler or remote resource may be added to the pages: the tests fail on each of them.

## Editing the copy

The copy is the approved text, verbatim. Change it in `src/pages/*.html` (and `src/pages.json` for H1, title and
description), then update the fixtures in `tests/fixtures/` when the approved texts change: the tests compare
the build with them. With the approved texts file at hand, `SITE_TEXTS=/path/to/texts.md node --test` also checks
that the fixtures match its page table (section 0) and its `llms.txt` (section 11).

Never type an em dash; use a colon, a comma or parentheses.

## Configuration (`config.json`)

| Key | Default | Meaning |
|---|---|---|
| `siteUrl` | `https://pierabellaluca.com` | canonical origin: canonical links, Open Graph, sitemap, JSON-LD |
| `email` | `hello@nephelos.com` | the contact address, shown as text and as `mailto:` |
| `bookingUrl` | `https://cal.com/luca-pierabella/quick-chat` | the "Book a call" page (a plain link, no booking script or embed). Empty: the button opens an email to `email` with subject "Book a call" |
| `linkedinUrl` | `https://www.linkedin.com/in/luca-pierabella-93308413/` | footer link and JSON-LD `sameAs`. Empty: omitted (no dead links) |
| `githubUrl` | `https://github.com/elpie89` | footer link and JSON-LD `sameAs`. Empty: omitted |
| `ogImage` | empty | Open Graph / Twitter image: `/assets/og.png` (put the file in `src/assets/`) or an https URL. Empty: no image tag, Twitter card `summary` |
| `flags.italianByOrigin` | `true` | the sentence "Italian by origin." on the home and `/about` |
| `flags.writingNephelosSoon` | `true` | the sentence "Soon, on Nephelos: digital sovereignty and AI agents." in Writing |

URLs must be https. Bookings go through a Cal.com page, linked only: the site loads no booking script. Any
booking page URL works.

## Deploy

The site is hosted on GitHub Pages, from the repository `elpie89/elpie89.github.io` (today a 2017 Jekyll blog,
a fork of `poole/hyde`, default branch `master`, Pages live with the custom domain `www.pierabellaluca.com`). The
workflow `.github/workflows/pages.yml` runs on every push to `main` (and by hand): `node --test`, `node build.mjs`,
then it uploads `dist/` and deploys it. Each of its jobs carries `if: github.server_url == 'https://github.com'`, so
it never runs on another forge that also reads `.github/workflows`.

### Publishing

The GitHub repository receives snapshots of this tree, never the history of this repository. Each publication is
one commit made from `git archive`, in a clone of the GitHub repository (here `../gh-pages-clone`, on `main`):

```sh
# from this repository; ../gh-pages-clone is a clone of github.com/elpie89/elpie89.github.io
find ../gh-pages-clone -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +   # empty it, except .git
git archive main | tar -x -C ../gh-pages-clone
git -C ../gh-pages-clone add -A
git -C ../gh-pages-clone commit -m "Site snapshot"
git -C ../gh-pages-clone push origin main
```

The first time, save the old blog before anything else (`git push origin master:archive-2017`, step 1 below).
`main` does not exist yet on GitHub: in the clone, create it as an orphan branch (`git switch --orphan main`), so
the first snapshot is a fresh root commit with no parent, then run the same steps. Every later update
is the same: empty the clone except `.git`, extract a new `git archive main`, commit, push.

### One-time setup

By the owner of the GitHub account:

1. **Save the old blog.** From a clone of the old repository: `git push origin master:archive-2017` (or create the
   branch `archive-2017` from `master` in the GitHub UI).
2. **Push the first snapshot** as `main` (see Publishing), then in Settings > General set `main` as the default
   branch.
3. **Deployment branch.** The repository used to deploy from `master`: in Settings > Environments > github-pages >
   Deployment branches and tags, allow `main` (or remove the rule), or the deploy job is rejected.
4. **Pages.** Settings > Pages > Build and deployment > Source: GitHub Actions. Custom domain: `pierabellaluca.com`
   (it replaces `www.pierabellaluca.com`; GitHub then redirects `www` to the apex), then tick Enforce HTTPS once
   the certificate is issued. With an Actions deployment the custom domain comes from this setting; the `CNAME`
   file of the build only keeps the two in agreement.
5. **Verify the domain.** In the account settings (Settings > Pages, verified domains), add and verify
   `pierabellaluca.com` with the TXT record GitHub gives: only this account can then publish it, a guard against
   domain takeover if the repository or its Pages site is ever removed.
6. **Enable Actions.** On a fork, workflows stay disabled until they are enabled once: open the Actions tab and
   enable them, then run the Pages workflow (Run workflow) or push to `main`.
7. **DNS for `pierabellaluca.com` (Cloudflare).** On the apex, the GitHub Pages records:

   | Type | Name | Content |
   |---|---|---|
   | A | `pierabellaluca.com` | `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153` |
   | AAAA | `pierabellaluca.com` | `2606:50c0:8000::153`, `2606:50c0:8001::153`, `2606:50c0:8002::153`, `2606:50c0:8003::153` |
   | CNAME | `www` | `elpie89.github.io` |

   All of them DNS only (grey cloud), at least until GitHub has issued the Pages certificate (a proxied record
   hides the domain from its check). Remove any other A/AAAA/CNAME record on the apex and on `www`.
8. **`nephelos.com` (Cloudflare).** A Redirect Rule on the zone: all incoming requests, static redirect to
   `https://pierabellaluca.com/nephelos`, status 301, so search engines see one copy of the text. The rule only
   runs on proxied traffic: the apex (and `www`, if used) needs a proxied DNS record (orange cloud; any target,
   for example `AAAA 100::`). The mail records of the domain (MX, SPF, DKIM, DMARC: the contact address) stay
   untouched.

GitHub Pages limits:

- No custom response headers: the security policy is in each page as `<meta>` (Content-Security-Policy and
  referrer, see Pages above). What only works as a header (`frame-ancestors`, `X-Content-Type-Options`,
  `Permissions-Policy`) is not available.
- `/about` is served from `about.html` with no redirect (this is why the build writes `<path>.html`); `/about.html`
  answers too, and the canonical link names `/about`.
- The content type of `.md` is whatever Pages serves: check it after the first deploy with
  `curl -sI https://pierabellaluca.com/about.md` (`text/markdown` is the goal, `text/plain` is acceptable).
  `llms.txt` is served as `text/plain`.
- Every file of the artifact is public. The workflow deletes the `.site-build` marker before the upload, and
  `upload-pages-artifact` v5 leaves dotfiles out of the artifact (so `.nojekyll` is not published either: an
  Actions deployment never runs Jekyll; the file only matters for a branch deployment).

### Alternative: own server

`dist/` is a plain static site and runs on any server that does two things:

1. Serve `/work/luxottica` from `work/luxottica.html` **without** a redirect: the canonical URLs have no trailing
   slash and no extension.
2. Serve `*.md` as `text/markdown; charset=utf-8` and `llms.txt` as `text/plain; charset=utf-8`.

Here the redirect of `nephelos.com` and the security headers can live in the server configuration.

Caddy:

```caddy
pierabellaluca.com {
	root * /srv/pierabellaluca-site/dist
	encode zstd gzip
	try_files {path} {path}.html
	@md path *.md
	header @md Content-Type "text/markdown; charset=utf-8"
	header /llms.txt Content-Type "text/plain; charset=utf-8"
	@hidden path /.*
	respond @hidden 404
	file_server
}

nephelos.com {
	redir https://pierabellaluca.com/nephelos permanent
}
```

nginx:

```nginx
server {
    listen 443 ssl;
    server_name pierabellaluca.com;
    root /srv/pierabellaluca-site/dist;
    types { text/html html; text/css css; text/markdown md; text/plain txt; application/xml xml;
            image/svg+xml svg; font/woff2 woff2; }
    charset utf-8;
    charset_types text/markdown text/plain text/css application/xml;
    location ~ /\. { return 404; }
    location / { try_files $uri $uri.html =404; }
}

server {
    listen 443 ssl;
    server_name nephelos.com;
    return 301 https://pierabellaluca.com/nephelos;
}
```

(TLS certificates and the `www.` hosts are left out of the examples.)

## Tests

`node --test` builds the site into temp dirs and checks: every page of the approved table exists with its
markdown copy; title and description equal the approved ones (title at most 60 characters, description at most
155); exactly one H1, equal to the approved one, and no skipped heading level; canonical, markdown alternate,
`describedby`, Open Graph and Twitter tags; JSON-LD valid with the required fields; the sitemap lists exactly
the approved pages; `robots.txt` has no `Disallow` and names the sitemap; `llms.txt` equals the approved text;
every internal link resolves, resolved the way GitHub Pages serves it (the file itself or `<path>.html`, never a
directory index), absolute links to the site included, and no internal link ends in `.html` or `/`; no em dash,
no private `100.x` address, no editorial note and no email but the contact one in the output; every absolute URL
of the output names a host of a short explicit allowlist (the site, the booking page, LinkedIn, GitHub, the
devlog, and the namespaces and licence links of the files), and no subdomain of `nephelos.com` appears; no
external resources; the config flags and links work (the default build links the booking page, LinkedIn and
GitHub, and `node build.mjs` prints no warning). Every page has the Content-Security-Policy and referrer metas and
nothing the policy would block; the build writes `CNAME` and `.nojekyll` and no `<path>/index.html`; the Pages
workflow equals its golden copy in `tests/workflow.test.mjs` (so any change to it is deliberate).

`SITE_FORBIDDEN=/path/to/terms.txt node --test` also fails on any term of a private list kept outside the
repository: one case-insensitive regular expression per line, `#` starts a comment. Without the variable that
test is skipped.

The copy itself is checked against `tests/fixtures/approved-copy.json`: the approved strings of each page, verbatim
from the approved texts (sections 1 to 10), in reading order. Each one must appear, in that order, in the page's
visible text and in its markdown copy; a paragraph that is neither approved copy nor a short UI label fails; so
does a label glued to the next word in plain-text extraction ("Why gamesI'm"). With `SITE_TEXTS` set, every string
of the fixture must also be found verbatim in the approved texts file. The stylesheet tests check the padding of
the four-sides cards at every breakpoint and that link underlines have at least 3:1 contrast; `preview.mjs` is
tested over HTTP.

Known: the approved description of `/work/luxottica` is 165 characters. Its length check is a `todo` test: it
runs and reports, without failing the suite, until a shorter approved text replaces it.

## Fonts

Inter and Geist Mono, both under the SIL Open Font License 1.1 (licences in `src/assets/fonts/`), self-hosted
as latin subsets (no em dash glyph in them either).
