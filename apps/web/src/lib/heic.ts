// Read only the bounded HEIF metadata tree before invoking the device decoder.
type Extent = { width: number; height: number };
const invalid = "This HEIC photo has unreadable image dimensions.";
const stillBrands = new Set(["heic", "heix", "heim", "heis"]);
const sequenceBrands = new Set([
  "msf1",
  "hevc",
  "hevx",
  "hevm",
  "hevs",
  "avis",
]);

export function heicExtents(data: DataView): Extent[] | undefined {
  if (data.byteLength < 16 || data.getUint32(4) !== 0x66747970)
    return undefined;
  let count = 0;
  const name = (at: number) =>
    String.fromCharCode(
      data.getUint8(at),
      data.getUint8(at + 1),
      data.getUint8(at + 2),
      data.getUint8(at + 3),
    );
  function* boxes(start: number, end: number) {
    for (let p = start; p < end; ) {
      if (++count > 4096 || end - p < 8) throw new Error(invalid);
      const size32 = data.getUint32(p);
      const type = name(p + 4);
      let header = 8;
      let size = size32 || end - p;
      if (size32 === 1) {
        header = 16;
        if (end - p < header || data.getUint32(p + 8) !== 0)
          throw new Error(invalid);
        size = data.getUint32(p + 12);
      }
      if (size < header || size > end - p) throw new Error(invalid);
      yield { type, start: p + header, end: p + size };
      p += size;
    }
  }
  const root = boxes(0, data.byteLength);
  const first = root.next().value;
  if (
    !first ||
    first.end - first.start < 8 ||
    first.end - first.start > 1024 ||
    (first.end - first.start) % 4
  )
    throw new Error(invalid);
  const brands = [name(first.start)];
  for (let p = first.start + 8; p < first.end; p += 4) brands.push(name(p));
  if (!brands.some((brand) => stillBrands.has(brand))) return undefined;
  if (brands.some((brand) => sequenceBrands.has(brand)))
    throw new Error("Choose a still HEIC photo, not an image sequence.");
  const extents: Extent[] = [];
  let metaSeen = false;
  for (const meta of root) {
    if (meta.type === "moov")
      throw new Error("Choose a still HEIC photo, not an image sequence.");
    if (meta.type !== "meta") continue;
    if (
      metaSeen ||
      meta.end - meta.start < 4 ||
      data.getUint32(meta.start) !== 0
    )
      throw new Error(invalid);
    metaSeen = true;
    for (const props of boxes(meta.start + 4, meta.end)) {
      if (props.type !== "iprp") continue;
      for (const container of boxes(props.start, props.end)) {
        if (container.type !== "ipco") continue;
        for (const extent of boxes(container.start, container.end)) {
          if (extent.type !== "ispe") continue;
          if (
            extent.end - extent.start !== 12 ||
            data.getUint32(extent.start) !== 0
          )
            throw new Error(invalid);
          extents.push({
            width: data.getUint32(extent.start + 4),
            height: data.getUint32(extent.start + 8),
          });
        }
      }
    }
  }
  if (!extents.length) throw new Error(invalid);
  return extents;
}
