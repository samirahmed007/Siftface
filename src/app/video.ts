import {
  ALL_FORMATS,
  BlobSource,
  StreamTarget,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  QUALITY_MEDIUM,
  QUALITY_VERY_HIGH,
  Quality,
  VideoSample,
  VideoSampleSink,
  WebMOutputFormat,
} from "mediabunny";
import { get, set } from "idb-keyval";
import {
  canvas,
  detect,
  picture,
  swap,
  track,
  type Settings,
  type Face,
  type C,
} from "./engine";
export type Project = {
  id: string;
  video: boolean;
  source?: File;
  target?: File;
  s: Face[];
  t: Face[];
  pairs: number[];
  locks: boolean[];
  settings: Settings;
  result?: Blob;
  times: number[];
  analyzed: boolean;
  revision: number;
  changes: Record<number, Record<number, number>>;
  status: string;
  updated: number;
};
export type Control = {
  paused: boolean;
  cancel: boolean;
  progress: (stage: string, i: number, n: number) => void;
};
export async function tick(ctl: Control) {
  while (ctl.paused && !ctl.cancel)
    await new Promise((r) => setTimeout(r, 120));
  if (ctl.cancel) throw Error("Cancelled");
}
export function png(c: C) {
  return new Promise<Blob>((resolve, reject) =>
    c.canvas.toBlob(
      (b) =>
        b ? resolve(b) : reject(Error("Unable to encode this resolution.")),
      "image/png",
    ),
  );
}
export function frame(sample: VideoSample) {
  const out = canvas(sample.displayWidth, sample.displayHeight);
  sample.draw(out, 0, 0);
  return out;
}
function open(file: Blob) {
  return new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
}
async function video(input: Input) {
  const v = await input.getPrimaryVideoTrack();
  if (!v || !(await v.canDecode()))
    throw Error(
      "Cannot decode this video. Try an H.264 MP4 in a recent Chrome or Edge browser.",
    );
  return v;
}
export async function at(p: Project, index: number) {
  if (!p.video) return picture(p.target!);
  const input = open(p.target!);
  try {
    const sink = new VideoSampleSink(await video(input));
    const sample = await sink.getSample((p.times[index] || 0) + 0.00001);
    if (!sample) throw Error("This frame could not be opened.");
    const c = frame(sample);
    sample.close();
    return c;
  } finally {
    input.dispose();
  }
}
export const key = (p: Project, i: number) => `${p.id}:track:${i}`;
export const cache = (p: Project, i: number) => `${p.id}:frame:${i}`;
export async function analyze(
  p: Project,
  ctl: Control,
  save: () => Promise<void>,
) {
  const input = open(p.target!);
  try {
    const v = await video(input),
      total = (await v.computePacketStats()).packetCount;
    const sink = new VideoSampleSink(v);
    const last = new Map<number, Face>();
    const start = p.times.length;
    if (start)
      for (const f of (await get<Face[]>(key(p, start - 1))) || [])
        last.set(f.id, f);
    for await (const sample of sink.samples(p.times[start - 1])) {
      try {
        await tick(ctl);
        if (start && sample.timestamp <= p.times[start - 1] + 0.000001)
          continue;
        const i = p.times.length;
        ctl.progress("Analyzing", i + 1, total);
        const c = frame(sample);
        const faces = track(
          c,
          await detect(c, undefined, p.settings.quality >= 2, sample.timestamp),
          p.t,
          last,
          sample.timestamp,
          p.settings,
        );
        await set(key(p, i), faces);
        p.times.push(sample.timestamp);
        if (i % 20 === 0) await save();
      } finally {
        sample.close();
      }
    }
    if (!p.times.length) throw Error("No readable video frames.");
    p.analyzed = true;
    await save();
  } finally {
    input.dispose();
  }
}
export function pairing(p: Project, i: number, id: number) {
  let src = p.pairs[id];
  for (const [n, map] of Object.entries(p.changes))
    if (+n <= i && id in map) src = map[id];
  return src;
}
export async function paint(p: Project, src: C, c: C, i: number, mask = false) {
  const faces = p.video ? await get<Face[]>(key(p, i)) : p.t;
  if (!faces) throw Error("Frame data missing. Re-analyze this video.");
  let count = 0;
  for (const f of faces) {
    const source = p.s[pairing(p, i, f.id)];
    if (source) {
      swap(src, c, source, f, p.settings, mask);
      count++;
    }
  }
  return count;
}
// Keep encoded bytes in immutable browser blobs instead of a single growing JS buffer.
function writer() {
  let data = new Blob();
  const target = new StreamTarget(
    new WritableStream({
      write({ position, data: bytes }) {
        const end = position + bytes.byteLength;
        data = new Blob([
          data.slice(0, position),
          ...(position > data.size
            ? [new Uint8Array(position - data.size)]
            : []),
          bytes,
          data.slice(end),
        ]);
      },
    }),
    { chunked: true, chunkSize: 4 * 1024 * 1024 },
  );
  return { target, file: (type: string) => data.slice(0, data.size, type) };
}
type Patch = { x: number; y: number; pixels: ImageData };
export async function checkpoint(p: Project, i: number, c: C, count: number) {
  const faces = await get<Face[]>(key(p, i));
  const patches: Patch[] = [];
  for (const f of faces || []) {
    if (!p.s[pairing(p, i, f.id)]) continue;
    const x = Math.max(0, Math.floor(f.x)),
      y = Math.max(0, Math.floor(f.y));
    patches.push({
      x,
      y,
      pixels: c.getImageData(x, y, Math.ceil(f.w) + 2, Math.ceil(f.h) + 2),
    });
  }
  await set(cache(p, i), { revision: p.revision, patches, count });
}
export async function render(p: Project, ctl: Control) {
  const src = await picture(p.source!);
  if (!p.video) {
    const c = await picture(p.target!);
    if (!(await paint(p, src, c, 0))) throw Error("Pair a face first.");
    const result = await png(c);
    await picture(result);
    return result;
  }
  const input = open(p.target!),
    webm = p.target!.type.includes("webm"),
    total = p.times.length;
  try {
    const audio = await input.getPrimaryAudioTrack(),
      duration = await input.computeDuration();
    const stream = writer();
    const output = new Output({
      format: webm
        ? new WebMOutputFormat()
        : new Mp4OutputFormat({ fastStart: false }),
      target: stream.target,
    });
    let index = 0,
      modified = 0,
      store = true;
    const conversion = await Conversion.init({
      input,
      output,
      tracks: "primary",
      video: {
        codec: webm ? "vp9" : "avc",
        quality: [
          QUALITY_MEDIUM,
          QUALITY_HIGH,
          QUALITY_VERY_HIGH,
          new Quality(1.15),
        ][p.settings.quality],
        allowTransformationMetadata: false,
        process: async (sample) => {
          await tick(ctl);
          const i = index++;
          ctl.progress("Processing", index, total);
          const c = frame(sample);
          const cached = await get<{
            revision: number;
            patches: Patch[];
            count: number;
          }>(cache(p, i));
          if (cached?.patches && cached.revision === p.revision) {
            modified += cached.count;
            for (const { x, y, pixels } of cached.patches)
              c.putImageData(pixels, x, y);
            return c.canvas;
          }
          const count = await paint(p, src, c, i);
          modified += count;
          if (store && count) {
            try {
              await checkpoint(p, i, c, count);
            } catch {
              store = false;
            }
          }
          return c.canvas;
        },
      },
    });
    if (!conversion.isValid || conversion.discardedTracks.length)
      throw Error(
        "Cannot encode these tracks without losing media. Try a different video format or browser.",
      );
    await conversion.execute();
    await tick(ctl);
    if (!modified) throw Error("No paired faces were found in this video.");
    ctl.progress("Verifying", index, total);
    const result = stream.file(webm ? "video/webm" : "video/mp4");
    const test = open(result);
    try {
      const track = await video(test),
        a = await test.getPrimaryAudioTrack();
      if (
        audio &&
        (!a ||
          Math.abs(
            (await a.computeDuration()) - (await audio.computeDuration()),
          ) > 0.12)
      )
        throw Error("The audio track failed verification.");
      if (
        index !== total ||
        (await track.computePacketStats()).packetCount !== total ||
        Math.abs((await test.computeDuration()) - duration) > 0.12
      )
        throw Error(
          "Frame count or duration mismatch. Try a different input format.",
        );
      const first = await new VideoSampleSink(track).getSample(
        (await track.getFirstTimestamp()) + 0.0001,
      );
      if (!first) throw Error("Output could not be decoded.");
      first.close();
    } finally {
      test.dispose();
    }
    return result;
  } finally {
    input.dispose();
  }
}
