// Visning av lagrede svinger: skjema, liste, sammenligning, graf, eksport og import.
import { PHASES, PHASE_NAMES, ZONES, drillFor, format } from "./analysis.js";
import { evaluate, NEED } from "./goal.js";
import { allSwings, putSwing, putMany, deleteSwing, compare, series, exportText, parseImport } from "./history.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const day = (d) => new Date(d).toLocaleString("nb-NO", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const VIEW = { front: "Forfra", back: "Bakfra" };
let swings = [], picked = [], current = null, view = null;
let goal = readGoal();

function readGoal() {
  try {
    const g = JSON.parse(localStorage.getItem("golfsving-goal"));
    return g && ZONES[g.key] && VIEW[g.view] && typeof g.start === "string" ? g : null;
  } catch { return null; }
}

const say = (text) => { $("historyStatus").textContent = text; $("historyStatus").hidden = !text; };

// Samme video og utsnitt oppdaterer den lagrede svingen i stedet for å lage en ny.
export async function saveSwing({ key, ...result }) {
  try {
    swings = await allSwings();
    const old = swings.find((s) => s.key === key);
    current = { id: old?.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, key, date: old?.date || new Date().toISOString(),
      club: old?.club ?? swings.at(-1)?.club ?? "", note: old?.note || "", ...result };
    await putSwing(current);
    navigator.storage?.persist?.().catch(() => {});
    $("club").value = current.club; $("note").value = current.note;
    $("saved").hidden = false; $("notSaved").hidden = true;
    view = current.view;
  } catch (e) {
    console.error(e);
    current = null; $("saved").hidden = true; $("notSaved").hidden = false;
    $("notSaved").textContent = "Svingen kunne ikke lagres på enheten. Sjekk at det er ledig plass, og at du ikke bruker privat nettlesing.";
  }
  await refresh();
  return current?.id;
}
export function notSaved(text) {
  current = null; $("goalNow").hidden = true; $("saved").hidden = true; $("notSaved").hidden = !text; $("notSaved").textContent = text;
}

export async function refresh() {
  try { swings = await allSwings(); } catch { swings = []; }
  picked = picked.filter((id) => swings.some((s) => s.id === id));
  $("history").hidden = false;
  $("historyEmpty").hidden = swings.length > 0;
  $("export").hidden = !swings.length;
  list(); comparison(); trend(); showGoal();
}

function list() {
  $("swings").replaceChildren(...[...swings].reverse().map((s) => {
    const box = el("input", { type: "checkbox", checked: picked.includes(s.id), onchange: () => {
      picked = box.checked ? [...picked, s.id].slice(-2) : picked.filter((id) => id !== s.id);
      list(); comparison();
      if (picked.length === 2) $("compare").scrollIntoView({ behavior: "smooth" });
    } });
    const name = s.club || "Uten kølle";
    const remove = el("button", { textContent: "Slett", onclick: async () => {
      if (!confirm(`Slette svingen fra ${day(s.date)}? Det kan ikke angres.`)) return;
      await deleteSwing(s.id);
      if (current?.id === s.id) notSaved("");
      refresh();
    } });
    remove.setAttribute("aria-label", `Slett svingen fra ${day(s.date)}`);
    return el("li", {}, el("label", {}, box, el("img", { src: s.shots.top, alt: "" }),
      el("span", {}, el("strong", { textContent: name }), el("small", { textContent: `${day(s.date)} · ${VIEW[s.view]}` }),
        ...(s.note ? [el("small", { textContent: s.note })] : []))), remove);
  }));
}

function comparison() {
  const [a, b] = swings.filter((s) => picked.includes(s.id));
  $("compare").hidden = !b;
  $("compareHint").hidden = !!b || swings.length < 2;
  if (!b) return;
  const head = (s) => `${s.club || "Uten kølle"}, ${day(s.date)}`;
  $("compareWarn").hidden = a.view === b.view;
  $("compareShots").replaceChildren(...PHASES.map((p) => el("figure", {},
    el("figcaption", { textContent: PHASE_NAMES[p] }),
    el("img", { src: a.shots[p], alt: `${PHASE_NAMES[p]}, første sving` }), el("img", { src: b.shots[p], alt: `${PHASE_NAMES[p]}, siste sving` }))));
  $("compareNames").textContent = `Til venstre: ${head(a)}. Til høyre: ${head(b)}.`;
  const same = a.view === b.view ? compare(a, b) : [];
  $("compareTable").hidden = !same.length;
  $("compareRows").replaceChildren(...same.map((r) => el("tr", {}, el("th", { scope: "row", textContent: r.label }),
    el("td", { textContent: r.a }), el("td", { textContent: r.b }), el("td", { textContent: r.change }))));
}

// ---------- Treningsmål ----------
export function setGoal(key, forView, club = current?.club || "") {
  if (goal && !confirm("Du har allerede et treningsmål. Vil du bytte?")) return;
  // Svingen du ser på nå, hører til utgangspunktet. Målet gjelder svinger etter den.
  goal = { key, view: forView, club, start: new Date().toISOString() };
  storeGoal();
  $("goal").scrollIntoView({ behavior: "smooth", block: "center" });
}
function storeGoal() {
  try { goal ? localStorage.setItem("golfsving-goal", JSON.stringify(goal)) : localStorage.removeItem("golfsving-goal"); } catch { say("Målet kunne ikke lagres på enheten."); }
  showGoal();
  if (!$("trend").hidden) { if (goal) { view = goal.view; } trend(goal?.key); }
}

function showGoal() {
  $("goal").hidden = !goal;
  $("goalNow").hidden = true;
  const last = swings.at(-1);
  $("goalNew").hidden = !!goal || !last;
  if (!goal) {
    if (!last) return;
    const keep = [$("goalMetric").value, $("goalClub").value];
    const options = Object.entries(last.metrics).filter(([k]) => ZONES[k]);
    $("goalMetric").replaceChildren(...options.map(([k, m]) => el("option", { value: k, textContent: m.label, selected: k === keep[0] })));
    const clubs = [...new Set(swings.map((s) => s.club).filter(Boolean))];
    $("goalClub").replaceChildren(el("option", { value: "", textContent: "Alle køller" }), ...clubs.map((c) => el("option", { value: c, textContent: c, selected: c === (keep[1] || last.club) })));
    return;
  }
  const r = evaluate(swings, goal), sample = r.metric || swings.findLast((s) => s.metrics[goal.key])?.metrics[goal.key];
  const text = (v) => format({ ...sample, value: v, unsure: false });
  $("goalTitle").textContent = `Treningsmål: ${sample?.label || "venter på svinger"}`;
  $("goalDrill").textContent = `Øvelse: ${drillFor(goal.key, r.base ?? sample?.value ?? 0)}`;
  const where = `${VIEW[goal.view]}, ${goal.club || "alle køller"}`;
  if (!r.ready) {
    $("goalState").textContent = `Analyser ${r.missing} ${r.missing === 1 ? "sving" : "svinger"} til, så appen kjenner utgangspunktet ditt.`;
    $("goalFacts").textContent = where;
    return;
  }
  const left = NEED - r.recent;
  $("goalState").textContent = r.overall === null ? `Utgangspunktet er klart. Analyser ${left} ${left === 1 ? "ny sving" : "nye svinger"} for å se om noe har endret seg.`
    : r.overall === "better" ? `Tydelig bedre enn utgangspunktet.${r.inside ? " Du er nå innenfor målet." : " Fortsett med samme øvelse."}`
    : r.overall === "worse" ? "Tydelig lenger unna målet enn før. Ta det roligere, og sjekk at skjelettet og posisjonene stemmer."
    : `Ingen sikker endring ennå. Forskjellen kan være vanlig variasjon.${r.startedInside ? " Du var innenfor målet fra start, så en annen måling gir kanskje mer." : ""}`;
  $("goalFacts").textContent = `${where}. Utgangspunkt: ${text(r.base)} fra ${r.count} svinger.${r.now === null ? "" : ` Nå: ${text(r.now)} fra ${r.recent === 1 ? "siste sving" : `de siste ${r.recent}`}.`} En enkelt sving varierer normalt med ±${format({ ...sample, value: r.margin, signed: false, unsure: false }).replace(":1", "")}.`;
  const v = current && r.each[current.id];
  if (v) {
    $("goalNow").textContent = `Treningsmål, ${sample.label.toLowerCase()}: ${format(current.metrics[goal.key])}. ` +
      { better: "Tydelig bedre enn utgangspunktet.", worse: "Tydelig lenger unna målet enn utgangspunktet.", same: "Innenfor din vanlige variasjon." }[v];
    $("goalNow").hidden = false;
  }
}

// ---------- Graf: én måling, én linje ----------
const NS = "http://www.w3.org/2000/svg";
const svg = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); return n; };

function trend(choose) {
  const views = ["front", "back"].filter((v) => swings.filter((s) => s.view === v).length >= 2);
  $("trend").hidden = !views.length;
  if (!views.length) return;
  if (!views.includes(view)) view = views[0];
  $("trendView").replaceChildren(...views.map((v) => el("option", { value: v, textContent: VIEW[v], selected: v === view })));
  $("trendView").parentElement.hidden = views.length < 2;
  const metrics = swings.findLast((s) => s.view === view).metrics, before = choose || $("trendMetric").value || (goal?.view === view ? goal.key : "");
  $("trendMetric").replaceChildren(...Object.entries(metrics).map(([k, m]) => el("option", { value: k, textContent: m.label, selected: k === before })));
  plot();
}

function plot() {
  const key = $("trendMetric").value, pts = series(swings, view, key);
  const label = $("trendMetric").selectedOptions[0].textContent;
  $("tip").hidden = true;
  $("chart").replaceChildren();
  $("trendRows").replaceChildren(...[...pts].reverse().map((p) => el("tr", {}, el("th", { scope: "row", textContent: `${day(p.date)}${p.club ? ` · ${p.club}` : ""}` }), el("td", { textContent: p.text }))));
  $("trendNote").textContent = pts.length < 2 ? "For få sikre målinger til å vise en utvikling." : "Hvert punkt er én sving, i rekkefølgen du analyserte dem. Små hopp er normalt.";
  if (pts.length < 2) return;
  const W = $("chart").clientWidth || 340, H = 200, L = 40, R = 16, T = 14, B = 26;
  const vals = pts.map((p) => p.value);
  const g = goal?.key === key && goal.view === view ? evaluate(swings, goal) : null, band = g?.ready ? g.band : null;
  let lo = Math.min(...vals, ...(band || [])), hi = Math.max(...vals, ...(band || []));
  if (band) $("trendNote").textContent += " Det grå feltet er din vanlige variasjon ved utgangspunktet for treningsmålet.";
  const least = key === "tempo" ? 1 : 10; // unngå at bittesmå forskjeller ser store ut
  if (hi - lo < least) { const m = (hi + lo) / 2; lo = m - least / 2; hi = m + least / 2; }
  const raw = (hi - lo) / 3, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map((f) => f * mag).find((s) => s >= raw);
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
  const x = (i) => L + ((W - L - R) * i) / (pts.length - 1), y = (v) => T + ((H - T - B) * (hi - v)) / (hi - lo);
  const root = svg("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img", "aria-label": `${label}: fra ${pts[0].text} til ${pts.at(-1).text} over ${pts.length} svinger` });
  if (band) root.append(svg("rect", { x: L, width: W - L - R, y: y(band[1]), height: y(band[0]) - y(band[1]), class: "band" }));
  for (let v = lo; v <= hi + step / 2; v += step) {
    root.append(svg("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), class: "grid" }));
    const t = svg("text", { x: L - 8, y: y(v) + 4, "text-anchor": "end" }); t.textContent = v.toFixed(step < 1 ? 1 : 0).replace(".", ",").replace("-", "−"); root.append(t);
  }
  const short = (d) => new Date(d).toLocaleDateString("nb-NO", { day: "numeric", month: "short" });
  for (const [i, a] of [[0, "start"], [pts.length - 1, "end"]]) {
    const t = svg("text", { x: x(i), y: H - 6, "text-anchor": a }); t.textContent = short(pts[i].date); root.append(t);
  }
  const cross = svg("line", { y1: T, y2: H - B, class: "cross", visibility: "hidden" });
  root.append(cross, svg("polyline", { points: pts.map((p, i) => `${x(i)},${y(p.value)}`).join(" "), class: "line" }));
  const dots = pts.map((p, i) => svg("circle", { cx: x(i), cy: y(p.value), r: 4.5, class: "dot" }));
  root.append(...dots);
  const show = (i) => {
    cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("visibility", "visible");
    $("tip").replaceChildren(el("strong", { textContent: pts[i].text }), ` ${day(pts[i].date)}${pts[i].club ? ` · ${pts[i].club}` : ""}`);
    $("tip").hidden = false;
  };
  const near = (e) => show(Math.max(0, Math.min(pts.length - 1, Math.round(((e.clientX - root.getBoundingClientRect().left - L) / (W - L - R)) * (pts.length - 1)))));
  root.addEventListener("pointermove", near); root.addEventListener("pointerdown", near);
  let at = pts.length - 1;
  root.setAttribute("tabindex", "0");
  root.addEventListener("focus", () => show(at));
  root.addEventListener("keydown", (e) => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (d) { e.preventDefault(); at = Math.max(0, Math.min(pts.length - 1, at + d)); show(at); }
  });
  $("chart").append(root);
}

// ---------- Eksport og import ----------
async function save() {
  const file = new File([exportText(swings)], `golfsving-${new Date().toISOString().slice(0, 10)}.json`, { type: "application/json" });
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  const a = el("a", { href: URL.createObjectURL(file), download: file.name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export async function importFile(file) {
  try {
    const incoming = parseImport(await file.text()), have = new Set(swings.map((s) => s.id));
    const fresh = incoming.filter((s) => !have.has(s.id)); // overskriv aldri det som allerede ligger her
    await putMany(fresh);
    await refresh();
    say(`La til ${fresh.length} ${fresh.length === 1 ? "sving" : "svinger"}.${incoming.length > fresh.length ? ` ${incoming.length - fresh.length} fantes fra før.` : ""}`);
  } catch (e) {
    say(e.message === "format" ? "Filen er ikke en gyldig eksport fra Golfsving." : "Kunne ikke lagre svingene fra filen.");
  }
}

for (const id of ["club", "note"]) $(id).onchange = async () => {
  if (!current) return;
  current[id] = $(id).value.trim();
  try { await putSwing(current); } catch { say("Endringen ble ikke lagret."); }
  refresh();
};
$("trendMetric").onchange = plot;
$("goalStart").onclick = () => setGoal($("goalMetric").value, swings.at(-1).view, $("goalClub").value);
$("goalEnd").onclick = () => { if (confirm("Avslutte treningsmålet? Svingene dine beholdes.")) { goal = null; storeGoal(); } };
$("trendView").onchange = () => { view = $("trendView").value; trend(); };
$("export").onclick = save;
$("import").onchange = (e) => { if (e.target.files[0]) importFile(e.target.files[0]); e.target.value = ""; };
let width = 0;
new ResizeObserver(() => { const w = $("chart").clientWidth; if (w && w !== width) { width = w; if (!$("trend").hidden) plot(); } }).observe($("chart"));
refresh();
