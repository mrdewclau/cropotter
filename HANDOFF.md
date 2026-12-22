# Pick up CropOtter here

## Latest release: public X GIF downloads (2026-12-21 ET)

The [Video Downloader](https://cropotter.com/video/) now offers a looping **Download GIF** for supported X animations, alongside the existing MP4 download. [Release verification and rollback](docs/deployment-2026-12-21-x-gif.md).


Paste a copied image into Fit to Size, or send a prepared Video Downloader clip straight to Audio. See [behavior and browser coverage](docs/fit-paste-and-audio-handoff.md).

## Photos to PDF

More → Photos to PDF arranges local photos into one upright, ordered PDF.
See [supported formats and verification](docs/photos-to-pdf.md).

## Video to Audio

More → Video to Audio extracts the primary soundtrack without uploads or
re-encoding. See [supported formats and browser checks](docs/video-to-audio.md).

## Agent setup copy feedback

The one-click agent setup page adds a 240 ms press and orange pulse when its
copy button is activated. Clipboard success alone changes the button to
“Copied.” Reduced Motion skips the animation; blocked clipboard access still
selects the same prompt on the page. No scroll or automatic app navigation.
The agent setup browser tests cover five browsers/device profiles and check
pending/success layout at compact portrait, short landscape, and desktop sizes.

## Public X videos

Video Downloader accepts direct X and Twitter post links. See [scope and verification](docs/x-video.md).

## Original iPhone photos

Fit to Size accepts still HEIC on browsers with a native decoder. See [compatibility and verification](docs/fit-heic.md).

## Batch PDF upload — 2026-12-04

Select or drop multiple PDFs to prepare one ordered 4 × 6 print file. A bad file can be removed without losing the others, and flagged labels retain crop review and explicit acknowledgement. See [batch verification and rollout](docs/deployment-2026-12-04-batch.md).

## Safe browser updates — 2026-12-04

A returning idle tab offers **Update ready** when it sees a different deployed build. It never reloads automatically or while a link, conversion, crop review, or result is active. See [verification and rollout](docs/deployment-2026-12-04-safe-update.md).

## Suggested crops — 2026-12-04

For linked eVS sections, the suggested frame is measured around the visible label and barcode bounds rather than inheriting the width of a wider instruction banner. The frame retains a small safety border and stays editable; manual crops and exact 4 × 6 fitting are unchanged.

The live crop editor pre-fills one editable suggestion for confidently linked eVS tracking strips and leaves ambiguous pages in manual review. The original boxes are one tap away. See [deployment, regression tests and rollback](docs/deployment-2026-12-04-suggested-crop.md).

## Crop selection release — 2026-12-04

Crop review now supports **Select or merge crops**, with an explicit opt-in to discard unselected regions on the current page. **Keep only selected** preserves the chosen crops as separate outputs. The narrow xref predictor compatibility fix is included. See [deployment and verification](docs/deployment-2026-12-04.md) for the live source, tests and rollback.

Last updated: **2026-10-23 (America/New_York)**. The public repository is deployed on DigitalOcean and GoDaddy DNS points cropotter.com to it. See `docs/deployment-2026-10-23.md` for the latest production record.

## Continue locally

The repository is checked out at `/Volumes/extra_space/cropotter`. Read `AGENTS.md` and `deploy/README.md` before changes. Production is on DigitalOcean Droplet `597065633` (`fww-desk`, `138.197.81.94`), in `/opt/cropotter`, with Docker Compose project `cropotter` and Caddy HTTPS. Preserve all other host applications and DNS records.

Use Node 24+. Run `npm ci --no-audit`, `npm run dev:web` (port 4174), or `npm run build:web` and `npm run start:web` (port 8080). The npm audit endpoint timed out during the initial deployment. Fresh full and production audits passed with zero known advisories during the 2026-10-22 security review; keep auditing separate from image installation.

## Required design model

The user's global preference is a viewport-fitting app shell for EVERYTHING, without document scrolling. Never return CropOtter to a marketing/landing-page stack. The approved shell has fixed framing, upload on the left and a contained Three.js/typography guide on the right. On phones the compact guide and upload area share the available workspace. Results keep the preview and download controls visible; help/privacy open on demand. Only bounded supporting panes may scroll. Check short portrait, landscape, enlarged text, primary control reachability and crop aspect ratio; overflow:hidden alone is not acceptance.

## What is finished

- Working shared PDF engine and customer website: upload/drop/direct HTTPS link, automatic fitting, crop editor and PDF/PNG/ZIP downloads.
- Exact portrait 4 × 6 inch output, proportions preserved, minimum ⅛ inch white margin on every side. No branding added to output.
- 203/300 DPI images, all-label ZIP, multi-page decisions, rotation, explicit skipping, manual-review acknowledgement, cancel/retry and stale-job protection.
- Approved CropOtter identity **04 — The Mailroom Stamp**, complete brand board, editable Tesseract source, clean vector companions, fonts and design tokens under `brand/`.
- Fluid 320–2560 CSS-pixel layouts, large text, keyboard controls, phone controls, Three.js process demonstration and static reduced-motion/no-WebGL fallback.
- Standalone Node service and multi-stage Docker build; local engine assets and fonts; readiness route; Docker Compose and Caddy examples.
- URL proxy rejects private addresses and private redirects, validates all DNS answers, pins the selected address, limits bytes/time/concurrency and bounds slow response delivery. Files/links are never persisted.

## Original verification checkpoint (before app-shell replacement)

Engine: 52/52 tests and typecheck passed. Website: 39/39 unit/service tests and typecheck passed. Browser matrix: 43 passed, 2 skipped across desktop Chromium/Firefox/WebKit, iPhone SE WebKit and Pixel 7 Chromium. The layout sweep is intentionally skipped in the two phone contexts; desktop browsers run widths 320–2560, short landscape and enlarged text. All five browsers converted the original private supplied PDF successfully. Production dependency audit: zero known vulnerabilities.

The final independent review found one material issue: releasing a PDF fetch slot before a slow response finished. It was reproduced with paused clients, corrected to hold the slot until finish/close, and covered by a regression. The full browser acceptance preceded that backend-only correction; the service regression/typecheck were rerun. Docker acceptance includes health/security headers, actual sample conversion/PDF download and iPhone Safari crop screenshots. See [verification](docs/website-verification.md) for the final image evidence.

Browser phone contexts are emulation, not physical-device testing. Real-device Safari file sharing, touch dragging/resizing and actual printer scanning still need acceptance. No real labels or signed customer links are in this repository. To rerun the private acceptance locally, set `CROPOTTER_PRIVATE_PDF` to a locally held PDF; otherwise those cases skip.

## Production deployment

CropOtter is deployed at **https://cropotter.com**. Caddy provisions valid HTTPS for root and www; www redirects to root while retaining the path/query. The container is non-root, read-only and bound only to `127.0.0.1:8080`; Caddy exposes ports 80/443. No database, storage volume or new paid cloud resource was created. Other applications remain active.

GoDaddy's root A record changed from Parked to `138.197.81.94` with its 600-second TTL retained. The existing www CNAME, nameservers, Domain Connect and DMARC TXT record remain intact. The complete before/after record and rollback steps are in [the deployment record](docs/deployment-2026-10-21.md).

The app-shell replacement removes the long promotional sections, adds on-demand help/privacy, scales source/result previews within bounded panes and preserves conversion/crop/download behavior. Browser checks include actual PDF/PNG/ZIP files and a ten-viewport no-page-scroll regression. Physical phone/printer acceptance remains outstanding.

## Repository publication

The code, full identity source, screenshots, license, CI workflow and these notes are published on `main` at https://github.com/mrdewclau/cropotter. The connected GitHub app allowed pushes but rejected creating the repository and changing its About settings. The user created the empty public repository; the full project was then pushed successfully. README branding is complete. If desired, fill the About panel locally with: **Your labels. Ready to go. Open-source shipping-label formatting, crop review and 4 × 6 PDF/PNG downloads.** Suggested topics: `shipping-labels`, `pdf`, `typescript`, `react`, `threejs`, `label-printer`. Production website: https://cropotter.com. About-panel metadata may still be updated separately.

## Product decisions already made

Website first: file/link in, downloadable PDF/PNG out. Chrome extension next, then iOS, then Windows/macOS, then streamlined direct printing. iPhone has priority, with Android also supported. Printer research focuses on the **MUNBYN ITPP130B**; don't promise arbitrary iOS Bluetooth access or direct printing without SDK/protocol and hardware validation. Review [printer research](docs/munbyn-itpp130b-research.md) and [architecture](docs/proposed-pipeline.md).

Cloud account queues, Chrome capture and native apps are future milestones. A shared queue can live in the user's account; a phone needs to be awake/available when it actually acts as a local Bluetooth bridge. The current release deliberately has no account or queue. See [roadmap](docs/roadmap.md).

## Useful map

- `apps/web/src/App.tsx`: client job lifecycle, cancellation and source/result state.
- `apps/web/src/CropEditor.tsx`, `PagePreview.tsx`, `lib/crop.ts`: source preview and crop geometry.
- `apps/web/src/ResultPanel.tsx`, `lib/conversion.ts`: review gating and persistent blob downloads.
- `apps/web/server/`: bounded PDF-link fetch and static service.
- `packages/engine/`: shared engine and original synthetic test fixtures.
- `docs/superpowers/specs/2026-10-21-cropotter-website.md`: website specification.
- `docs/superpowers/plans/2026-10-21-cropotter-website.md`: original implementation checklist.
- `brand/`: approved visual identity; `docs/images/`: synthetic website screenshots.

Keep this file current when deployment or acceptance status changes.

## Latest visual revision — 2026-10-22

Replaced the tiny floating stamp with a readable synthetic full-page PDF → orange crop → finished 4 × 6 label sequence. Equal-height upload and explanation cards align on desktop; the navy demonstration board has synchronized captions, steps and Pause/Play. Reduced-motion and unavailable/lost WebGL use a fitted static label. Compact phone layouts preserve the upload workspace; selecting the link form prioritizes that form on narrow/short screens. The user has not yet reviewed this revision. Website unit/service tests: 39/39; typecheck and production build passed. Final production-build browser suite: 21 passed, 3 expected skips. See verification notes for live checks.

## Editable download names — 2026-10-22

The result panel includes a File name field initialized from the source basename plus `-4x6`. The chosen base name is used by PDF, PNG, ZIP and Share PDF; automatic extensions prevent duplicate `.pdf`/`.png`/`.zip` endings. Multiple PNG labels use distinct numbered names; ZIP contents use the chosen base plus page/DPI suffixes. Names commit on blur or Enter, remove unsupported path characters and fall back to `label` if empty. Edits survive DPI changes and crop review; a new source initializes a new name. ZIP links point to renamed contents, including for Save Link As. No PDF content or output geometry changes.

Download-panel focus rings are inset so bounded-pane overflow does not clip their edges. Preserve this when changing control styles.

PNG resolution uses a consistent 18px chevron, inset 14px from the right edge, with 44px reserved text padding. Preserve that space on phones; native select arrows previously crowded the focus border.

## Social link preview and upload badge — 2026-10-22

The homepage includes static Open Graph/Twitter metadata for a generated branded PNG and a silent crop-process MP4. Both are public under `/share/`; editable motion source is in `brand/share-motion`. See `docs/share-preview.md` for prompt, dimensions, Apple guidance and actual-device limits. MP4 serving includes correct MIME and byte-range/HEAD support for Safari; resources are under Apple's recommended budget. Product files remain unbranded. Upload badge uses CSS grid to center its glyph (prior flex override left it 9px off-center). Preserve compact mobile behavior that intentionally hides the badge.

Focus outlines for boxed controls (buttons, inputs, selects and summaries) are inset globally. The earlier download-only rule missed the PDF-link form, whose hidden-overflow source pane clipped both sides by 7px. Keep text-link treatments separate and preserve visible keyboard focus throughout the shell.

## Security review — 2026-10-22

Read `docs/security-review-2026-10-22.md` before promotion. The review corrected recoverable cropped PDF content, pre-budget structural decompression, cancellation rejection handling, client fairness/resource limits, a development dependency advisory, host CA trust and proxy runtime age. Exports now contain visible label pixels at 300 DPI in a fresh PDF; vector/searchable text and source-object passthrough are intentionally removed for privacy. The pdf-lib 1.17.1 bounded parser adapter must be reviewed on library upgrades. App Node 24.22.1 and CI Actions are pinned. Caddy 2.11.7 is rebuilt with Go 1.26.10 / x-net 0.60.0, with build inputs under `deploy/caddy-build` and systemd override under `deploy/`. Preserve loopback proxy trust, per-client/global limits and memory/process boundaries. Host CA package updated for eMudhra. App-specific fixes were deployed without changing DNS or unrelated services. The user then explicitly approved host maintenance: all 53 eligible upgrades installed, host Node 22.23.4 / cloudflared 2026.10.3, reboot onto kernel 6.8.0-147-generic, no failed units or reboot marker. All 11 checked services are active; tunnel ready with 4 connections. Apt retains 5 Ubuntu-phased updates. Post-reboot live crop/rename/PDF/PNG/ZIP checks passed 6/6. See the report for evidence and remaining scope limits.

Final Linux CI on `228cede` passed all required checks, including 76 browser checks / 9 expected skips. See the linked run in the security report. Browser tests independently probe WebGL capability and accept only Linux WebKit's observed suggested-filename space normalization; exact app-provided names and ZIP entries remain asserted.

## Agent access without new recurring infrastructure — 2026-10-22

User approved WebMCP, local MCP and an executable skill. Implementation `86341ee779cbfcba100b9923427369ad03981fab` is published on `main` and deployed; downloads and setup guide are live at https://cropotter.com/agents/. Read `docs/agent-tools.md` for supported flows and `docs/agent-verification-2026-10-22.md` for actual evidence/release status. `npm run build:web` now builds `packages/local` and static agent distribution before the website. Agent downloads are generated under `/agents/` on the existing host; no remote conversion endpoint, paid worker, object store or new model API is part of this design.

Six feature-detected top-level WebMCP tools use the visible App state and existing browser engine. Local package bins `cropotter` and `cropotter-mcp` run Node 24+; MCP uses the official SDK over stdio, accepts local PDF paths and reads only its own generated artifact resources. The skill ZIP includes the exact packed engine and checksum-bound local installer/runner. Uncertain/manual output is withheld pending deliberate human review; WebMCP cannot acknowledge review. Crop/PDF geometry, unbranded output and app-shell design remain unchanged. Current runtime/client/physical-printer limits must remain explicit.

[Linux CI 39804881600](https://github.com/mrdewclau/cropotter/actions/runs/39804881600) passed all required gates, including 98 browser checks / 12 expected skips. Live browser checks passed 9 / 1 expected skip; fresh installations of the publicly hosted package and skill converted real synthetic PDF/PNG/ZIP outputs. The actual in-app browser discovered all six native tools and converted/configured/downloaded a sample without flags or a shim. No new monthly services were added; existing hosting/bandwidth and the caller's agent/runtime costs remain. Production image and rollback are in the deployment record.

## Claude distribution work — 2026-10-22

User authorized actual Claude web skill testing and a one-click desktop extension ready for submission, with no new monthly costs. Read `docs/claude-distribution-2026-10-22.md` and `docs/claude-submission/README.md` for acceptance and submission truth. The public 0.1.0 skill installed in Claude web; its Node 22 sandbox needed explicitly authorized official Node 24 setup, after which real downloaded PDF/PNG/ZIP geometry/hashes passed and manual output was withheld. This is not setup-free hosted acceptance.

Source branch `codex/claude-distribution` prepares a self-contained macOS 13.5+ MCPB, both Apple Silicon/Intel runtimes, required workspace restriction, tool annotations and a 0.1.2 local package. Actual Desktop 0.1.1 conversion exposed unsupported hard links on the ExFAT external drive. Version 0.1.2 adds exclusive/no-clobber fallback and cleanup, with documented visibility/abrupt-termination limits. The actual installed 0.1.2 extension now passes the identical analyze/convert request and outside-workspace rejection; independently inspected PDF/PNG/ZIP geometry and hashes pass. Both extracted architectures pass conversion/resource/cancellation checks with network denied. Claude returns local paths/resource URIs but this host does not attach conversation download cards. Check the verification document for exact archive identity and source review. No directory listing, terms acceptance, cloud resource, subscription or production website deployment is implied.

Desktop release finalized: [0.1.2](https://github.com/mrdewclau/cropotter/releases/tag/claude-desktop-v0.1.2) includes the verified `.mcpb`, submission packet and SHA-256 checksums. [PR #1](https://github.com/mrdewclau/cropotter/pull/1) is merged. [Implementation CI](https://github.com/mrdewclau/cropotter/actions/runs/39874346684) passed, including 98 browser checks / 12 expected skips; tested and merged code/content trees match. Final installer is 122,334,239 bytes, SHA-256 `fcda3cd27798d0637358d420d21f0f99561518039846d05195be1338738cc3b1`. Actual installed Desktop 0.1.2 conversion and boundary checks passed. Source/release publication did not deploy the website; the production skill remained the tested 0.1.0 until the 2026-10-23 website release below. The directory submission was subsequently completed with explicit owner authorization; see the submission section below.

## Claude directory submission — 2026-10-22

User explicitly approved submission contact/account identity, installer upload and directory agreement. The verified unchanged 0.1.2 MCPB was uploaded and the official form submitted; actual confirmation reads “Your response has been recorded.” Public status/research: `docs/claude-directory-status-2026-10-22.md`. Submission includes CI/actual-host evidence, privacy/support links, three prompts and a request for publisher signing/verification guidance. It is awaiting review, not approved/listed. No certificate, trust-store change, new service or new monthly cost was introduced. Private contact/edit-link/confirmation evidence remains in ignored `output/claude-release/`; do not publish the edit token.

## Public Claude download app shell — 2026-10-23

The formatter footer’s **Use in Claude** link and Help now open https://cropotter.com/agents/#claude-desktop. The agent page is a branded viewport-fitting shell: Claude/other-agent tabs, persistent directory status, primary Mac download and on-demand setup/privacy/advanced documentation. Preserve this design rather than restoring a scrolling documentation page. Supporting copy collapses behind the installation dialog on narrow, short or enlarged-text screens; download controls remain visible. Source templates are `tools/agent-distribution/download-page.{html,css,js}` with content-hashed stylesheet/module assets.

The website links to the unchanged verified public 0.1.2 MCPB. macOS 13.5+, bundled Apple Silicon/Intel runtimes, unsigned, directory review pending. No approval or security-warning bypass is implied. Actual public download through the website CTA matched the recorded 122,334,239-byte SHA-256. Existing DigitalOcean hosting serves the page; no new recurring service, DNS or unrelated-service change. The generated local package/skill are now 0.1.2. Read `docs/deployment-2026-10-23.md` for image identity, acceptance and rollback.

Local acceptance: web typecheck, production build, agent tests 3/3, isolated package/skill conversion verification and 10/10 new browser checks across all five projects. Additional formatter/Help/viewport subset 6/6. Independent review rechecked the actual built enlarged-text/short-landscape fixes with no important findings. Live HTTPS acceptance: 8/8 download-shell and real conversion/rename/PDF/PNG/ZIP checks in Chromium and iPhone WebKit emulation. Desktop/phone screenshots were visually reviewed and saved in `docs/images/claude-downloads*.png`. Linux CI passed all required gates, including 108 browser checks / 12 expected skips; PR #2 is merged. Full evidence is in the deployment record. Physical-device acceptance is not implied.

## Official Claude identity refinement — 2026-10-23

User approved the download shell and explicitly asked that the app-shell rule be saved and followed globally. Persistent memory reinforcement and `/Users/jamesboyd/.codex/AGENTS.md` now require viewport-fitting layouts, persistent controls, geometry/overlap checks and actual screenshot review for all software screens by default. Do not make the user repeat this requirement.

Source `844bc85` adds original Claude wordmark/app-icon SVGs from Anthropic’s official press kit to the existing download shell. Four original vendor SVGs and byte/hash/archive-path provenance are in `apps/web/public/brand/anthropic/`; do not recolor, distort or run formatters over them. Their README and LICENSE carve-out preserve ownership/usage truth. CropOtter remains independent, with directory review pending. No approval or endorsement is claimed. Existing app-shell structure, installer and conversion behavior are unchanged.

Web typecheck, production build, agent tests 3/3 and all 10 existing download-screen checks passed. Independent review found no important issues; actual desktop/phone/short-landscape/enlarged-text layout, images, axe/CSP and source hashes were checked. Live HTTPS acceptance passed 6/6 in Chromium and iPhone WebKit emulation, including real PDF/PNG/ZIP conversion. All four live SVGs match the original press-kit byte lengths/hashes. Live desktop screenshot updated. The preceding full Linux run remains evidence for the unchanged engine/application code; this cosmetic asset refinement used the focused checks above and does not claim a new full CI run. Deployment/rollback are recorded in `docs/deployment-2026-10-23.md`.

## Native OpenAI plugin — 2026-10-23

User requested ChatGPT support without new monthly costs and chose desktop testing. `plugins/openai/` and `tools/openai-plugin/` package the existing executable skill and exact local engine as a skills-only portable plugin. No remote MCP endpoint, API key, model API billing, subscription or infrastructure was added. See [setup](docs/openai-plugin/README.md), [data handling](docs/openai-plugin/privacy.md) and [actual desktop acceptance](docs/openai-plugin/desktop-verification-2026-10-23.md).

Version 0.1.0 ZIP: 107,165 bytes, SHA-256 `33beceacb4e5ca835f1b425fb1611ce2f9b2f612047cb9a75f2e74ca0ae70103`; bundled local engine 0.1.2. Installed/enabled `cropotter@personal` using the official CLI, preserving existing personal plugins. Desktop Computer Use denied controlling its own app; no bypass attempted. The user's fresh desktop conversation discovered the skill and converted its synthetic sample to actual PDF/PNG/ZIP local file links. Independent checks verified every artifact hash, 288 × 432 pt PDF, 1200 × 1800 PNG, byte-identical ZIP contents and visual output. Host default Node 22 was rejected; the already-bundled Node 24.19.0 worked through task-scoped PATH, with no system runtime change.

The independent archive regression verifies real conversion and human-review withholding; plugin build, relevant typechecks and formatting pass. This is local desktop Work/Codex acceptance, not regular ChatGPT web/mobile or universal plan/runtime acceptance. A customer attachment and broad host prompt evaluations remain untested. No public OpenAI directory submission or approval, production website change, DNS change or Claude release change is implied.

The user confirmed “Test succeeded; files appeared.” [PR #3](https://github.com/mrdewclau/cropotter/pull/3) is merged (`f91a4e7`); its tree matches tested head `b7da539`. [Linux CI, attempt 2](https://github.com/mrdewclau/cropotter/actions/runs/39911023965/attempts/2) passed all gates, including the new plugin regression and 108 browser checks / 12 expected skips. Attempt 1 was canceled during a slow Ubuntu package download; a fresh runner passed without code changes. [Public desktop preview 0.1.0](https://github.com/mrdewclau/cropotter/releases/tag/chatgpt-plugin-v0.1.0) contains the exact tested ZIP/checksums. Anonymous download and all 13 installed packaged entries match the recorded archive. Public privacy-policy URL verified. No production website deployment was needed.

## ChatGPT download and directory preparation — 2026-10-23

The prepared download shell adds ChatGPT alongside Claude and other agents, preserving the exact public 0.1.0 ZIP and existing Claude installer. Thirty browser checks across five browser/device projects and four visually inspected screenshot sizes passed, including short landscape and 200% text. A formatter grid correction prevents enlarged-text child clipping. A dialog focus regression prevents delayed close events from stealing newer navigation focus.

Actual signed-in ChatGPT web imported and installed public 0.1.0 in ordinary Chat mode and returned PDF/PNG/ZIP files from the bundled sample and an attached synthetic PDF. Independent hashes/geometry/ZIP checks are in [web acceptance](docs/openai-plugin/web-verification-2026-10-23.md); the attached case's initial standalone PDF card altered bytes, while its ZIP and a subsequently verified direct original-PDF alias preserved the exact engine output. Desktop acceptance remains separately recorded; mobile and universal plan/runtime support are unverified.

The 0.1.1 directory candidate preserves stable identity and engine file contents, adds James Boyd's owner-confirmed individual publisher, all permitted countries, free/no-purchases declaration, owned square PNG and public support/privacy/MIT terms. See [submission preparation](docs/openai-plugin/submission-preparation-2026-10-23.md). After the owner completed Platform sign-in, the exact 0.1.1 ZIP was uploaded as a Draft under the existing individual identity; the portal displays James Boyd. Metadata checks block review with “We are not accepting more skills-only submissions at this time.” The skill scan was still Checking, and no clean scan, legal attestation, review submission or approval is claimed. No new recurring infrastructure or owner model billing was added. The download screen is now live and verified at https://cropotter.com/agents/#chatgpt. Full Linux CI passed 128 browser tests with 12 expected skips; 16 focused live Chromium/iPhone checks passed. The 0.1.1 candidate ZIP is published as a prerelease; public listing URLs and live artifact hashes passed. See the ChatGPT checkpoint in the deployment record for the exact image, rollback and review status.

## Video downloader beta — 2026-12-04

The separately branded /video/ tool is live by owner request, free and ad-free. Source is PR #11, deployed from `ea1838e`, release `fc52a04c-7b47-4522-bbc7-563557d69fca`, production image `sha256:9b76cf3c5f7fd8121c47a58f4a82bdd86be5aa6690d1925aed90bd36568bd65d`. The live DigitalOcean app has the base compose file **and** `deploy/compose.video.yaml`. Preserve the overlay and `video-runtime` target in future CropOtter promotions: a label-only build would remove the user-approved tool. No DNS, Caddy or unrelated services changed; application enforces the video body limit. The current instance is healthy. The prior release is tagged `cropotter:before-video-beta-20261204`; use the base compose file alone when reverting to that image. See [scope and limits](docs/video-downloader.md).

Production returned a real MP4 with audio and video for a public TikTok link. The same YouTube link that worked on the Mac returned a non-success in staging on DigitalOcean. Instagram and Facebook downloads are not yet verified. Keep the beta language and do not claim all links work. Desktop Chromium and iPhone WebKit passed the live page wiring (fixture) and actual PDF, PNG and ZIP label export. The user has the URL for testing. Pending broader provider verification should not be treated as authorization to work around login barriers or account restrictions.

### Video preparation studio — 2026-12-04

The active video job now fills the workspace with stage-specific filmstrip motion, real backend stages (not a percentage), reduced-motion support, and a cancel action that keeps the submitted link available for retry. The prepared file still goes to the inline player with a separate MP4 download. No server or label-export change. Live release `849f8377-bea1-4318-bff2-757a4434a5ee`, image `sha256:e9384cdfe7ec1ce59b78da5ef0170f7955dfda79400e5ad8c777e8215dd6c629`. Rollback tag `cropotter:before-video-progress-studio-20261204` uses the same video compose overlay. The staged and live public Reel returned a seekable preview and matching H.264/AAC download; local video acceptance passed 25 checks across desktop Chrome, Firefox, Safari, iPhone, and Android browser profiles.
