import { PHASES, PHASE_NAMES, prepare, detectPhases, measure, advise, guessView, format } from "./analysis.js";
import { saveSwing, notSaved, setGoal } from "./history-view.js";
import "./rounds-view.js";

const LIB = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0";
const MODEL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task";
const BONES = [[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28]];

const $ = (id) => document.getElementById(id);
const video = $("video"), overlay = $("overlay");
const picked = (name) => document.querySelector(`input[name=${name}]:checked`).value;
let url = null, frames = [], data = null, phases = null, detector = null, stamp = 0, busy = false, range = [0, 0];
let source = "", missing = new Set(); // hvilken video det er, og posisjoner brukeren må sette selv

function status(text, warn = false) {
  $("status").textContent = text || "";
  $("status").hidden = !text;
  $("status").classList.toggle("warn", warn);
}

// ---------- Video ----------
function once(el, event, ms) {
  return new Promise((resolve, reject) => {
    const done = (fn, v) => { clearTimeout(timer); el.removeEventListener(event, yes); el.removeEventListener("error", no); fn(v); };
    const yes = () => done(resolve), no = () => done(reject, new Error("video"));
    const timer = setTimeout(() => done(reject, new Error("timeout")), ms);
    el.addEventListener(event, yes); el.addEventListener("error", no);
  });
}
async function seek(t) {
  t = Math.max(0, Math.min(video.duration - 0.001, t));
  if (Math.abs(video.currentTime - t) < 1e-4 && video.readyState >= 2 && !video.seeking) return;
  const wait = once(video, "seeked", 8000);
  video.currentTime = t;
  await wait;
}

export async function load(file) {
  if (busy) return;
  video.pause();
  if (url) URL.revokeObjectURL(url);
  frames = []; data = phases = null;
  $("result").hidden = true; $("work").hidden = true; $("analyse").disabled = true;
  source = `${file.name}|${file.size}|${file.lastModified}`; notSaved("");
  $("fileName").textContent = file.name; $("fileHint").textContent = "Klikk for å bytte video";
  url = URL.createObjectURL(file);
  try {
    const meta = once(video, "loadedmetadata", 30000);
    video.src = url;
    video.load();
    await meta;
    if (video.readyState < 2) { // iPhone henter ikke bilder før videoen har vært startet
      const ready = once(video, "loadeddata", 20000);
      video.play().then(() => video.pause()).catch(() => {});
      await ready;
      video.pause();
    }
    if (!Number.isFinite(video.duration)) { // noen webm-filer mangler lengde
      const known = once(video, "durationchange", 5000); video.currentTime = 1e9; await known; await seek(0);
    }
  } catch {
    status("Nettleseren klarte ikke å åpne videoen. Prøv Safari, eller eksporter den som MP4 (H.264).", true);
    return;
  }
  range = [0, video.duration];
  $("scrub").max = video.duration; $("scrub").value = 0;
  $("work").hidden = false; $("tips").hidden = true; $("analyse").disabled = false;
  layout(); showRange(); draw();
  status("");
}

function layout() {
  const r = video.videoWidth / video.videoHeight;
  $("stage").style.aspectRatio = r;
  $("stage").style.width = `min(100%, ${(70 * r).toFixed(1)}vh)`;
  overlay.width = video.videoWidth; overlay.height = video.videoHeight;
}
const sec = (t) => t.toFixed(2).replace(".", ",") + " s";
function showRange() {
  const all = range[0] === 0 && range[1] === video.duration;
  $("range").textContent = all ? "Hele videoen analyseres" : `Analyserer ${sec(range[0])} til ${sec(range[1])}`;
}

// ---------- Kroppsgjenkjenning ----------
export function setDetector(fn) { detector = fn; } // brukes av testen
async function getDetector() {
  if (detector) return detector;
  status("Henter kroppsmodellen (første gang tar det litt tid) …");
  const { FilesetResolver, PoseLandmarker } = await import(`${LIB}/vision_bundle.mjs`);
  const files = await FilesetResolver.forVisionTasks(`${LIB}/wasm`);
  const make = (delegate) => PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: "VIDEO", numPoses: 1,
  });
  const pose = await make("GPU").catch(() => make("CPU"));
  detector = (canvas) => {
    stamp += 33;
    const r = pose.detectForVideo(canvas, stamp);
    return { lm: r.landmarks[0] || null, world: r.worldLandmarks[0] || null };
  };
  return detector;
}

const work = document.createElement("canvas"), tiny = document.createElement("canvas");
tiny.width = tiny.height = 48;
async function sample(from, to, count, onProgress) {
  const detect = await getDetector();
  const scale = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight));
  work.width = Math.round(video.videoWidth * scale); work.height = Math.round(video.videoHeight * scale);
  const ctx = work.getContext("2d"), small = tiny.getContext("2d", { willReadFrequently: true });
  const out = []; let last = null;
  for (let i = 0; i <= count; i++) {
    const t = from + ((to - from) * i) / count;
    await seek(t);
    ctx.drawImage(video, 0, 0, work.width, work.height);
    small.drawImage(work, 0, 0, 48, 48);
    const px = small.getImageData(0, 0, 48, 48).data;
    onProgress(i / count);
    if (last && px.every((v, k) => v === last[k])) continue; // samme videobilde som sist
    last = px;
    out.push({ t, ...detect(work) });
  }
  return out;
}

export async function analyse() {
  if (busy) return;
  busy = true;
  video.pause();
  const awake = await navigator.wakeLock?.request("screen").catch(() => null); // hold skjermen på
  for (const id of ["analyse", "file", "play", "prev", "next", "scrub", "setFrom", "setTo"]) $(id).disabled = true;
  $("result").hidden = true; $("progress").hidden = false; $("progress").value = 0;
  frames = []; data = phases = null; missing = new Set(); notSaved("");
  const aspect = video.videoWidth / video.videoHeight;
  try {
    await getDetector();
    let [from, to] = range;
    const show = (a, b, text) => (p) => { $("progress").value = a + (b - a) * p; status(text); };
    const n = Math.round(Math.max(40, Math.min(240, (to - from) / 0.08)));
    const rough = await sample(from, to, n, show(0, 0.35, "Leter etter svingen …"));
    const rd = prepare(rough, aspect), rp = detectPhases(rd);
    if (!rd) throw new Error("person");
    if (rp) { // se nøyere på selve svingen
      const s = rd.t[rp.address], e = rd.t[rp.finish], pad = Math.max(0.25, 0.25 * (rd.t[rp.top] - s));
      [from, to] = [Math.max(from, s - pad), Math.min(to, e + pad)];
    }
    const m = Math.round(Math.max(60, Math.min(360, (to - from) * 120)));
    frames = await sample(from, to, m, show(0.35, 1, "Måler svingen …"));
    data = prepare(frames, aspect);
    if (!data || frames.length < 8) throw new Error("person");
    phases = detectPhases(data);
    let warn = "";
    if (!phases) {
      missing = new Set(PHASES);
      const k = (f) => Math.round(f * (frames.length - 1));
      phases = { address: k(0.05), top: k(0.4), impact: k(0.6), finish: k(0.95) };
      warn = "Fant ikke en tydelig sving. Sett de fire posisjonene selv, eller avgrens videoen og prøv igjen.";
    } else if (data.detected < 0.8) {
      warn = "Kroppen var vanskelig å se i deler av videoen, så målingene er usikre.";
    }
    await results(warn);
  } catch (e) {
    console.error(e);
    status(e.message === "person" ? "Fant ingen person i videoen. Sjekk at hele kroppen er synlig og at lyset er godt."
      : e.message === "timeout" || e.message === "video" ? "Videoen stoppet opp under analysen. Prøv en kortere video."
      : "Analysen feilet. Første gang trengs internett for å hente kroppsmodellen. Prøv igjen.", true);
  } finally {
    busy = false;
    awake?.release();
    $("progress").hidden = true;
    for (const id of ["analyse", "file", "play", "prev", "next", "scrub", "setFrom", "setTo"]) $(id).disabled = false;
    draw();
  }
  if (phases && matchMedia("(max-width: 820px)").matches) $("result").scrollIntoView({ behavior: "smooth" });
}

// ---------- Resultat ----------
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

let queue = Promise.resolve();
function results(warn) { // én om gangen, siden bildene hentes ved å spole i videoen
  const job = queue.then(() => render(warn));
  queue = job.catch(() => {});
  return job;
}
async function render(warn = "") {
  if (!phases) return;
  const view = picked("view"), m = measure(data, phases, { view, hand: picked("hand") });
  const tips = advise(m, view), seen = guessView(data, phases);
  if (!warn && seen && seen !== view) warn = `Dette ser ut som en video filmet ${seen === "front" ? "forfra" : "bakfra"}. Sjekk valget over, ellers blir målingene feil.`;
  const unsure = Object.values(m).filter((x) => x.unsure).length;
  if (!warn && unsure) warn = "Noen målinger ble urimelige og er merket «Usikker». Sjekk at de fire posisjonene stemmer, og at skjelettet følger kroppen.";
  status(warn, true);

  $("advice").replaceChildren(...(tips.length ? tips.map((a) => el("div", { className: "tip" },
    el("h3", { textContent: a.title }), el("p", { textContent: a.why }),
    el("p", {}, el("strong", { textContent: "Øvelse: " }), a.drill),
    el("p", { className: "measure", textContent: `${a.metric.label}: ${format(a.metric)}${a.metric.rough ? " (omtrentlig)" : ""}` }),
    el("button", { textContent: "Sett som treningsmål", onclick: () => setGoal(a.key, view) })))
    : [el("div", { className: "tip" }, el("p", { textContent: (unsure ? "Målingene er for usikre til å gi gode råd. " : "Ingen av målingene skiller seg tydelig ut. ") + "Film flere svinger fra samme sted og se om tallene er like fra gang til gang." }))]));

  $("metrics").replaceChildren(...Object.values(m).map((x) => el("tr", {}, el("th", { scope: "row", textContent: x.label }),
    el("td", {}, format(x), ...(x.rough && !x.unsure ? [el("small", { textContent: "omtrentlig" })] : [])))));

  $("result").hidden = false;
  const cards = [], shots = {};
  for (const k of PHASES) {
    await seek(frames[phases[k]].t);
    const c = el("canvas", { width: 320, height: Math.round((320 * video.videoHeight) / video.videoWidth) });
    c.getContext("2d").drawImage(video, 0, 0, c.width, c.height);
    bones(c.getContext("2d"), frames[phases[k]].lm, c.width, c.height);
    shots[k] = c.toDataURL("image/jpeg", 0.8);
    const shot = el("button", { className: "shot", onclick: () => go(phases[k]) }, c);
    shot.setAttribute("aria-label", `Vis ${PHASE_NAMES[k].toLowerCase()} i videoen`);
    cards.push(el("div", { className: "phase" }, shot, el("strong", { textContent: PHASE_NAMES[k] }),
      el("button", { textContent: "Bruk bildet i videoen", onclick: () => setPhase(k) })));
  }
  $("phases").replaceChildren(...cards);
  await go(phases.top);
  if (missing.size) notSaved("Svingen lagres når du har satt alle fire posisjonene.");
  else await saveSwing({ key: `${source}|${range.map((t) => t.toFixed(2))}`, view, hand: picked("hand"), metrics: m, shots });
}

async function setPhase(k) {
  if (busy) return;
  const next = { ...phases, [k]: nearest(video.currentTime) };
  if (!PHASES.every((p, i) => !i || next[PHASES[i - 1]] < next[p])) {
    status("Posisjonene må komme i rekkefølge: oppstilling, toppen, treff, avslutning.", true);
    return;
  }
  video.pause();
  phases = next; missing.delete(k);
  await results();
  await go(phases[k]);
}

// ---------- Avspilling ----------
function nearest(t) {
  let b = 0;
  for (let i = 1; i < frames.length; i++) if (Math.abs(frames[i].t - t) < Math.abs(frames[b].t - t)) b = i;
  return b;
}
async function go(i) { video.pause(); await seek(frames[i].t); draw(); }

function bones(ctx, lm, w, h) {
  if (!lm) return;
  ctx.lineWidth = Math.max(2, h / 220); ctx.lineCap = "round"; ctx.strokeStyle = "#ffd60a"; ctx.fillStyle = "#fff";
  for (const [a, b] of BONES) { ctx.beginPath(); ctx.moveTo(lm[a].x * w, lm[a].y * h); ctx.lineTo(lm[b].x * w, lm[b].y * h); ctx.stroke(); }
  for (const k of new Set(BONES.flat())) { ctx.beginPath(); ctx.arc(lm[k].x * w, lm[k].y * h, ctx.lineWidth * 1.1, 0, 7); ctx.fill(); }
}
function draw() {
  const ctx = overlay.getContext("2d");
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  $("scrub").value = video.currentTime;
  if (busy || !frames.length || !$("skeleton").checked) return;
  const f = frames[nearest(video.currentTime)];
  if (Math.abs(f.t - video.currentTime) < 0.12) bones(ctx, f.lm, overlay.width, overlay.height);
}
function tick() { draw(); if (!video.paused) requestAnimationFrame(tick); }
function step(d) {
  video.pause();
  if (!frames.length) return seek(video.currentTime + d / 30).then(draw);
  const i = nearest(video.currentTime), f = frames[i + d];
  const inside = video.currentTime >= frames[0].t - 0.05 && video.currentTime <= frames.at(-1).t + 0.05;
  return (inside && f ? seek(f.t) : seek(video.currentTime + d / 30)).then(draw);
}

$("file").onchange = (e) => e.target.files[0] && load(e.target.files[0]);
$("drop").ondragover = (e) => { e.preventDefault(); $("drop").classList.add("over"); };
$("drop").ondragleave = () => $("drop").classList.remove("over");
$("drop").ondrop = (e) => { e.preventDefault(); $("drop").classList.remove("over"); if (e.dataTransfer.files[0]) load(e.dataTransfer.files[0]); };
$("analyse").onclick = analyse;
$("play").onclick = () => (video.paused ? video.play() : video.pause());
video.onplay = () => { $("play").textContent = "Pause"; tick(); };
video.onpause = () => { $("play").textContent = "Spill av"; };
video.onseeked = draw;
$("prev").onclick = () => step(-1);
$("next").onclick = () => step(1);
$("scrub").oninput = () => { video.pause(); video.currentTime = Number($("scrub").value); };
$("rate").onchange = () => { video.playbackRate = Number($("rate").value); };
$("skeleton").onchange = draw;
$("setFrom").onclick = () => { range = [video.currentTime, range[1] > video.currentTime + 0.3 ? range[1] : video.duration]; showRange(); };
$("setTo").onclick = () => { range = [range[0] < video.currentTime - 0.3 ? range[0] : 0, video.currentTime || video.duration]; showRange(); };
for (const r of document.querySelectorAll("fieldset input")) r.onchange = () => { if (data && phases && !busy) results(); };

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
// Rydder etter Claude-chatten som var her tidligere: nøkkel og samtale skal ikke bli liggende.
try { localStorage.removeItem("golfsving-claude-key"); indexedDB.deleteDatabase("golfsving-chat"); } catch { /* ingenting å rydde */ }
