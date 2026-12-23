// Lagrede svinger. Alt ligger i nettleserens database på enheten (IndexedDB).
import { PHASES, format } from "./analysis.js";

// ---------- Database ----------
let opening = null;
function db() {
  return (opening ??= new Promise((resolve, reject) => {
    const r = indexedDB.open("golfsving", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("swings", { keyPath: "id" });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => { opening = null; reject(r.error); };
  }));
}
async function run(mode, fn) {
  const tx = (await db()).transaction("swings", mode);
  const req = fn(tx.objectStore("swings"));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}
export const allSwings = async () => (await run("readonly", (s) => s.getAll())).sort((a, b) => a.date.localeCompare(b.date));
export const putSwing = (swing) => run("readwrite", (s) => s.put(swing));
export const putMany = (swings) => run("readwrite", (s) => { for (const x of swings) s.put(x); });
export const deleteSwing = (id) => run("readwrite", (s) => s.delete(id));

// ---------- Rene funksjoner (testes uten nettleser) ----------
const usable = (x) => x && !x.unsure && Number.isFinite(x.value);

export function compare(a, b) {
  return Object.keys(a.metrics).filter((k) => b.metrics[k]).map((k) => {
    const x = a.metrics[k], y = b.metrics[k];
    const change = usable(x) && usable(y) ? format({ ...x, value: y.value - x.value, signed: true, unit: x.unit === ":1" ? "" : x.unit }) : "–";
    return { label: x.label, rough: !!x.rough, a: format(x), b: format(y), change };
  });
}

export function series(swings, view, key) {
  return swings.filter((s) => s.view === view && usable(s.metrics[key]))
    .map((s) => ({ id: s.id, date: s.date, club: s.club, value: s.metrics[key].value, text: format(s.metrics[key]) }));
}

export const exportText = (swings) => JSON.stringify({ app: "golfsving", version: 1, swings });

// Godtar bare filer med riktig form, så en ødelagt fil ikke kan ødelegge historikken.
export function parseImport(text) {
  let file;
  try { file = JSON.parse(text); } catch { throw new Error("format"); }
  if (file?.app !== "golfsving" || file.version !== 1 || !Array.isArray(file.swings)) throw new Error("format");
  const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
  return file.swings.map((s) => {
    const good = s && str(s.id, 80) && !Number.isNaN(Date.parse(s.date)) && ["front", "back"].includes(s.view)
      && ["right", "left"].includes(s.hand) && s.metrics && typeof s.metrics === "object"
      && PHASES.every((p) => /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(s.shots?.[p] || ""));
    if (!good) throw new Error("format");
    const metrics = {};
    for (const [k, m] of Object.entries(s.metrics)) {
      if (!m || !(m.value === null || Number.isFinite(m.value))) throw new Error("format");
      metrics[k] = { label: str(m.label, 80), value: m.value, unit: str(m.unit, 4), digits: m.digits === 1 ? 1 : 0,
        signed: !!m.signed, rough: !!m.rough, unsure: !!m.unsure || m.value === null };
    }
    return { id: str(s.id, 80), key: str(s.key, 300), date: new Date(s.date).toISOString(), view: s.view, hand: s.hand,
      club: str(s.club, 40), note: str(s.note, 200), metrics, shots: Object.fromEntries(PHASES.map((p) => [p, s.shots[p]])) };
  });
}
