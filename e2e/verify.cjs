/* Shiftface E2E verification
 * 1. Home page mounts with zero console errors (sample assets present)
 * 2. Image mode: upload source + target → MediaPipe wasm/model face detection
 * 3. Image swap → result + Download
 * 4. Job progress rows persisted to PostgreSQL (verified via /api/jobs)
 * 5. Video mode: sample clip → frame analysis → H.264 swap render → result video
 */
const { chromium: pw } = require("playwright");
const spx = require("@sparticuz/chromium").default;
const path = require("path");

const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";
const SRC = process.env.SRC_IMG || "public/face0.jpg";
const TGT = process.env.TGT_IMG || "public/scene2.jpg";

(async () => {
  const errors = [];
  const consoleErrors = [];
  const jobIds = new Set();

  const exe = await spx.executablePath();
  const { inflate } = require("@sparticuz/chromium");
  const bin = path.join(path.dirname(require.resolve("@sparticuz/chromium")), "..", "bin");
  const libDir = await inflate(path.join(bin, "al2023.tar.br"));
  process.env.LD_LIBRARY_PATH = [path.join(libDir, "lib"), process.env.LD_LIBRARY_PATH]
    .filter(Boolean)
    .join(":");
  process.env.FONTCONFIG_PATH ??= "/tmp/fonts";
  console.log("LD_LIBRARY_PATH:", process.env.LD_LIBRARY_PATH);

  const browser = await pw.launch({ executablePath: exe, args: spx.args, headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().startsWith("INFO:"))
      consoleErrors.push(m.text());
  });
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/api/jobs")) {
      try { jobIds.add(JSON.parse(r.postData()).id); } catch {}
    }
  });

  const step = async (name, fn) => {
    const t = Date.now();
    await fn();
    console.log(`PASS ${name} (${Date.now() - t}ms)`);
  };

  await step("1. load home page", async () => {
    await page.goto(BASE, { waitUntil: "networkidle", timeout: 60000 });
    await page.waitForSelector("h1:text('Face Swap')", { timeout: 30000 });
    // every sample thumbnail must resolve (no broken assets)
    const bad = await page.evaluate(() =>
      [...document.querySelectorAll(".samples img")].filter((i) => !i.complete || i.naturalWidth === 0).length,
    );
    if (bad) throw new Error(`${bad} sample thumbnails failed to load`);
  });

  const inputs = () => page.locator("input[type=file]");

  await step("2. image: upload source face → MediaPipe detect", async () => {
    await inputs().nth(0).setInputFiles(SRC);
    await page.waitForFunction(() => /\d+ faces? detected/.test(document.body.innerText), null, { timeout: 90000 });
  });

  await step("3. image: upload target → MediaPipe detect", async () => {
    await inputs().nth(1).setInputFiles(TGT);
    await page.waitForFunction(() => (document.body.innerText.match(/(\d+) faces? detected/g) || []).length >= 2, null, { timeout: 90000 });
  });

  await step("4. image: Swap faces → result + Download", async () => {
    await page.click("button.primary:has-text('Swap faces')");
    await page.waitForSelector("a:has-text('Download')", { timeout: 120000 });
    await page.waitForSelector("img[alt='Processed']", { timeout: 30000 });
  });

  await step("5. job progress persisted to PostgreSQL", async () => {
    await page.waitForTimeout(1500);
    if (!jobIds.size) throw new Error("no POST /api/jobs seen from the browser");
    for (const id of jobIds) {
      const res = await page.request.get(`${BASE}/api/jobs?id=${id}`);
      const body = await res.json();
      if (!body || body.id !== id) throw new Error(`job ${id} not found in database`);
      console.log(`   job ${id} → ${body.state} frame=${body.frame}/${body.total}`);
    }
  });

  await step("5b. capture image result blob", async () => {
    const fs = require("fs");
    const b64 = await page.evaluate(() =>
      fetch(document.querySelector("img[alt='Processed']").src)
        .then((r) => r.arrayBuffer())
        .then((ab) => {
          const u = new Uint8Array(ab);
          let s = "";
          for (let i = 0; i < u.length; i += 0x8000)
            s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
          return btoa(s);
        }),
    );
    fs.writeFileSync("/tmp/shiftface_result_image.png", Buffer.from(b64, "base64"));
    console.log("   saved /tmp/shiftface_result_image.png", Buffer.from(b64, "base64").length, "bytes");
  });

  await page.screenshot({ path: "/tmp/shiftface_e2e_image.png", fullPage: true });

  await step("6. video: switch to Video mode + sample clip analysis", async () => {
    await page.click(".tabs button:has-text('Video')");
    await page.waitForSelector("button[title^='Use video sample']", { timeout: 30000 });
    await page.click("button[title^='Use video sample']");
    // analysis completes when the timeline has frames
    await page.waitForFunction(
      () => {
        const el = document.querySelector("input[aria-label='Timeline']");
        return el && +el.max > 0;
      },
      null,
      { timeout: 300000 },
    );
    const max = await page.getAttribute("input[aria-label='Timeline']", "max");
    console.log(`   analyzed frames: ${+max + 1}`);
  });

  await step("7. video: Swap faces → rendered video + Download", async () => {
    await page.click("button.primary:has-text('Swap faces')");
    await page.waitForSelector("a:has-text('Download')", { timeout: 300000 });
    // result <video> with a blob src must be present in the preview
    await page.waitForFunction(
      () => [...document.querySelectorAll("video")].some((v) => v.src.startsWith("blob:") && v.readyState >= 1),
      null,
      { timeout: 60000 },
    );
  });

  await page.screenshot({ path: "/tmp/shiftface_e2e_video.png", fullPage: true });

  await step("8. capture video result blob", async () => {
    const fs = require("fs");
    const b64 = await page.evaluate(() => {
      const url = document.querySelector("a[download]").href; // Download anchor → result blob
      return fetch(url)
        .then((r) => r.arrayBuffer())
        .then((ab) => {
          const u = new Uint8Array(ab);
          let s = "";
          for (let i = 0; i < u.length; i += 0x8000)
            s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
          return btoa(s);
        });
    });
    fs.writeFileSync("/tmp/shiftface_result_video.mp4", Buffer.from(b64, "base64"));
    console.log("   saved /tmp/shiftface_result_video.mp4", Buffer.from(b64, "base64").length, "bytes");
  });

  console.log("--- summary ---");
  console.log("pageerrors:", errors.length ? errors : "none");
  console.log("console.errors:", consoleErrors.length ? consoleErrors : "none");
  console.log("jobs posted:", [...jobIds]);
  await browser.close();
  if (errors.length || consoleErrors.length) {
    console.log("E2E FAILED (errors present)");
    process.exit(2);
  }
  console.log("E2E OK — all flows verified");
})().catch((e) => {
  console.error("E2E FAILED:", e);
  process.exit(1);
});
