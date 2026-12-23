// Fanen Runder: legg inn slag for slag, se strokes gained per runde og samlet. Alt lagres på enheten.
import { LIES, GROUPS, expected, gained, strokes, summary, average, against, number, meters, exportRounds, parseRounds } from "./sg.js";
import { shareFile } from "./share.js";
import { openTopic } from "./technique-view.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const day = (d) => new Date(`${d}T12:00`).toLocaleDateString("nb-NO", { day: "numeric", month: "short", year: "numeric" });
const dist = (m) => `${String(m).replace(".", ",")} m`;
let rounds = [], open = null, at = 0, lie = "";

// ---------- Lagring ----------
let opening = null;
const db = () => (opening ??= new Promise((resolve, reject) => {
  const r = indexedDB.open("golfsving-rounds", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("rounds", { keyPath: "id" });
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => { opening = null; reject(r.error); };
}));
async function store(mode, fn) {
  const tx = (await db()).transaction("rounds", mode), req = fn(tx.objectStore("rounds"));
  return new Promise((resolve, reject) => { tx.oncomplete = () => resolve(req?.result); tx.onerror = tx.onabort = () => reject(tx.error); });
}
const say = (text) => { $("roundStatus").textContent = text; $("roundStatus").hidden = !text; if (text) $("roundStatus").scrollIntoView({ block: "center" }); };
async function save() {
  try { await store("readwrite", (s) => s.put(open)); say(""); } catch { say("Runden kunne ikke lagres på enheten. Sjekk at det er ledig plass, og at du ikke bruker privat nettlesing."); }
}
const sort = () => rounds.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

// ---------- Oversikt ----------
function bars(groups) {
  const top = Math.max(2, ...Object.values(groups).map(Math.abs));
  return el("table", { className: "sg" }, el("tbody", {}, ...Object.entries(GROUPS).map(([g, name]) => {
    const bar = el("i"), v = groups[g];
    bar.style.width = `${(50 * Math.abs(v)) / top}%`; bar.style[v < 0 ? "right" : "left"] = "50%";
    return el("tr", {}, el("th", { scope: "row", textContent: name }), el("td", { className: "bar" }, el("div", {}, bar)), el("td", { textContent: number(v) }));
  })));
}
const result = (s) => { const d = s.score - s.par; return `${s.score} slag (${d > 0 ? `+${d}` : d < 0 ? `−${-d}` : "par"})`; };

function overview() {
  $("roundList").hidden = !!open; $("roundEdit").hidden = !open;
  if (open) return;
  const played = rounds.filter((r) => r.holes.some((h) => h.done)), recent = played.slice(-10), avg = average(recent);
  $("roundsEmpty").hidden = rounds.length > 0;
  $("roundExport").hidden = !rounds.length;
  $("sgAll").hidden = !avg;
  if (avg) {
    $("sgAllHead").textContent = `${number(avg.total)} per 18 hull`;
    $("sgAllNote").textContent = `Mot en gjennomsnittlig PGA Tour-spiller, fra ${recent.length === 1 ? "én runde" : `de siste ${recent.length} rundene`} (${avg.holes} hull). Minus betyr tapte slag, og det gjør nesten alle amatører.`;
    $("sgAllBars").replaceChildren(bars(avg.groups));
    level(avg);
  }
  const courses = [...new Set(rounds.map((r) => r.course).filter(Boolean))];
  $("courses").replaceChildren(...courses.map((c) => el("option", { value: c })));
  $("rounds").replaceChildren(...[...rounds].reverse().map((r) => {
    const s = summary(r), left = r.holes.length - s.holes;
    return el("li", {}, el("button", { className: "round", onclick: () => edit(r, left ? Math.max(0, r.holes.findIndex((h) => !h.done)) : -1) },
      el("strong", { textContent: r.course || "Uten banenavn" }), el("small", { textContent: `${day(r.date)} · ${s.holes ? result(s) : "ikke startet"}${left && s.holes ? ` · ${s.holes} av ${r.holes.length} hull` : ""}` })),
      el("span", { className: "sum", textContent: s.holes ? number(s.total) : "" }));
  }));
}

const PART = { long: "Langt spill (over 91 m)", short: "Nærspill (under 91 m)", putt: "Putting" };
function level(avg) {
  const c = against(avg), enough = avg.holes >= 54;
  $("sgLevel").hidden = !c;
  if (!c) return;
  $("levelRows").replaceChildren(...Object.entries(c).map(([k, x]) => el("tr", {}, el("th", { scope: "row", textContent: PART[k] }), ...[x.mine, x.usual, x.diff].map((v) => el("td", { textContent: number(v) })))));
  const [worst, x] = Object.entries(c).sort((a, b) => a[1].diff - b[1].diff)[0];
  $("levelText").textContent = !enough ? `Legg inn ${54 - avg.holes} hull til før du stoler på dette. Få hull gir store utslag.`
    : x.diff > -1 ? "Tapet ditt fordeler seg omtrent som hos andre på ditt nivå. Ingen del skiller seg tydelig ut."
    : `Mest å hente: ${PART[worst].split(" (")[0].toLowerCase()}. Der taper du ${number(-x.diff).slice(1)} slag mer per runde enn det som er vanlig på ditt nivå.`;
  const topic = { short: "chipping", putt: "putting" }[worst];
  $("levelTip").hidden = !(enough && x.diff <= -1 && topic);
  $("levelTip").onclick = () => openTopic(topic);
}

// ---------- Ny runde ----------
$("roundForm").onsubmit = async (e) => {
  e.preventDefault();
  const course = $("course").value.trim(), n = Number($("holeCount").value);
  const before = rounds.filter((r) => course && r.course.toLowerCase() === course.toLowerCase());
  const known = (i) => before.findLast((r) => r.holes[i]?.length)?.holes[i]; // siste runde der hullet har lengde
  open = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, date: $("roundDate").value || today(), course: before.at(-1)?.course || course,
    holes: Array.from({ length: n }, (_, i) => { const h = known(i); return { par: h?.par || 4, length: h?.length || null, shots: h ? [{ lie: "tee", dist: h.length, pen: 0 }] : [], done: false }; }) };
  rounds.push(open); sort();
  navigator.storage?.persist?.().catch(() => {});
  await save(); edit(open, 0);
};
const today = () => new Date().toLocaleDateString("sv-SE"); // ÅÅÅÅ-MM-DD i lokal tid

// ---------- Hull for hull. at = -1 viser resultatet ----------
function edit(round, hole) { open = round; at = hole; lie = ""; overview(); hole < 0 ? showRound() : showHole(); window.scrollTo(0, 0); }
const from = (s) => `${LIES[s.lie]} ${dist(s.dist)}`;

function pills() {
  $("holes").replaceChildren(...open.holes.map((h, i) => {
    const b = el("button", { textContent: i + 1, className: h.done ? "done" : "", onclick: () => edit(open, i) });
    b.setAttribute("aria-label", `Hull ${i + 1}${h.done ? ", ferdig" : ""}`);
    if (i === at) b.setAttribute("aria-current", "true");
    return b;
  }));
  $("roundName").textContent = `${open.course || "Uten banenavn"}, ${day(open.date)}`;
}
function showHole() {
  const h = open.holes[at], last = h.shots.at(-1);
  pills();
  $("roundResult").hidden = true; $("hole").hidden = false;
  $("holeHead").textContent = `Hull ${at + 1}`;
  $("holePar").value = h.par; $("holeLength").value = h.length ? String(h.length).replace(".", ",") : "";
  $("holePar").disabled = $("holeLength").disabled = h.shots.length > 1 || h.done;
  $("shots").replaceChildren(...h.shots.map((s, i) => {
    const v = gained(h, i), b = h.shots[i + 1];
    return el("li", {}, el("span", {}, from(s), el("small", { textContent: b ? `til ${from(b).toLowerCase()}${s.pen ? ", ett straffeslag" : ""}` : h.done ? "i hull" : "Hvor havnet ballen?" })),
      el("span", { className: "sum", textContent: v === null ? "" : number(v) }));
  }));
  $("next").hidden = !h.shots.length || h.done;
  $("undo").hidden = !h.done && h.shots.length < 2;
  $("holeDone").hidden = !h.done;
  if (h.done) {
    const total = h.shots.reduce((n, _, i) => n + gained(h, i), 0);
    $("holeSum").textContent = `${strokes(h)} slag på par ${h.par}. Strokes gained: ${number(total)}.`;
    $("nextHole").textContent = open.holes.some((x) => !x.done) ? "Neste hull" : "Se resultatet";
  }
  for (const b of $("lies").children) b.setAttribute("aria-pressed", b.dataset.lie === lie);
  $("left").value = ""; $("penalty").checked = false; $("shotError").hidden = true;
  $("leftLabel").textContent = lie === "green" ? "Meter igjen til hullet (desimaler går fint)" : "Meter igjen til hullet";
  $("again").textContent = last ? `Slå om igjen fra ${LIES[last.lie].toLowerCase()} (+1 straffe)` : "";
}
function error(text) { $("shotError").textContent = text; $("shotError").hidden = false; }
async function change() { await save(); showHole(); }

function start() { // lengden på hullet er første utgangspunkt
  const h = open.holes[at], m = meters($("holeLength").value);
  h.par = Number($("holePar").value);
  h.length = m;
  if (!h.done && h.shots.length < 2) h.shots = m ? [{ lie: "tee", dist: m, pen: 0 }] : [];
  change();
}
$("holePar").onchange = start;
$("holeLength").onchange = start;

function setLie(name) { lie = name; const v = $("left").value, p = $("penalty").checked; showHole(); $("left").value = v; $("penalty").checked = p; $("left").focus(); }
$("lies").replaceChildren(...["fairway", "rough", "sand", "green", "recovery"].map((k) => { const b = el("button", { type: "button", textContent: LIES[k], onclick: () => setLie(k) }); b.dataset.lie = k; return b; }));
$("shotForm").onsubmit = (e) => {
  e.preventDefault();
  const h = open.holes[at], m = meters($("left").value);
  if (!lie) return error("Velg hvor ballen ligger.");
  if (!m) return error("Skriv hvor mange meter det er igjen til hullet.");
  if (lie === "green" && m > 60) return error("Så lange putter finnes knapt. Sjekk tallet, eller velg et annet underlag.");
  h.shots.at(-1).pen = $("penalty").checked ? 1 : 0;
  h.shots.push({ lie, dist: m, pen: 0 });
  if (lie !== "green") lie = "";
  change();
};
$("holed").onclick = () => { const h = open.holes[at]; h.shots.at(-1).pen = 0; h.done = true; lie = ""; change(); };
$("again").onclick = () => { const h = open.holes[at], s = h.shots.at(-1); s.pen = 1; h.shots.push({ lie: s.lie, dist: s.dist, pen: 0 }); change(); };
$("undo").onclick = () => {
  const h = open.holes[at];
  if (h.done) h.done = false; else { h.shots.pop(); h.shots.at(-1).pen = 0; }
  lie = h.shots.at(-1).lie === "green" ? "green" : "";
  change();
};
$("nextHole").onclick = () => {
  const after = open.holes.findIndex((h, i) => i > at && !h.done), any = open.holes.findIndex((h) => !h.done);
  edit(open, after >= 0 ? after : any);
};

function showRound() {
  const s = summary(open);
  pills();
  $("hole").hidden = true; $("roundResult").hidden = false;
  $("resultNone").hidden = s.holes > 0; $("resultBody").hidden = !s.holes;
  if (!s.holes) return;
  $("resultHead").textContent = `${result(s)}. Strokes gained: ${number(s.total)}`;
  $("resultBars").replaceChildren(bars(s.groups));
  const facts = [["Hull spilt", s.holes], ["Fairway truffet", `${s.fairways} av ${s.fairwayHoles}`], ["Green på regulert antall slag", `${s.greens} av ${s.holes}`], ["Putter", s.putts], ["Treputter eller flere", s.threePutts], ["Straffeslag", s.penalties]];
  $("resultFacts").replaceChildren(...facts.map(([k, v]) => el("tr", {}, el("th", { scope: "row", textContent: k }), el("td", { textContent: v }))));
  const list = (shots) => shots.map((x) => el("li", {}, el("span", {}, `${GROUPS[x.group]}, ${from(x).toLowerCase()}`, el("small", { textContent: `Hull ${x.hole}, slag ${x.shot}${x.pen ? ", straffeslag" : ""}` })), el("span", { className: "sum", textContent: number(x.value) })));
  const by = [...s.shots].sort((a, b) => a.value - b.value);
  $("worst").replaceChildren(...list(by.filter((x) => x.value < -0.3).slice(0, 3)));
  $("best").replaceChildren(...list(by.filter((x) => x.value > 0.1).slice(-3).reverse()));
  $("worstBox").hidden = !$("worst").children.length; $("bestBox").hidden = !$("best").children.length;
}
$("showResult").onclick = () => edit(open, -1);
$("roundBack").onclick = () => { open = null; overview(); window.scrollTo(0, 0); };
$("roundDelete").onclick = async () => {
  if (!confirm(`Slette runden fra ${day(open.date)}? Det kan ikke angres.`)) return;
  try { await store("readwrite", (s) => s.delete(open.id)); } catch { return say("Runden kunne ikke slettes."); }
  rounds = rounds.filter((r) => r !== open); open = null; overview();
};

$("roundExport").onclick = () => shareFile(`golfrunder-${today()}.json`, exportRounds(rounds));
$("roundImport").onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const got = parseRounds(await file.text()), have = new Set(rounds.map((r) => r.id)), fresh = got.filter((r) => !have.has(r.id));
    await store("readwrite", (s) => { for (const r of fresh) s.put(r); });
    rounds.push(...fresh); sort(); overview();
    say(`La til ${fresh.length} ${fresh.length === 1 ? "runde" : "runder"}.`);
  } catch (err) { say(err.message === "format" ? "Filen er ikke en gyldig eksport av runder." : "Kunne ikke lagre rundene fra filen."); }
  e.target.value = "";
};

$("roundDate").value = today();
(async () => { try { rounds = await store("readonly", (s) => s.getAll()); sort(); } catch { say("Kunne ikke åpne lagrede runder på denne enheten."); } overview(); })();
