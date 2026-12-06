# Photos to PDF

The **More → Photos to PDF** workspace combines local still photos into one
PDF. One image fills each page at the photo's own aspect ratio: the tool does
not crop or stretch it to Letter or 4×6. Previous/Next previews the order;
Earlier/Later moves the focused photo one position and keeps it selected. A
reorder, removal, or successful addition invalidates the previous PDF.
Download is always available after preparation; Save or Share uses the native
sheet only if the browser reports PDF file sharing support.

## Supported inputs and privacy

- Up to 12 JPG, PNG, WebP or still HEIC files; each up to 25 MB, 100 MB combined.
- HEIC needs a native decoder (e.g. current Safari). An unsupported or damaged
  file is explicitly reported; good photos in the same selection remain usable.
- Preflight checks source bytes, decoded dimensions, and pixel count. Browser
  decoding normalizes camera orientation. Existing image-fit canvas ceilings
  apply; each normalized JPEG is capped at 3 MB. Transparent backgrounds become
  white. Original metadata and filenames are not embedded.
- No upload, API request, account, or local storage. Previews and PDF downloads
  use in-memory object URLs. Source files are untouched.

## Verification

After `npm run build:web`, run:

```sh
npm run typecheck:web
npm run test:web:browser -- photos-pdf.spec.ts
```

The browser matrix tests a three-photo PDF with a tall receipt, EXIF-rotated
image and landscape photo; it checks reordered page dimensions and samples
actual embedded pixels. It also tests the native HEIC path or browser fallback,
bad-file isolation, no file/network transfer, a compact portrait and landscape
viewport, and accessibility. Native share on a physical phone is not part of
the browser emulation test.
