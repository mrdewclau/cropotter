const form = document.querySelector("form");
const input = document.querySelector("#url");
const status = document.querySelector("#status");
const button = form.querySelector("[type=submit]");
const cancel = document.querySelector("#cancel");
const save = document.querySelector("#save");
let request;
let download;
cancel.addEventListener("click", () => request?.abort());
addEventListener("pagehide", () => {
  if (download) URL.revokeObjectURL(download);
  request?.abort();
});
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (request) return;
  request = new AbortController();
  if (download) URL.revokeObjectURL(download);
  download = undefined;
  save.hidden = true;
  button.disabled = true;
  cancel.hidden = false;
  status.textContent = "Preparing your MP4…";
  try {
    const res = await fetch("/api/video", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: input.value.trim() }),
      signal: request.signal,
    });
    if (!res.ok)
      throw new Error(
        (await res.json().catch(() => ({}))).message ||
          "Couldn't download this video.",
      );
    if (!res.headers.get("Content-Type")?.startsWith("video/mp4"))
      throw new Error("No MP4 was returned.");
    download = URL.createObjectURL(await res.blob());
    save.href = download;
    save.hidden = false;
    save.click();
    status.textContent =
      "MP4 ready. If it didn’t save automatically, tap below.";
  } catch (error) {
    status.textContent = request.signal.aborted ? "Canceled." : error.message;
  } finally {
    request = undefined;
    button.disabled = false;
    cancel.hidden = true;
  }
});
