# Batch PDF upload — 2026-12-04

- Browser intake accepts up to 10 separate PDF files, 25 MB total, and up to 50 finished labels per job. PDFs are checked one at a time with the existing bounded engine. No source files are sent from the browser.
- The file list preserves selection order. Each file can be previewed, individually cropped, or explicitly removed. An unreadable file or unreviewed warning blocks the batch until resolved or removed.
- The app copies only already formatted label pages into the batch PDF. It does not concatenate raw input objects, change page geometry, or resample prepared labels. The output is portrait 4 × 6 with the existing print-scaling hint. The regular single-PDF path is unchanged.
- Verification: web typecheck, 54 web tests, production build and focused Chromium/iPhone WebKit tests for a failing file, crop review and preview, a real PDF download, 320 CSS pixel layout, and the prior update prompt. Browser tests use synthetic labels and do not certify a physical printer.
- Rollback: restore `cropotter:before-batch-20261204` as `cropotter:local`, then run `docker compose -p cropotter -f deploy/compose.yaml up -d --no-build --no-deps app` under `/opt/cropotter`.
