"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ChevronsLeftRight,
  Download,
  Maximize,
  Minimize,
  Pause,
  Play,
  ScanFace,
  SkipBack,
  SkipForward,
  Square,
  Volume2,
  VolumeX,
} from "lucide-react";
import { get } from "idb-keyval";
import {
  type Box,
  type C,
  type Face,
  detect,
  picture,
  portrait,
} from "./engine";
import { at, key, pairing, type Project } from "./video";
import { useURL } from "./page";
export function Manual({
  p,
  frame,
  source,
  done,
}: {
  p: Project;
  frame: number;
  source: boolean;
  done: (f: Face, source: boolean) => void;
}) {
  const [ctx, setCtx] = useState<C>(),
    [box, select] = useState<Box>(),
    [note, message] = useState("");
  const start = useRef<number[] | null>(null);
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    (source ? picture(p.source!) : at(p, frame))
      .then((c) => {
        const el = ref.current;
        if (el) {
          el.width = c.canvas.width;
          el.height = c.canvas.height;
          el.getContext("2d")!.drawImage(c.canvas, 0, 0);
          setCtx(c);
        }
      })
      .catch(() => message("This frame could not be opened."));
  }, [p, source, frame]);
  function point(e: React.PointerEvent) {
    const r = e.currentTarget.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height].map(
      (n) => Math.max(0, Math.min(1, n)),
    );
  }
  return (
    <>
      <p>
        Drag a box around one head, including some space around it.
        {p.video && !source ? " This adds a correction to this frame." : ""}
      </p>
      <div
        className="manual"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = point(e);
          select(undefined);
        }}
        onPointerMove={(e) => {
          if (!start.current) return;
          const [x, y] = point(e),
            [u, v] = start.current;
          select({
            x: Math.min(x, u),
            y: Math.min(y, v),
            w: Math.abs(u - x),
            h: Math.abs(v - y),
          });
        }}
        onPointerUp={() => (start.current = null)}
      >
        <canvas ref={ref} />
        {box && (
          <i
            style={{
              left: box.x * 100 + "%",
              top: box.y * 100 + "%",
              width: box.w * 100 + "%",
              height: box.h * 100 + "%",
            }}
          />
        )}
      </div>
      <p>{note}</p>
      <button
        className="primary"
        disabled={!ctx || !box || box.w < 0.01 || box.h < 0.01}
        onClick={async () => {
          if (!ctx || !box) return;
          try {
            const { width: w, height: h } = ctx.canvas;
            const [f] = await detect(
              ctx,
              { x: box.x * w, y: box.y * h, w: box.w * w, h: box.h * h },
              false,
              p.times[frame] || 0,
            );
            if (f) done(portrait(ctx, f), source);
            else
              message(
                "No landmarks found. Try including more space around the face.",
              );
          } catch {
            message("Detection unavailable. Try another file.");
          }
        }}
      >
        <ScanFace />
        Detect in selection
      </button>
    </>
  );
}
export default function Preview({
  p,
  frame,
  seek,
  test,
  mask,
  busy,
  correct,
  children,
}: {
  p: Project;
  frame: number;
  seek: (i: number) => void;
  test?: Blob;
  mask: boolean;
  busy: string;
  correct: (id: number, src: number) => void;
  children: ReactNode;
}) {
  const target = useURL(p.target),
    result = useURL(p.result),
    sample = useURL(test),
    [compare, toggle] = useState(false),
    [pos, move] = useState(50),
    [full, enlarge] = useState(false),
    [playing, play] = useState(false),
    [volume, adjust] = useState(0.8),
    [faces, tracks] = useState<Face[]>([]);
  const a = useRef<HTMLVideoElement>(null),
    b = useRef<HTMLVideoElement>(null),
    root = useRef<HTMLDivElement>(null),
    last = useRef(0);
  const output = sample || result,
    split = compare && !!output;
  function go(i: number) {
    const next = Math.max(0, Math.min(p.times.length - 1, i));
    const t = (p.times[next] || 0) + 0.0001;
    for (const v of [a.current, b.current])
      if (v) {
        v.pause();
        v.currentTime = t;
      }
    play(false);
    seek(next);
  }
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") enlarge(false);
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, []);
  useEffect(() => {
    setTimeout(() => {
      if (!a.current || playing) return;
      const t = (p.times[frame] || 0) + 0.0001;
      a.current.currentTime = t;
      if (b.current) b.current.currentTime = t;
    }, 0);
    if (p.video && !playing && p.id)
      get<Face[]>(key(p, frame)).then((f) => tracks(f || []));
    else tracks([]);
  }, [frame, playing, p.id, p.video, result, target, p.times]);
  useEffect(() => {
    if (busy) {
      a.current?.pause();
      b.current?.pause();
      play(false);
    }
  }, [busy]);
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    function sync() {
      const el = a.current;
      if (!el) return;
      const t = el.currentTime;
      if (b.current && Math.abs(b.current.currentTime - t) > 0.045)
        b.current.currentTime = t;
      let lo = 0,
        hi = p.times.length;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (p.times[m] <= t) lo = m + 1;
        else hi = m;
      }
      const index = Math.max(0, lo - 1);
      if (last.current !== index) {
        last.current = index;
        seek(index);
      }
      raf = requestAnimationFrame(sync);
    }
    sync();
    return () => cancelAnimationFrame(raf);
  }, [playing, p.times, seek]);
  function playback() {
    const v = a.current;
    if (!v) return;
    if (playing) {
      v.pause();
      b.current?.pause();
      play(false);
    } else {
      if (v.ended) v.currentTime = 0;
      seek(frame);
      v.volume = volume;
      void v
        .play()
        .then(() => play(true))
        .catch(() => play(false));
      if (b.current) {
        b.current.currentTime = v.currentTime;
        void b.current.play().catch(() => {});
      }
    }
  }
  return (
    <div ref={root} className={"box preview " + (full ? "full" : "")}>
      <div className="previewhead line">
        <h3>Preview</h3>
        {output && (
          <small>{mask ? "Mask" : test ? "Frame preview" : "Completed"}</small>
        )}
        <button
          className="end"
          title={full ? "Exit expanded view" : "Expand preview"}
          onClick={() => enlarge(!full)}
        >
          {full ? <Minimize /> : <Maximize />}
        </button>
      </div>
      <div className={"stage " + (!target ? "empty" : "")}>
        {!target ? (
          <div className="art">
            <div className="mesh">
              <i />
              <i />
              <i />
              <i />
            </div>
            <p>Your preview will appear here</p>
          </div>
        ) : (
          <>
            <div className="media">
              {p.video ? (
                <video
                  playsInline
                  ref={a}
                  src={target}
                  onEnded={() => {
                    play(false);
                    b.current?.pause();
                  }}
                />
              ) : (
                <img src={target} alt="Original" />
              )}
            </div>
            <div
              className="media"
              style={{ clipPath: split ? `inset(0 0 0 ${pos}%)` : "none" }}
            >
              {p.video && result && (
                <video playsInline muted ref={b} src={result} />
              )}
              {output && (!p.video || sample) && (
                <img src={output} alt="Processed" />
              )}
            </div>
            {split && (
              <>
                <div className="divider" style={{ left: pos + "%" }}>
                  <ChevronsLeftRight />
                </div>
                <input
                  className="compareSlider"
                  type="range"
                  aria-label="Original versus swapped"
                  value={pos}
                  onChange={(e) => move(+e.target.value)}
                />
                <div className="badges">
                  <span>Original</span>
                  <span>{mask ? "Mask" : "Swapped"}</span>
                </div>
              </>
            )}
          </>
        )}
        {children}
      </div>
      {p.video && target && (
        <fieldset disabled={!!busy || !p.times.length} className="transport">
          <input
            type="range"
            aria-label="Timeline"
            max={Math.max(0, p.times.length - 1)}
            value={frame}
            onChange={(e) => go(+e.target.value)}
          />
          <div className="line">
            <button title="Previous frame" onClick={() => go(frame - 1)}>
              <SkipBack />
            </button>
            <button title={playing ? "Pause" : "Play"} onClick={playback}>
              {playing ? <Pause /> : <Play />}
            </button>
            <button title="Stop" onClick={() => go(0)}>
              <Square size={15} />
            </button>
            <button title="Next frame" onClick={() => go(frame + 1)}>
              <SkipForward />
            </button>
            <small>
              {frame + 1} / {p.times.length}
            </small>
            <button
              className="end"
              title="Mute or unmute"
              onClick={() => {
                const val = volume ? 0 : 0.8;
                adjust(val);
                if (a.current) a.current.volume = val;
              }}
            >
              {volume ? <Volume2 /> : <VolumeX />}
            </button>
            <input
              type="range"
              aria-label="Volume"
              max={1}
              step={0.01}
              value={volume}
              onChange={(e) => {
                adjust(+e.target.value);
                if (a.current) a.current.volume = +e.target.value;
              }}
            />
          </div>
          {p.s.length > 0 &&
            faces.map((f) => (
              <label key={f.id}>
                Person {f.id + 1} from here
                <select
                  disabled={p.locks[f.id]}
                  value={pairing(p, frame, f.id)}
                  onChange={(e) => correct(f.id, +e.target.value)}
                >
                  <option value={-1}>Skip</option>
                  {p.s.map((s, i) => (
                    <option key={i} value={i}>
                      Face {i + 1}
                    </option>
                  ))}
                </select>
              </label>
            ))}
        </fieldset>
      )}
      <div className="bar line">
        <button
          disabled={!output}
          onClick={() => toggle(!compare)}
          role="switch"
          aria-checked={split}
        >
          <span className={"toggle " + (split ? "on" : "")} />
          Compare
        </button>
        {result ? (
          <a
            className="end download done"
            download={"shiftface." + p.result?.type.split("/")[1]}
            href={result}
          >
            <Download />
            Download
          </a>
        ) : (
          <button className="end download" disabled>
            <Download />
            Download
          </button>
        )}
      </div>
    </div>
  );
}
