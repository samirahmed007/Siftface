"use client";
import { useEffect, useRef, useState } from "react";
import { del, delMany, get, keys, set } from "idb-keyval";
import {
  ArrowRight,
  Check,
  ChevronDown,
  CircleHelp,
  CirclePlus,
  Clapperboard,
  Folder,
  Image as ImageIcon,
  ImagePlus,
  Info,
  LoaderCircle,
  Lock,
  LockOpen,
  Moon,
  Pause,
  Play,
  RotateCcw,
  ScanFace,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  Video,
  X,
} from "lucide-react";
import {
  autoPair,
  defaults,
  detect,
  picture,
  portrait,
  type Face,
  type Settings,
} from "./engine";
import {
  analyze,
  at,
  checkpoint,
  key,
  paint,
  png,
  render,
  type Control,
  type Project,
} from "./video";
import Preview, { Manual } from "./preview";
const newProject = (video = false): Project => ({
  id: "",
  video,
  s: [],
  t: [],
  pairs: [],
  locks: [],
  settings: defaults,
  times: [],
  changes: {},
  analyzed: false,
  revision: 0,
  status: "Ready",
  updated: 0,
});
const labels = {
  identity: "Identity strength",
  expression: "Expression preservation",
  blend: "Edge feathering",
  lighting: "Lighting match",
  detail: "Texture restoration",
  stability: "Temporal smoothing",
  occlusion: "Shadow protection",
};
const job = (id: string, state: string, frame = 0, total = 0) => {
  if (id)
    fetch("/api/jobs", {
      method: "POST",
      body: JSON.stringify({ id, state, frame, total }),
    }).catch(() => {});
};
const projectKey = (id: string) => "project:" + id;
export function useURL(file?: Blob) {
  const [url, change] = useState<{ file?: Blob; url: string }>({ url: "" });
  useEffect(() => {
    const u = file ? URL.createObjectURL(file) : "";
    change({ file, url: u });
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return url.file === file ? url.url : "";
}
function Upload({
  source,
  p,
  load,
  remove,
  manual,
}: {
  source: boolean;
  p: Project;
  load: (f: File) => void;
  remove: () => void;
  manual: () => void;
}) {
  const file = source ? p.source : p.target,
    vid = !source && p.video,
    faces = source ? p.s : p.t;
  const input = useRef<HTMLInputElement>(null),
    url = useURL(file);
  const [over, setOver] = useState(false);
  const Icon = vid ? Clapperboard : ImagePlus;
  async function sample(i: number) {
    const path = vid ? `clip${i}.mp4` : `${source ? "face" : "scene"}${i}.jpg`;
    const response = await fetch("/" + path);
    if (response.ok)
      load(
        new File([await response.blob()], path, {
          type: vid ? "video/mp4" : "image/jpeg",
        }),
      );
  }
  return (
    <section className="upload">
      <div className="line">
        <h3>
          {source ? "Source face" : vid ? "Target video" : "Target image"}
        </h3>
        <span
          className="hint"
          tabIndex={0}
          data-tip={
            source
              ? "The face to transfer. Choose a clear portrait."
              : "The scene whose faces you want to replace."
          }
        >
          <Info size={15} />
        </span>
        {file && (
          <button className="remove end" onClick={remove} title="Remove file">
            <X />
          </button>
        )}
      </div>
      <input
        hidden
        ref={input}
        type="file"
        accept={vid ? "video/*" : "image/*"}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) load(f);
          e.target.value = "";
        }}
      />
      <button
        className={"drop " + (over ? "over" : "")}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const f = e.dataTransfer.files[0];
          if (f) load(f);
        }}
      >
        {file ? (
          <>
            {vid ? <video muted src={url} /> : <img src={url} alt="" />}
            <span>
              <strong>{file.name}</strong>
              <small>
                {faces.length} {faces.length === 1 ? "face" : "faces"} detected
                · Replace
              </small>
            </span>
          </>
        ) : (
          <>
            <span className="icon">
              <Icon size={24} />
            </span>
            <span>
              <b>Click to upload</b> or drag and drop
              <small>{vid ? "MP4, WebM, MOV" : "JPG, PNG, WebP"}</small>
            </span>
          </>
        )}
      </button>
      {file ? (
        <div className="faces">
          {faces.map((f) => (
            <img
              key={f.id}
              title={`Face ${f.id + 1}`}
              src={f.thumb}
              alt={`Face ${f.id + 1}`}
            />
          ))}
          <button onClick={manual}>
            <CirclePlus /> Find face
          </button>
        </div>
      ) : (
        <div className="samples">
          {(source ? [0, 1, 2, 3, 4, 5] : [1, 0, 3, 2, 5, 4]).map((i, j) => (
            <button
              key={i}
              title={`Use ${source ? "source" : vid ? "video" : "target"} sample ${j + 1}`}
              onClick={() => sample(i)}
            >
              <img
                src={`/${source ? "face" : "scene"}${i}.jpg`}
                alt={`Sample ${j + 1}`}
              />
              {vid && <Play size={16} fill="white" />}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
function Card({
  p,
  open,
  erase,
}: {
  p: Project;
  open: () => void;
  erase: () => void;
}) {
  const [status, update] = useState(p.status);
  useEffect(() => {
    fetch("/api/jobs?id=" + p.id)
      .then((r) => r.json())
      .then((j) => {
        if (
          j?.updated &&
          new Date(j.updated).getTime() > p.updated &&
          !p.result
        )
          update(
            (["Processing", "Analyzing", "Verifying"].includes(j.state)
              ? "Interrupted"
              : j.state) +
              " · " +
              j.frame +
              "/" +
              j.total,
          );
      })
      .catch(() => {});
  }, [p]);
  return (
    <div className="card line">
      <button onClick={open}>
        {p.t[0] ? <img src={p.t[0].thumb} alt="" /> : <ScanFace />}
        <span>
          <strong>{p.target?.name || p.source?.name}</strong>
          <small>
            {status} · {new Date(p.updated).toLocaleDateString()}
          </small>
        </span>
      </button>
      <button title="Delete project" onClick={erase}>
        <Trash2 />
      </button>
    </div>
  );
}
export default function Page() {
  const [p, show] = useState<Project>(() => newProject()),
    [busy, setBusy] = useState(""),
    [error, err] = useState(""),
    [advanced, expand] = useState(false),
    [panel, setPanel] = useState(""),
    [light, theme] = useState(false),
    [library, list] = useState<Project[]>([]),
    [frame, seek] = useState(0),
    [test, preview] = useState<Blob>(),
    [progress, report] = useState({ i: 0, n: 0, eta: 0 }),
    [paused, pause] = useState(false),
    [mask, setMask] = useState(false);
  const ctl = useRef<Control>({
    paused: false,
    cancel: false,
    progress: () => {},
  });
  useEffect(() => {
    theme(localStorage.getItem("light") === "1");
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPanel("");
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);
  function reset(next = newProject(p.video)) {
    show(next);
    err("");
    preview(undefined);
    seek(0);
    setPanel("");
    setMask(false);
    expand(false);
  }
  async function save(q: Project) {
    q.updated = Date.now();
    if (q.id)
      try {
        await set(projectKey(q.id), q);
      } catch {
        err(
          "Device storage is full or unavailable. Download the result before leaving.",
        );
      }
  }
  function change(data: Partial<Project>) {
    const q = {
      ...p,
      ...data,
      result: undefined,
      revision: p.revision + 1,
      status: "Ready",
    };
    show(q);
    preview(undefined);
    setMask(false);
    void save(q);
  }
  async function run(
    stage: string,
    fn: (q: Project, c: Control) => Promise<void>,
  ) {
    if (busy) return;
    const q = {
      ...p,
      id: p.id || crypto.randomUUID(),
      s: [...p.s],
      t: [...p.t],
      times: [...p.times],
      pairs: [...p.pairs],
    };
    err("");
    q.status = stage;
    setBusy(stage);
    report({ i: 0, n: 0, eta: 0 });
    pause(false);
    const start = Date.now();
    let first = 0,
      last = 0;
    const c: Control = (ctl.current = {
      paused: false,
      cancel: false,
      progress: (state, i, n) => {
        if (!first) first = i;
        q.status = state;
        setBusy(state);
        report({
          i,
          n,
          eta: Math.ceil(
            ((Date.now() - start) / 1000 / (i - first + 1)) * (n - i),
          ),
        });
        if (Date.now() - last > 4000) {
          last = Date.now();
          job(q.id, state, i, n);
        }
      },
    });
    try {
      await new Promise((r) => setTimeout(r, 30));
      await fn(q, c);
      if (c.cancel) throw Error("Cancelled");
      q.status = q.result ? "Completed" : "Ready";
      if (q.result)
        job(q.id, "Completed", q.times.length || 1, q.times.length || 1);
    } catch (e) {
      console.error(e);
      q.status = c.cancel ? "Cancelled" : "Failed";
      job(q.id, q.status);
      err(
        c.cancel
          ? "Cancelled. Saved checkpoints are available for retry."
          : e instanceof Error &&
              /^(Cannot|No |The audio|Frame |This |Unable|Pair |Output|Use |Choose |Not )/.test(
                e.message,
              )
            ? e.message
            : "Processing failed. Check the file, available memory and browser codec support.",
      );
    } finally {
      await save(q);
      show({ ...q });
      setBusy("");
    }
  }
  async function scan(q: Project, c: Control) {
    await analyze(q, c, () => save(q));
    q.pairs = autoPair(q.s, q.t, q.locks, q.pairs);
    if (!q.t.length)
      err("No faces detected. Pause on a clear frame and use Find face.");
  }
  function load(source: boolean, file: File) {
    if (!file.type.startsWith(!source && p.video ? "video/" : "image/")) {
      err(
        "Choose a supported " +
          (!source && p.video ? "video" : "image") +
          " file.",
      );
      return;
    }
    preview(undefined);
    setMask(false);
    seek(0);
    void run("Analyzing", async (q, c) => {
      Object.assign(q, {
        result: undefined,
        pairs: [],
        locks: [],
        changes: {},
        revision: q.revision + 1,
      });
      if (source) {
        q.source = file;
        q.s = [];
      } else {
        q.target = file;
        q.t = [];
        q.times = [];
        q.analyzed = false;
      }
      if (!source && q.video) {
        await scan(q, c);
        return;
      }
      const ctx = await picture(file);
      const faces = (await detect(ctx)).map((f) => portrait(ctx, f));
      if (source) q.s = faces;
      else {
        q.t = faces;
        q.analyzed = true;
      }
      q.pairs = autoPair(q.s, q.t);
      if (!faces.length)
        err(
          "No clear face detected. Use Find face to select a smaller region.",
        );
    });
  }
  function remove(source: boolean) {
    change({
      ...(source
        ? { source: undefined, s: [] }
        : { target: undefined, t: [], times: [], analyzed: false }),
      pairs: [],
      changes: {},
      locks: [],
    });
    seek(0);
    err("");
  }
  function generate(single = false, asMask = false) {
    void run(single ? "Rendering frame" : "Processing", async (q, c) => {
      if (single) {
        const ctx = await at(q, frame);
        const count = await paint(
          q,
          await picture(q.source!),
          ctx,
          frame,
          asMask,
        );
        if (!count) throw Error("No paired face in this frame.");
        const blob = await png(ctx);
        if (q.video && !asMask) await checkpoint(q, frame, ctx, count);
        preview(blob);
        setMask(asMask);
      } else {
        const result = await render(q, c);
        if (!c.cancel) {
          q.result = result;
          preview(undefined);
          setMask(false);
        }
      }
    });
  }
  const resume = p.video && p.target && !p.analyzed;
  const ready = !!(
    p.s.length &&
    p.t.length &&
    p.pairs.some((i) => i >= 0) &&
    !resume
  );
  const setSource = (i: number, v: number) => {
    const pairs = [...p.pairs];
    pairs[i] = v;
    const changes = structuredClone(p.changes);
    for (const row of Object.values(changes)) delete row[i];
    change({ pairs, changes });
  };
  async function projects() {
    const all = (await keys()).filter((k) => String(k).startsWith("project:"));
    list(
      (await Promise.all(all.map((k) => get<Project>(k))))
        .filter(Boolean)
        .sort((a, b) => b!.updated - a!.updated) as Project[],
    );
    setPanel("Projects");
  }
  return (
    <div className={light ? "light app" : "app"}>
      <header>
        <nav>
          <div className="brand">
            <svg width="38" height="38" viewBox="0 0 40 40" fill="none">
              <path
                d="M10 3H34L27 11H12Q9 11 9 14Q9 17 12 17H19L12 24Q1 24 1 14Q1 6 10 3Z"
                fill="currentColor"
              />
              <path
                d="M30 37H6L13 29H28Q31 29 31 26Q31 23 28 23H21L28 16Q39 16 39 26Q39 34 30 37Z"
                fill="currentColor"
              />
            </svg>
            Shiftface
          </div>
          <button className="end" disabled={!!busy} onClick={projects}>
            <Folder />
            Projects
          </button>
          <button onClick={() => setPanel("Help")}>
            <CircleHelp />
            Help
          </button>
          <i />
          <button
            title="Toggle theme"
            onClick={() => {
              theme(!light);
              localStorage.setItem("light", light ? "0" : "1");
            }}
          >
            {light ? <Moon /> : <Sun />}
          </button>
        </nav>
      </header>
      <main>
        <div className="title line">
          <h1>Face Swap</h1>
          <button disabled={!!busy} className="end" onClick={() => reset()}>
            <RotateCcw size={16} />
            Reset
          </button>
        </div>
        <div className="workspace">
          <fieldset disabled={!!busy} className="box controls">
            <div className="tabs">
              {[false, true].map((v) => (
                <button
                  key={String(v)}
                  className={p.video === v ? "active" : ""}
                  onClick={() => {
                    if (p.video !== v)
                      reset({
                        ...newProject(v),
                        source: p.source,
                        s: p.s,
                        settings: p.settings,
                      });
                  }}
                >
                  {v ? <Video /> : <ImageIcon />}
                  {v ? "Video" : "Image"}
                </button>
              ))}
            </div>
            {[true, false].map((source) => (
              <Upload
                key={String(source)}
                source={source}
                p={p}
                load={(f) => load(source, f)}
                remove={() => remove(source)}
                manual={() =>
                  setPanel(source ? "Find source face" : "Find target face")
                }
              />
            ))}
            {p.t.length > 0 && p.s.length > 0 && (
              <section className="pair">
                <div className="line">
                  <h3>Face pairing</h3>
                  <button
                    className="end"
                    onClick={() =>
                      change({
                        pairs: autoPair(p.s, p.t, p.locks, p.pairs),
                        changes: Object.fromEntries(
                          Object.entries(p.changes).map(([n, m]) => [
                            n,
                            Object.fromEntries(
                              Object.entries(m).filter(([i]) => p.locks[+i]),
                            ),
                          ]),
                        ),
                      })
                    }
                  >
                    Auto pair
                  </button>
                </div>
                {p.t.map((f, i) => (
                  <div className="line mapping" key={i}>
                    {p.s[p.pairs[i]] && (
                      <img src={p.s[p.pairs[i]].thumb} alt="" />
                    )}
                    <select
                      aria-label={"Source for person " + (i + 1)}
                      disabled={p.locks[i]}
                      value={p.pairs[i]}
                      onChange={(e) => setSource(i, +e.target.value)}
                    >
                      <option value={-1}>Skip</option>
                      {p.s.map((s, j) => (
                        <option value={j} key={j}>
                          Face {j + 1}
                        </option>
                      ))}
                    </select>
                    <ArrowRight />
                    <button
                      onClick={() => {
                        seek(Math.max(0, p.times.indexOf(f.time)));
                        preview(undefined);
                      }}
                    >
                      <img src={f.thumb} alt="" />
                      Person {i + 1}
                    </button>
                    <button
                      className="end"
                      title={p.locks[i] ? "Unlock pairing" : "Lock pairing"}
                      onClick={() => {
                        const locks = [...p.locks];
                        locks[i] = !locks[i];
                        change({ locks });
                      }}
                    >
                      {p.locks[i] ? (
                        <Lock color="var(--orange)" />
                      ) : (
                        <LockOpen />
                      )}
                    </button>
                  </div>
                ))}
              </section>
            )}
            <button
              className="advanced"
              aria-expanded={advanced}
              onClick={() => expand(!advanced)}
            >
              <SlidersHorizontal />
              Advanced settings
              <ChevronDown
                className="end"
                style={{ transform: advanced ? "rotate(180deg)" : "" }}
              />
            </button>
            {advanced && (
              <section className="settings">
                <label>
                  Quality
                  <select
                    value={p.settings.quality}
                    onChange={(e) =>
                      change({
                        settings: {
                          ...p.settings,
                          quality: +e.target.value,
                          detail: [0, 8, 14, 20][+e.target.value],
                        },
                      })
                    }
                  >
                    {["Standard", "High", "Very high", "Maximum"].map(
                      (s, i) => (
                        <option key={s} value={i}>
                          {s}
                        </option>
                      ),
                    )}
                  </select>
                </label>
                {(Object.keys(labels) as (keyof typeof labels)[])
                  .filter((k) => k !== "stability" || p.video)
                  .map((k) => (
                    <label key={k}>
                      {labels[k]}
                      <span>{p.settings[k]}%</span>
                      <input
                        type="range"
                        value={p.settings[k]}
                        onChange={(e) =>
                          change({
                            settings: { ...p.settings, [k]: +e.target.value },
                          })
                        }
                      />
                    </label>
                  ))}
                <button onClick={() => change({ settings: defaults })}>
                  <RotateCcw />
                  Restore defaults
                </button>
              </section>
            )}
            {ready && (
              <div className="tools line">
                <button onClick={() => generate(true)}>
                  <ScanFace />
                  {p.video ? "Regenerate frame" : "Preview swap"}
                </button>
                <button
                  onClick={() =>
                    mask
                      ? (preview(undefined), setMask(false))
                      : generate(true, true)
                  }
                >
                  {mask ? "Hide mask" : "Show mask"}
                </button>
              </div>
            )}
            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}
            <button
              className="primary"
              onClick={() =>
                resume
                  ? run("Analyzing", scan)
                  : ready
                    ? generate()
                    : err(
                        "Add a source face and a target " +
                          (p.video ? "video" : "image") +
                          " to start swapping.",
                      )
              }
            >
              {busy ? <LoaderCircle className="spin" /> : <Sparkles />}
              {busy || (resume ? "Resume analysis" : "Swap faces")}
            </button>
          </fieldset>
          <Preview
            p={p}
            frame={frame}
            seek={(i) => {
              seek(i);
              preview(undefined);
              setMask(false);
            }}
            test={test}
            mask={mask}
            correct={(id, src) =>
              change({
                changes: {
                  ...p.changes,
                  [frame]: { ...p.changes[frame], [id]: src },
                },
              })
            }
            busy={busy}
          >
            {busy && (
              <div className="progress">
                <LoaderCircle className="spin" />
                <h3>{paused ? "Paused" : busy}</h3>
                {progress.n > 0 && (
                  <>
                    <progress value={progress.i} max={progress.n} />
                    <small>
                      Frame {progress.i} / {progress.n} ·{" "}
                      {((progress.i / progress.n) * 100).toFixed(1)}% · ~
                      {progress.eta}s left
                    </small>
                    <div className="line">
                      <button
                        onClick={() => {
                          pause(!paused);
                          ctl.current.paused = !paused;
                          job(
                            p.id,
                            paused ? busy : "Paused",
                            progress.i,
                            progress.n,
                          );
                        }}
                      >
                        {paused ? <Play /> : <Pause />}
                        {paused ? "Resume" : "Pause"}
                      </button>
                      <button
                        onClick={() => {
                          ctl.current.cancel = true;
                        }}
                      >
                        <X />
                        Cancel
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </Preview>
        </div>
        <footer>
          <ShieldCheck />
          Your files stay on your device. All processing happens locally.
        </footer>
      </main>
      {panel && (
        <div className="back" onClick={() => setPanel("")}>
          <div
            className="modal box"
            role="dialog"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="line">
              <h2>{panel}</h2>
              <button className="end" onClick={() => setPanel("")}>
                <X />
              </button>
            </div>
            {panel === "Help" ? (
              <>
                <h3>Getting started</h3>
                <p>
                  Choose Image or Video. Add a clear source portrait and a
                  target, or pick samples from the two rows. The video samples
                  are two-second animated portraits with a test tone.
                </p>
                <h3>Match faces</h3>
                <p>
                  Check each source → person pairing. Choose Skip to leave
                  someone unchanged. Lock to prevent automatic reassignment.
                  Find face retries detection inside a box. In a paused video,
                  change a match from the current frame onward.
                </p>
                <h3>Review and export</h3>
                <p>
                  Preview a frame or run Swap faces for the full result. Compare
                  with the slider, then download. For best results use similar
                  poses. Profiles, occlusions and scene cuts can cause artifacts
                  and incorrect tracks.
                </p>
                <p>
                  Use only media you have permission to edit. Files and
                  checkpoints use this browser’s storage. Anonymous job IDs and
                  progress counts are sent to this server. Keep this tab open.
                  Long clips require significant disk and memory; codec support
                  varies by browser.
                </p>
              </>
            ) : panel === "Projects" ? (
              <>
                <button className="primary" onClick={() => reset(newProject())}>
                  <CirclePlus />
                  New project
                </button>
                {library.length === 0 && (
                  <p>Your projects will appear here when you add media.</p>
                )}
                {library.map((q) => (
                  <Card
                    key={q.id}
                    p={q}
                    open={() => reset(q)}
                    erase={async () => {
                      await del(projectKey(q.id));
                      await delMany(
                        (await keys()).filter((k) =>
                          String(k).startsWith(q.id + ":"),
                        ),
                      );
                      void fetch("/api/jobs?id=" + q.id, { method: "DELETE" });
                      if (p.id === q.id) reset();
                      else await projects();
                    }}
                  />
                ))}
              </>
            ) : (
              <Manual
                p={p}
                frame={frame}
                source={panel.includes("source")}
                done={async (f: Face, source: boolean) => {
                  if (source) change({ s: [...p.s, { ...f, id: p.s.length }] });
                  else {
                    const face = { ...f, id: p.t.length };
                    if (p.video)
                      await set(key(p, frame), [
                        ...((await get<Face[]>(key(p, frame))) || []),
                        face,
                      ]);
                    change({ t: [...p.t, face], pairs: [...p.pairs, 0] });
                  }
                  err("");
                  setPanel("");
                }}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
