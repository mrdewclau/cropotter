import { expect, it } from "vitest";
import { retryDelaySeconds, videoUrlFromPaste } from "../src/video-recovery.js";

it.each([
  ["Sent this: youtu.be/BaW_jenozKc 😂", "https://youtu.be/BaW_jenozKc"],
  [
    "(https://instagram.com/share/Example).",
    "https://instagram.com/share/Example",
  ],
  [
    "https://vm.tiktok.com/Example/?tracking=x",
    "https://vm.tiktok.com/Example/?tracking=x",
  ],
])("extracts a single URL from %s", (input, expected) => {
  expect(videoUrlFromPaste(input)).toBe(expected);
});

it("never guesses among multiple pasted links", () => {
  expect(() =>
    videoUrlFromPaste("https://example.com/one and youtu.be/BaW_jenozKc"),
  ).toThrow("one public");
  expect(() => videoUrlFromPaste("Ask the sender for the link")).toThrow(
    "one public",
  );
});

it("uses the server retry delay within a sane range", () => {
  for (const [value, seconds] of [
    [null, 12],
    ["0", 1],
    ["7", 7],
    ["3600", 60],
    ["invalid", 12],
  ] as const)
    expect(retryDelaySeconds(value)).toBe(seconds);
});

it("accepts a scheme-less X post inside copied text", () => {
  expect(videoUrlFromPaste("Look: x.com/user/status/123/video/1?s=20.")).toBe(
    "https://x.com/user/status/123/video/1?s=20",
  );
});
