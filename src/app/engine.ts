import type { FaceLandmarker } from "@mediapipe/tasks-vision";
export type Point = { x: number; y: number; z: number };
export type Box = { x: number; y: number; w: number; h: number };
export type Face = Box & {
  p: Point[];
  thumb: string;
  desc: number[];
  id: number;
  time: number;
};
export const defaults = {
  quality: 3,
  identity: 96,
  expression: 90,
  blend: 55,
  lighting: 97,
  detail: 20,
  stability: 66,
  occlusion: 65,
};
export type Settings = typeof defaults;
export function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c.getContext("2d", { willReadFrequently: true })!;
}
export type C = CanvasRenderingContext2D;
export async function picture(file: Blob) {
  const b = await createImageBitmap(file);
  const c = canvas(b.width, b.height);
  c.drawImage(b, 0, 0);
  b.close();
  return c;
}
let model: Promise<FaceLandmarker> | undefined,
  tri: number[][] = [],
  oval: number[] = [];
async function load() {
  const { FaceLandmarker: L, FilesetResolver } =
    await import("@mediapipe/tasks-vision");
  const mesh = L.FACE_LANDMARKS_TESSELATION;
  tri = [];
  for (let i = 0; i < mesh.length; i += 3)
    tri.push([mesh[i].start, mesh[i].end, mesh[i + 1].end]);
  oval = L.FACE_LANDMARKS_FACE_OVAL.map((e) => e.start);
  return L.createFromOptions(await FilesetResolver.forVisionTasks("/wasm"), {
    baseOptions: { modelAssetPath: "/face.task", delegate: "CPU" },
    numFaces: 64,
    minFaceDetectionConfidence: 0.32,
    minFacePresenceConfidence: 0.4,
  });
}
function crop(c: C, r: Box, n: number) {
  const out = canvas(n, n);
  out.drawImage(c.canvas, r.x, r.y, r.w, r.h, 0, 0, n, n);
  return out;
}
function bounds(p: Point[]) {
  const xs = p.map((a) => a.x),
    ys = p.map((a) => a.y),
    x = Math.min(...xs),
    y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
const center = (r: Box) => [r.x + r.w / 2, r.y + r.h / 2];
const dist = (a: Box, b: Box) =>
  Math.hypot(center(a)[0] - center(b)[0], center(a)[1] - center(b)[1]) /
  Math.max(a.w, b.w);
export async function detect(c: C, region?: Box, deep = true, time = 0) {
  const detector = await (model ??= load().catch((e) => {
    model = undefined;
    throw e;
  }));
  const { width: w, height: h } = c.canvas;
  const faces: Face[] = [];
  function scan(r: Box) {
    const k = Math.min(1024 / Math.max(r.w, r.h), 3);
    const input = canvas(r.w * k, r.h * k);
    input.drawImage(
      c.canvas,
      r.x,
      r.y,
      r.w,
      r.h,
      0,
      0,
      input.canvas.width,
      input.canvas.height,
    );
    for (const points of detector.detect(input.canvas).faceLandmarks) {
      const p = points.map((a) => ({
        x: a.x * r.w + r.x,
        y: a.y * r.h + r.y,
        z: a.z * r.w,
      }));
      const box = bounds(p);
      if (box.w < 6 || faces.some((f) => dist(f, box) < 0.46)) continue;
      const small = crop(c, box, 10).getImageData(0, 0, 10, 10).data;
      const desc: number[] = [];
      for (let i = 0; i < 400; i += 4)
        desc.push((small[i] + small[i + 1] * 2 + small[i + 2]) / 4);
      const avg = desc.reduce((a, b) => a + b) / 100;
      desc.forEach((v, i) => (desc[i] = (v - avg * 0.78) / 80));
      faces.push({ ...box, p, thumb: "", desc, id: faces.length, time });
    }
  }
  scan(region || { x: 0, y: 0, w, h });
  if (!region && deep && (Math.max(w, h) > 950 || !faces.length)) {
    for (const x of [0, 0.39])
      for (const y of [0, 0.39])
        scan({ x: x * w, y: y * h, w: w * 0.61, h: h * 0.61 });
  }
  return faces
    .sort((a, b) => b.w * b.h - a.w * a.h)
    .map((f, id) => ({ ...f, id }));
}
export function portrait(c: C, f: Face) {
  const s = Math.max(f.w, f.h) * 1.17;
  const [x, y] = center(f);
  return {
    ...f,
    thumb: crop(
      c,
      { x: x - s / 2, y: y - s / 2, w: s, h: s },
      100,
    ).canvas.toDataURL("image/jpeg", 0.88),
  };
}
export function track(
  c: C,
  faces: Face[],
  people: Face[],
  last: Map<number, Face>,
  time: number,
  settings: Settings,
) {
  const used = new Set<number>();
  const candidates = faces
    .flatMap((f) =>
      people.map((person) => {
        const prev = last.get(person.id) || person;
        const recent = Math.abs(time - prev.time) < 0.45;
        const appearance = (a: Face) =>
          Math.sqrt(
            f.desc.reduce((sum, d, i) => sum + (d - a.desc[i]) ** 2, 0) / 100,
          );
        const diff = Math.min(appearance(person), appearance(prev));
        const d = dist(f, prev);
        return {
          f,
          prev,
          id: person.id,
          score: diff + (recent ? Math.min(d, 0.95) * 0.32 : 0.18),
          d,
          recent,
        };
      }),
    )
    .sort((a, b) => a.score - b.score);
  const assigned = new Set<Face>();
  for (const { f, id, prev, score, d, recent } of candidates) {
    if (assigned.has(f) || used.has(id) || score > 0.59) continue;
    assigned.add(f);
    used.add(id);
    f.id = id;
    if (recent && d < 0.24) {
      const [x, y] = center(f),
        [u, v] = center(prev);
      f.p = f.p.map((a, i) => {
        const b = prev.p[i],
          dx = b.x + x - u - a.x,
          dy = b.y + y - v - a.y,
          k =
            (settings.stability / 100) *
            Math.exp((-Math.hypot(dx, dy) * 65) / f.w);
        return { ...a, x: a.x + dx * k, y: a.y + dy * k };
      });
    }
    last.set(id, f);
  }
  for (const f of faces)
    if (!assigned.has(f)) {
      f.id = people.length;
      people.push(portrait(c, f));
      last.set(f.id, f);
    }
  return faces;
}
const clamp = (x: number) => Math.max(0, Math.min(1, x));
function soften(c: C, r: number) {
  const out = canvas(c.canvas.width, c.canvas.height);
  out.filter = `blur(${r}px)`;
  out.drawImage(c.canvas, 0, 0);
  return out.getImageData(0, 0, out.canvas.width, out.canvas.height).data;
}
const mouth = [
    78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14,
    87, 178, 88, 95,
  ],
  eye1 = [
    33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246,
  ],
  eye2 = [
    362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384,
    398,
  ];
export function swap(
  source: C,
  target: C,
  s: Face,
  t: Face,
  opt: Settings,
  showMask = false,
) {
  const x = Math.max(0, Math.floor(t.x)),
    y = Math.max(0, Math.floor(t.y)),
    w = Math.min(target.canvas.width - x, Math.ceil(t.w) + 2),
    h = Math.min(target.canvas.height - y, Math.ceil(t.h) + 2);
  if (w <= 0 || h <= 0) return;
  const sx = Math.max(0, Math.floor(s.x)),
    sy = Math.max(0, Math.floor(s.y)),
    sw = Math.ceil(s.w) + 2,
    sh = Math.ceil(s.h) + 2;
  const src = source.getImageData(sx, sy, sw, sh).data,
    original = target.getImageData(x, y, w, h),
    dst = original.data;
  const layer = canvas(w, h),
    tex = layer.createImageData(w, h),
    data = tex.data;
  data.set(dst);
  const valid = new Uint8Array(w * h);
  // Inverse affine sampling in barycentric coordinates avoids antialiasing gaps between triangles.
  for (const [i, j, k] of tri) {
    const a = t.p[i],
      b = t.p[j],
      d = t.p[k],
      A = s.p[i],
      B = s.p[j],
      D = s.p[k];
    const bx = b.x - a.x,
      by = b.y - a.y,
      dx = d.x - a.x,
      dy = d.y - a.y,
      det = bx * dy - dx * by;
    if (
      Math.abs(det) < 0.001 ||
      det * ((B.x - A.x) * (D.y - A.y) - (D.x - A.x) * (B.y - A.y)) <= 0
    )
      continue;
    const endX = Math.min(x + w, Math.ceil(Math.max(a.x, b.x, d.x))),
      endY = Math.min(y + h, Math.ceil(Math.max(a.y, b.y, d.y)));
    for (
      let py = Math.max(y, Math.floor(Math.min(a.y, b.y, d.y)));
      py < endY;
      py++
    )
      for (
        let px = Math.max(x, Math.floor(Math.min(a.x, b.x, d.x)));
        px < endX;
        px++
      ) {
        const u = px + 0.5 - a.x,
          v = py + 0.5 - a.y,
          m = (u * dy - v * dx) / det,
          n = (v * bx - u * by) / det;
        if (m < 0 || n < 0 || m + n > 1) continue;
        const xx = A.x + m * (B.x - A.x) + n * (D.x - A.x) - sx - 0.5,
          yy = A.y + m * (B.y - A.y) + n * (D.y - A.y) - sy - 0.5;
        if (xx < 0 || yy < 0 || xx >= sw - 1 || yy >= sh - 1) continue;
        const X = Math.floor(xx),
          Y = Math.floor(yy),
          fx = xx - X,
          fy = yy - Y,
          q = 4 * (Y * sw + X),
          z = (py - y) * w + px - x;
        valid[z] = 1;
        for (let ch = 0; ch < 3; ch++) {
          const r = q + ch;
          data[z * 4 + ch] =
            (src[r] * (1 - fx) + src[r + 4] * fx) * (1 - fy) +
            (src[r + sw * 4] * (1 - fx) + src[r + sw * 4 + 4] * fx) * fy;
        }
      }
  }
  // Unmapped pixels (including the background) must not bias local illumination.
  const baseline = layer.createImageData(w, h);
  baseline.data.set(dst);
  for (let i = 0; i < valid.length; i++)
    if (!valid[i]) {
      tex.data[i * 4 + 3] = 0;
      baseline.data[i * 4 + 3] = 0;
    }
  layer.putImageData(tex, 0, 0);
  const r = Math.max(2, Math.round(w * 0.069));
  const color = soften(layer, r),
    fine = soften(layer, Math.max(1, w / 250));
  layer.putImageData(baseline, 0, 0);
  const ambient = soften(layer, r);
  const mask = canvas(w, h);
  function path(indices: number[]) {
    mask.beginPath();
    for (const i of indices) mask.lineTo(t.p[i].x - x, t.p[i].y - y);
    mask.closePath();
  }
  path(oval);
  mask.fillStyle = "white";
  mask.fill();
  mask.globalCompositeOperation = "destination-out";
  mask.lineJoin = "round";
  mask.lineWidth = w * (0.042 + opt.blend * 0.002);
  mask.stroke();
  const alpha = soften(mask, Math.max(1, mask.lineWidth * 0.3));
  mask.globalCompositeOperation = "source-over";
  mask.clearRect(0, 0, w, h);
  for (const list of [eye1, eye2, mouth]) {
    path(list);
    mask.fill();
    mask.lineWidth = Math.max(1, w * (list === mouth ? 0.013 : 0.024));
    mask.strokeStyle = "white";
    mask.stroke();
  }
  const holes = soften(mask, Math.max(0.6, w * 0.009));
  for (let i = 0; i < dst.length; i += 4) {
    if (!valid[i / 4]) continue;
    const shadow = Math.abs(dst[i + 1] - ambient[i + 1]);
    const occluded = (clamp((shadow - 62) / 60) * opt.occlusion) / 100;
    const strength =
      (opt.identity / 100) *
      (1 - ((holes[i + 3] / 255) * opt.expression) / 100) *
      (1 - occluded) *
      clamp((alpha[i + 3] - 24) / 231);
    const match = opt.lighting / 100;
    const ratio = (ambient[i + 1] + 16) / (color[i + 1] + 16);
    const contrast = Math.min(1.12, Math.max(0.28, Math.pow(ratio, 0.92)));
    const adapt = 1 + match * (contrast - 1);
    for (let j = i; j < i + 3; j++) {
      const value =
        color[j] +
        (ambient[j] - color[j]) * match +
        (data[j] - color[j] + ((data[j] - fine[j]) * opt.detail) / 100) * adapt;
      dst[j] += strength * ((showMask ? (j === i ? 255 : 85) : value) - dst[j]);
    }
  }
  target.putImageData(original, x, y);
}
// Match compatible viewpoints first; reuse sources only after a full assignment.
export function autoPair(
  s: Face[],
  t: Face[],
  locked: boolean[] = [],
  prior: number[] = [],
) {
  if (!s.length) return t.map(() => 0);
  const pose = (f: Face) => {
    const a = f.p[33],
      b = f.p[263],
      nose = f.p[1],
      dx = b.x - a.x,
      dy = b.y - a.y,
      len = Math.max(1, dx * dx + dy * dy);
    return [
      ((nose.x - a.x) * dx + (nose.y - a.y) * dy) / len,
      ((nose.y - a.y) * dx - (nose.x - a.x) * dy) / len,
      Math.hypot(f.p[13].x - f.p[14].x, f.p[13].y - f.p[14].y) / Math.sqrt(len),
    ];
  };
  const answer = t.map((_, i) => (locked[i] ? prior[i] : -2));
  const used = new Set(answer.filter((n) => n >= 0));
  const edges = t
    .flatMap((face, i) =>
      s.map((source, j) => {
        const a = pose(face),
          b = pose(source);
        return {
          i,
          j,
          cost: Math.hypot(a[0] - b[0], a[1] - b[1], (a[2] - b[2]) * 0.5),
        };
      }),
    )
    .sort((a, b) => a.cost - b.cost);
  while (answer.includes(-2)) {
    if (used.size === s.length) used.clear();
    for (const { i, j } of edges)
      if (answer[i] === -2 && !used.has(j)) {
        answer[i] = j;
        used.add(j);
      }
  }
  return answer;
}
