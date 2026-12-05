# Fit to Size

`/fit/` is a separate photo tool, available from the Labels navigation.
Choose a still JPG, PNG or WebP, then choose JPG, PNG or WebP output. Use an
exact decimal-megabyte target (for example, 2 MB = 2,000,000 bytes) or turn
off the limit for format conversion alone. No login, upload, or server
conversion is involved. Output is a separate named copy, with a preview and
actual byte size next to the original.

Image type and encoded dimensions are checked before decoding. The input cap
is 25 MB, 24 megapixels, and 8,192 pixels per side. A working canvas is capped
at 16 megapixels and 4,096 pixels per side. The quality/size search uses a
bounded number of attempts; PNG is resized rather than quality-adjusted.
JPG places white behind transparent areas; PNG and WebP retain transparency.
The canvas does not copy original metadata. If a browser cannot export the
chosen format, or the requested size cannot be met, the tool says so and
does not present a misleading download.

`npm run typecheck:web` and `npm run test:web` cover the byte and input
checks. `npm run test:web:browser -- image-fit.spec.ts` verifies local flow,
actual output bytes, format signatures, fallback failure, and responsive
layout after running `npm run build:web`.

Setup and results are separate viewport-sized steps. The result and download
appear in place. A same-format original that already fits is offered unchanged
(including its metadata). With a limit enabled, a converted copy cannot exceed
either the entered cap or the original's size. Explicit uncapped conversions
can grow, and the result shows the difference in bytes.

On browsers that can share the resulting file, **Save or Share** opens the
system share sheet on the first tap. The finished photo is already on the
device, so this action doesn't wait for an upload, encode, or download.
The direct download remains available, including on unsupported browsers.
