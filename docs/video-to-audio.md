# Video to Audio

Open More → Video to Audio, or /audio/. Pick or drop an MP4, MOV or WebM
up to 200 MB. The default soundtrack is copied without re-encoding:
AAC becomes M4A; Opus and Vorbis become audio-only WebM. No video track,
artwork, or descriptive source metadata is copied. Unsupported audio
formats, damaged containers, and silent videos produce clear errors.
Preview, download, or use the native share sheet when supported.

Files stay in the browser. The lazily loaded worker reads a local Blob,
with no server API, uploads, storage, or microphone permission. Cancel
terminates the worker; selections and data are released on exit or
replacement. The worker is limited to MP4/QuickTime/WebM parsers and the
preview's blob permission is confined to /audio/. The bundled Mediabunny
release and corresponding source are listed in public/notices/.

The synthetic browser fixtures are small color clips with a generated
sine tone (or no audio). They test MP4, iPhone-style MOV, and WebM intake,
one audio-only output stream, original codec, removed title tag, no
upload, and app-fit at 320 × 480, 568 × 320 and 1280 × 720. Native iPhone
sharing needs a real-device check; browser tests cover emulated WebKit.
