@echo off
REM Serve the site locally at http://localhost:4000 using Docker (no Ruby needed).
REM Matches the GitHub Pages build environment via the github-pages gem.
docker run --rm -it -p 4000:4000 -v "%~dp0:/site" -w /site ruby:3.3 bash -c "gem install github-pages -N --silent && jekyll serve --host 0.0.0.0 --destination /tmp/_site"
