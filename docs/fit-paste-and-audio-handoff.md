# Fit paste and video-to-audio handoff

Fit to Size accepts a copied still image through the page's Paste command or
the Paste photo button. The button reads the clipboard only on request. If
the browser doesn't offer access, use its Paste command or the original file
picker. Pasted images use the same local decode, size and format checks as
file selection. Typing fields keep their normal paste behavior.

When a Video Downloader preview is ready, Extract audio opens the Audio
workspace in-place. It uses the existing, time-limited CropOtter MP4 result,
not a new video job, and extracts the original audio locally. Back to video
retains the original prepared result until its normal expiry. No data is
kept in the URL, browser storage, or another upload. Unavailable previews
can be reopened from Video Downloader.

Focused browser tests use copied synthetic PNGs and a generated MP4 with an
AAC track. They exercise clipboard access and denial, extraction without
upload, and return to the existing video job.
