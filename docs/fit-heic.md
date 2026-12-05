# Fit to Size: original iPhone photos

The picker accepts still HEIC/HEIF files encoded with HEVC, as well as JPG, PNG and WebP. Fit to Size validates declared HEIC image extents before handing the file to the browser’s native decoder. The browser applies image rotation to the preview and the exported JPG. The original stays untouched. Fit retains the existing 25 MB/24 megapixel input limits and bounded export behavior. An unsupported browser never sends the file to a server; it suggests current Safari or a JPG copy.

`apps/web/test/fixtures/orientation.heic` is a synthetic quadrants image with a 90-degree orientation transform. Regenerate it on macOS with `swift apps/web/test/fixtures/make-orientation-heic.swift apps/web/test/fixtures/orientation.heic`. Browser tests exercise the native path where available and the no-upload fallback elsewhere. Physical iPhone Files and Brave behavior are not implied by browser emulation.
