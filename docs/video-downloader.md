# CropOtter Video (preview)

This is a separate, free, ad-free /video/ tool. It does not change shipping-label conversion. A download attempt accepts one recognized public YouTube/Shorts, Instagram video/Reel, Facebook video/Reel or TikTok video URL. It does not use platform accounts, stored cookies, private links, playlists, livestreams or DRM. Only download media you have permission to save. Supported sites change independently, and acceptance of a link is not a guarantee that its media can be fetched.

## Operational boundary

- Default image: the API is disabled. A tested pilot can use `docker compose -f deploy/compose.yaml -f deploy/compose.video.yaml`. Keep the existing reverse proxy loopback listener; apply the matching Caddy 8 KiB body rule before a public release. Check the public host’s actual proxy/timeout configuration.
- Dependencies: version/hash-pinned yt-dlp and its bundled YouTube JavaScript component in a dedicated venv; no runtime plugin fetch. Node is the supported JS runtime and FFmpeg handles compatible MP4 remux/merge locally. Update and revalidate the pins deliberately.
- Permits only literal recognized public post URLs. The isolated per-job loopback CONNECT listener rejects other hosts, non-443 and non-public DNS answers. Its connection uses a validated IP rather than resolving a second time. This is an application-layer restriction, not a replacement for container/OS egress isolation.
- One active job; per-client and global throttles. Legacy requests: 30 seconds end to end, up to 10 minutes and 720p, 24 MiB output, bounded network transfer and dedicated temporary storage. Partial files stay in the temporary job directory and are removed on success, errors and disconnects. No source URLs, media data, or extractor stderr are persisted by the application. A live service still uses host bandwidth and CPU.
- Local browser fixture tests do not prove a particular platform works in production. Before an open rollout, try a permitted public short video on every advertised source from the production egress, confirm playback, confirm that unavailable content fails cleanly, and confirm existing label conversion. Do not work around platform login walls, download switches or blocks. If a provider is not verified, do not advertise it as working. Shut off the endpoint by removing CROPOTTER_VIDEO_ENABLED and recreating only the CropOtter app.

## 100 MB jobs

The current UI submits a small JSON request to /api/video-jobs, polls its unguessable ticket, then downloads the MP4 directly through the browser. Video preparation is bounded to 150 seconds and doesn't hold open an HTTP request through the reverse proxy. File downloads accept byte ranges and are not assembled into a giant browser Blob. Jobs are limited to one preparation and up to two retained results, with a short expiry and bounded retry attempts. Public links only; up to 10 minutes, a 720-pixel short edge, and 100,000,000 bytes. The old /api/video endpoint remains compatible with open older tabs and retains its previous 24 MiB cap.

On the existing host retain the Compose video overlay. It moves scratch data to a capped 416 MiB tmpfs and raises the video-enabled app's memory limit to 896 MiB to accommodate concurrent working files while preserving the CPU/process boundaries. The label-only deployment is unchanged. A browser or network may still interrupt a slow transfer; file range support is provided for resumable requests. Never let public requests control the extractor executable, temp root, or destination path.

## In-page playback

Open video shows actual checking, fetching and preparation stages with an indeterminate animation rather than an invented percentage. A completed job appears in the page's native player without auto-playing or auto-saving. Separate inline and attachment responses serve the same verified MP4; both support browser byte ranges. The temporary job extends briefly during playback, with a bounded lifetime and transfer budget. No social account is required for supported public content; private posts, login restrictions, paywalls and DRM remain unsupported.

## Public share links

Instagram share links, Facebook Reel/video share links, and Facebook Watch short links are resolved before extraction. CropOtter checks up to three public HTTPS redirects on the originating platform, then uses the canonical post URL without tracking parameters. The redirect checks send no cookies and do not follow sign-in pages, arbitrary hosts or non-video destinations. The same media limits still apply.

When a video longer than 45 seconds needs a VP9-to-H.264 transcode, use a faster encoder preset to stay within the existing single-CPU time budget. Already compatible source streams are unaffected.

The preparation screen reports measured conversion progress when FFmpeg is encoding a new MP4. The number reflects processed media time divided by the verified source duration; it is not an ETA or a download percentage. It stays below 100% until the finished file passes the existing checks and the player replaces the progress view. Jobs not encoding are indeterminate.

## Recovery and link intake

The paste box accepts a single video link copied with surrounding text, or a known platform link without a scheme. Multiple links are not guessed. Known public YouTube embed and Music aliases are normalized to the existing extractor. TikTok player/embed URLs are not accepted until a reliable public conversion path is verified. A public share URL may get a same-platform GET header check if HEAD returns a landing response or is unsupported; the body is not consumed, and access refusals are not retried. Arbitrary shorteners, account walls and download restrictions remain unsupported.

Transient polling failures keep the existing video ticket and back off while showing a reconnecting state. The app does not resubmit the initial download automatically. A busy response shows the server's retry delay. An expired player can be reopened from the original link without pasting it again. The format selector prefers compatible H.264/AAC at usable resolutions before using the existing fallback, so compatible streams avoid unnecessary re-encoding.

### Save from the preview on mobile

On browsers that support sharing MP4 files, CropOtter prepares a local
share copy in the background after the player is ready, unless the browser
reports a preference to reduce data use. Preparing that copy does not open a
system dialog and is separate from playing the video. Once the copy is ready,
one tap on **Save or Share** opens the native share sheet without leaving the
player. The device provides its save destinations. **Download MP4** is still
available, including when sharing is unsupported, data saving is enabled,
preparation fails, or the file exceeds the 50 MB limit for the share copy.
The normal download limit is unchanged.
