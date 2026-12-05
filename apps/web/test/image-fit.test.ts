import { describe, expect, it } from "vitest";
import {
  checkByteLimit,
  checkDimensions,
  sourceSize,
  sourceInfo,
  imageFitPolicy,
} from "../src/lib/image-fit.js";

const jpg = () =>
  Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 7, 8, 0, 64, 0, 128]).buffer;

describe("photo file boundaries", () => {
  it("expresses a decimal MB limit as actual bytes", () => {
    expect(checkByteLimit("2")).toBe(2_000_000);
    expect(checkByteLimit("0.001")).toBe(1_000);
    for (const invalid of ["", "0", "-1", "Infinity", "25.001", "abc"])
      expect(() => checkByteLimit(invalid)).toThrow();
  });
  it("reads JPEG dimensions without decoding the pixels", () => {
    expect(sourceInfo(jpg())).toEqual({ width: 128, height: 64, format: "jpeg" });
    expect(() => sourceSize(jpg().slice(0, 10))).toThrow();
  });
  it("reads PNG dimensions and rejects huge decoded canvases", () => {
    const header = new Uint8Array(24);
    const d = new DataView(header.buffer);
    d.setUint32(0, 0x89504e47);
    d.setUint32(4, 0x0d0a1a0a);
    header.set(Buffer.from("IHDR"), 12);
    d.setUint32(16, 8000);
    d.setUint32(20, 4000);
    expect(sourceInfo(header.buffer)).toEqual({ width: 8000, height: 4000, format: "png" });
    expect(() => checkDimensions(sourceSize(header.buffer))).toThrow(
      "24 megapixels",
    );
    expect(() => checkDimensions({ width: 4032, height: 3024 })).not.toThrow();
  });
  it("handles extended WebP sizes and rejects animation", () => {
    const header = new Uint8Array(30);
    const d = new DataView(header.buffer);
    header.set(Buffer.from("RIFF"), 0);
    header.set(Buffer.from("WEBPVP8X"), 8);
    d.setUint32(16, 10, true);
    header[24] = 7;
    header[27] = 9;
    expect(sourceInfo(header.buffer)).toEqual({ width: 8, height: 10, format: "webp" });
    header[20] = 2;
    expect(() => sourceSize(header.buffer)).toThrow("still");
  });
});

describe("fit versus conversion policy", () => {
  const photo = { format: "jpeg" as const, bytes: 135_691 };

  it("retains the exact original only when it satisfies both requirements", () => {
    expect(imageFitPolicy(photo, "jpeg", 2_000_000)).toEqual({
      keepOriginal: true, limit: 135_691, noGrowth: true,
    });
    expect(imageFitPolicy(photo, "jpeg", 135_691).keepOriginal).toBe(true);
    expect(imageFitPolicy(photo, "jpeg", 100_000)).toEqual({
      keepOriginal: false, limit: 100_000, noGrowth: false,
    });
  });

  it("converts under a cap without producing a larger result", () => {
    expect(imageFitPolicy(photo, "png", 2_000_000)).toEqual({
      keepOriginal: false, limit: 135_691, noGrowth: true,
    });
    expect(imageFitPolicy(photo, "png", 100_000)).toEqual({
      keepOriginal: false, limit: 100_000, noGrowth: false,
    });
  });

  it("keeps conversion explicit without a cap", () => {
    for (const type of ["jpeg", "png", "webp"] as const)
      expect(imageFitPolicy(photo, type)).toEqual({
        keepOriginal: false, noGrowth: false,
      });
  });
});
