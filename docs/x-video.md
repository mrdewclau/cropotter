# Public X video links
Video Downloader accepts direct public x.com and twitter.com status links, including individual clips indicated by /video/1 through /video/4. CropOtter discards tracking parameters, limits one result to the selected clip, and uses the same MP4 preview, download and Save or Share controls. The existing 10-minute and 100 MB limits apply. Private or login-only posts, Spaces, profiles, direct media URLs and t.co short links are not supported. A genuinely silent source remains silent.

The X job uses only the Twitter extractor and explicit X/Twitter API and media hosts via the existing DNS-validated, HTTPS-only bounded gateway; other providers retain their existing gates. It does not consume cookies or sign in. Prefer complete direct MP4; if X supplies separate HLS tracks, select both and merge locally. Test public posts with audible audio before promoting, by confirming both streams in the downloaded MP4 and comparing preview and download bytes.

## GIF downloads
X animations recognized from the selected public media get a muted looping
preview, a standard MP4 download, and, when conversion succeeds, a looping GIF.
The GIF export uses the existing local FFmpeg tooling, caps the long edge at
480 pixels and the output at 24 MiB, and leaves MP4 available if a GIF can't
be made within the limits (including clips longer than 30 seconds). A silent
ordinary video is not treated as a GIF. No login or new media hosts are used.
