const prompt = `Set up CropOtter for me using its official agent setup guide:
https://cropotter.com/agents/guide.md#agent-setup

Build or install a reusable CropOtter skill for the tools this agent supports: Labels (format 4 × 6 shipping labels with crop review), Video Downloader (download a supported public link as an MP4), and Fit to Size (compress or convert a local image). Use CropOtter’s official MCP and packages from the guide. Keep label and image processing local. Preserve the crop-review step. Check which tools are actually available in this host, set up and test what you can, then tell me what’s ready and the exact step I need to take for anything this host can’t install automatically. Don’t ask me to download anything you can install here yourself.`;

const copy = document.querySelector("#copy");
const feedback = document.querySelector("#feedback");
const manual = document.querySelector("#manual");
const label = copy.querySelector("span");
manual.value = prompt;
let tapPulse;
function playTapPulse() {
  if (typeof copy.animate !== "function" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  tapPulse?.cancel();
  tapPulse = copy.animate([
    { transform: "scale(.975)", boxShadow: "0 2px 0 #102452, 0 0 0 2px #bb58396b", offset: 0 },
    { transform: "scale(1)", boxShadow: "0 3px 0 #102452, 0 0 0 5px #bb58394d", offset: .36 },
    { transform: "scale(1)", boxShadow: "0 3px 0 #102452, 0 0 0 7px #bb583900", offset: 1 },
  ], { duration: 240, easing: "ease-out" });
}
function selectManual() {
  manual.hidden = false;
  manual.focus({ preventScroll: true });
  manual.select();
  manual.setSelectionRange(0, prompt.length);
}
copy.addEventListener("click", async () => {
  playTapPulse();
  let copied = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(prompt);
      copied = true;
    }
  } catch {
    // Clipboard permission differs in embedded views. Try the selected text.
  }
  if (!copied) {
    selectManual();
    try {
      copied = document.execCommand("copy");
    } catch {
      // Keep the prompt selected if both browser copy methods are unavailable.
    }
  }
  if (copied) {
    manual.hidden = true;
    copy.focus({ preventScroll: true });
    label.textContent = "Copied";
    feedback.textContent = "Paste it into your agent to get started.";
  } else {
    label.textContent = "Copy setup prompt";
    feedback.textContent = "Copy the selected prompt below.";
  }
});
