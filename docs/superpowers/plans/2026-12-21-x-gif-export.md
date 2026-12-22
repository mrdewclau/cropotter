# X GIF export implementation
1. Add tests for X GIF media discrimination, native GIF bytes, and the additional job download alongside existing MP4.
2. In `apps/web/server/video.ts`, have yt-dlp report the selected media URL, retain GIF metadata only for a recognized X animation, and export via a bounded local FFmpeg job. Use the existing ticket and cleanup, with no changes to the MP4/MCP contract.
3. In `VideoTool.tsx`, use the ready ticket to enable a muted looping preview and GIF action while retaining MP4. Test browser behavior and viewport fit.
4. Run typecheck, web tests, production build, and a real public X GIF on the local site before publishing a review branch.
