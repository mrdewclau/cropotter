import {
  BlobSource,
  BufferTarget,
  Conversion,
  Input,
  MP4,
  Mp4OutputFormat,
  Output,
  QTFF,
  WEBM,
  WebMOutputFormat,
} from "mediabunny";

export const MAX_VIDEO_BYTES = 200_000_000;

export class AudioInputError extends Error {}

export async function extractAudio(
  file: Blob,
  onProgress?: (progress: number) => void,
) {
  if (!file.size || file.size > MAX_VIDEO_BYTES)
    throw new AudioInputError("Choose a video under 200 MB.");

  const input = new Input({
    formats: [MP4, QTFF, WEBM],
    source: new BlobSource(file),
  });
  try {
    if (!(await input.canRead()))
      throw new AudioInputError("Choose an MP4, MOV, or WebM video.");
    if (!(await input.getPrimaryVideoTrack()))
      throw new AudioInputError("This file does not contain a video track.");
    const audio = await input.getPrimaryAudioTrack();
    if (!audio) throw new AudioInputError("This video has no audio track.");
    const codec = await audio.getCodec();
    if (codec !== "aac" && codec !== "opus" && codec !== "vorbis")
      throw new AudioInputError(
        "This soundtrack format isn’t supported. Try a video with AAC, Opus, or Vorbis audio.",
      );

    const target = new BufferTarget();
    const m4a = codec === "aac";
    const output = new Output({
      format: m4a ? new Mp4OutputFormat() : new WebMOutputFormat(),
      target,
    });
    const conversion = await Conversion.init({
      input,
      output,
      video: { discard: true },
      audio: (track) => (track.id === audio.id ? {} : { discard: true }),
      tags: {},
    });
    if (!conversion.isValid || conversion.utilizedTracks.length !== 1)
      throw new AudioInputError("Couldn’t read the main audio track.");
    if (onProgress) conversion.onProgress = onProgress;
    await conversion.execute();
    if (!target.buffer?.byteLength)
      throw new AudioInputError("The audio track is empty.");
    return {
      buffer: target.buffer,
      extension: m4a ? "m4a" : "webm",
      mime: m4a ? "audio/mp4" : "audio/webm",
    };
  } finally {
    input.dispose();
  }
}
