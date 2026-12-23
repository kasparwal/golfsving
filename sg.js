// Strokes gained: hvor mange slag bedre eller dårligere enn en gjennomsnittlig PGA Tour-spiller hvert slag var.
// Ren beregning, testes uten nettleser. En runde er { id, date, course, holes: [{ par, length, shots: [{ lie, dist, pen }], done }] }.
// shots[i] er stedet slag i ble slått fra (meter til hullet), og pen er straffeslag det slaget kostet.

// Snittslag til ballen er i hull. Yard, fairway/rough/bunker/hindret: Broadie (2012), Interfaces 42(2), tabell B.1.
const YARDS = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 120, 140, 160, 180, 200, 220, 240, 260, 280, 300, 320, 340, 360, 380, 400, 420, 440, 460, 480, 500, 520, 540, 560, 580, 600];
const FROM = {
  tee: [2.92, 2.99, 2.97, 2.99, 3.05, 3.12, 3.17, 3.25, 3.45, 3.65, 3.71, 3.79, 3.86, 3.92, 3.96, 3.99, 4.02, 4.08, 4.17, 4.28, 4.41, 4.54, 4.65, 4.74, 4.79, 4.82], // fra 100 yard
  fairway: [2.18, 2.40, 2.52, 2.60, 2.66, 2.70, 2.72, 2.75, 2.77, 2.80, 2.85, 2.91, 2.98, 3.08, 3.19, 3.32, 3.45, 3.58, 3.69, 3.78, 3.84, 3.88, 3.95, 4.03, 4.11, 4.19, 4.27, 4.34, 4.42, 4.50, 4.58, 4.66, 4.74, 4.82, 4.89],
  rough: [2.34, 2.59, 2.70, 2.78, 2.87, 2.91, 2.93, 2.96, 2.99, 3.02, 3.08, 3.15, 3.23, 3.31, 3.42, 3.53, 3.64, 3.74, 3.83, 3.90, 3.95, 4.02, 4.11, 4.21, 4.30, 4.40, 4.49, 4.58, 4.68, 4.77, 4.87, 4.96, 5.06, 5.15, 5.25],
  sand: [2.43, 2.53, 2.66, 2.82, 2.92, 3.15, 3.21, 3.24, 3.24, 3.23, 3.21, 3.22, 3.28, 3.40, 3.55, 3.70, 3.84, 3.93, 4.00, 4.04, 4.12, 4.26, 4.41, 4.55, 4.69, 4.83, 4.97, 5.11, 5.25, 5.40, 5.54, 5.68, 5.82, 5.96, 6.10],
  recovery: [3.45, 3.51, 3.57, 3.71, 3.79, 3.83, 3.84, 3.84, 3.82, 3.80, 3.78, 3.80, 3.81, 3.82, 3.87, 3.92, 3.97, 4.03, 4.10, 4.20, 4.31, 4.44, 4.56, 4.66, 4.75, 4.84, 4.94, 5.03, 5.13, 5.22, 5.32, 5.41, 5.51, 5.60, 5.70],
};
// Snittputter etter lengde i fot: PGA Tours grunnlag for strokes gained putting (sesongen 2010).
const PUTTS = [[0, 1], [1, 1.001], [2, 1.009], [3, 1.053], [4, 1.147], [5, 1.256], [6, 1.357], [7, 1.443], [8, 1.515], [9, 1.575], [10, 1.626], [11, 1.669], [12, 1.705], [13, 1.737], [14, 1.765], [15, 1.79], [16, 1.811], [18, 1.848], [20, 1.878],
  [25, 1.934], [30, 1.978], [35, 2.016], [40, 2.055], [45, 2.094], [50, 2.135], [55, 2.177], [60, 2.218], [65, 2.257], [70, 2.293], [75, 2.324], [80, 2.349], [85, 2.367], [90, 2.379], [100, 2.382]];

export const LIES = { tee: "Tee", fairway: "Fairway", rough: "Rough", sand: "Bunker", green: "Green", recovery: "Hindret" };
export const GROUPS = { tee: "Utslag", approach: "Innspill", short: "Nærspill", putt: "Putting" };
const SHORT = 100 / 1.09361; // nærspill er under 100 yard, som i kilden

function lookup(points, x) {
  let i = points.findIndex(([d]) => d >= x);
  if (i === 0) return points[0][1];
  if (i < 0) i = points.length - 1; // forlenger siste stykke
  const [x0, y0] = points[i - 1], [x1, y1] = points[i];
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
}
export function expected(lie, meters) {
  if (lie === "green") return lookup(PUTTS, Math.min(100, meters * 3.28084));
  const yards = meters * 1.09361;
  if (lie === "tee" && yards < 100) return lookup(YARDS.map((d, i) => [d, FROM.fairway[i]]), yards) + 0.12; // tabellen starter på 100 yard
  const row = FROM[lie], from = YARDS.length - row.length;
  return lookup(row.map((v, i) => [YARDS[i + from], v]), yards);
}

export const groupOf = (shot, par) => (shot.lie === "green" ? "putt" : shot.lie === "tee" && par > 3 ? "tee" : shot.dist > SHORT ? "approach" : "short");
export const strokes = (hole) => hole.shots.reduce((n, s) => n + 1 + (s.pen || 0), 0);

// Verdien av slag i. null når vi ennå ikke vet hvor ballen havnet.
export function gained(hole, i) {
  const a = hole.shots[i], b = hole.shots[i + 1];
  if (!b && !hole.done) return null;
  return expected(a.lie, a.dist) - (b ? expected(b.lie, b.dist) : 0) - 1 - (a.pen || 0);
}

const zero = () => ({ tee: 0, approach: 0, short: 0, putt: 0 });
export function summary(round) {
  const r = { holes: 0, score: 0, par: 0, putts: 0, penalties: 0, fairways: 0, fairwayHoles: 0, greens: 0, threePutts: 0, groups: zero(), total: 0, shots: [] };
  round.holes.forEach((h, n) => {
    if (!h.done) return;
    const putts = h.shots.filter((s) => s.lie === "green").length;
    r.holes++; r.par += h.par; r.score += strokes(h); r.putts += putts; r.threePutts += putts > 2;
    r.penalties += h.shots.reduce((x, s) => x + (s.pen || 0), 0);
    if (h.par > 3) { r.fairwayHoles++; r.fairways += !h.shots[0].pen && (!h.shots[1] || ["fairway", "green"].includes(h.shots[1].lie)); }
    const on = h.shots.findIndex((s) => s.lie === "green"), before = on < 0 ? strokes(h) : h.shots.slice(0, on).reduce((x, s) => x + 1 + (s.pen || 0), 0);
    r.greens += before <= h.par - 2;
    h.shots.forEach((s, i) => {
      const value = gained(h, i), group = groupOf(s, h.par);
      r.groups[group] += value; r.total += value;
      r.shots.push({ hole: n + 1, shot: i + 1, group, value, ...s });
    });
  });
  return r;
}

// Snitt per 18 hull over flere runder.
export function average(rounds) {
  const all = rounds.map(summary), holes = all.reduce((n, r) => n + r.holes, 0), groups = zero();
  if (!holes) return null;
  for (const g in groups) groups[g] = (18 * all.reduce((n, r) => n + r.groups[g], 0)) / holes;
  return { holes, groups, total: Object.values(groups).reduce((a, b) => a + b, 0) };
}

// Slag tapt per runde mot de beste proffrundene, for amatører som slår 70–83, 84–97 og 98–120 (Broadie 2008, tabell 4).
const LEVELS = [{ long: 9.3, short: 2.1, putt: 2.2 }, { long: 16.4, short: 5.1, putt: 3.7 }, { long: 24.6, short: 9.5, putt: 6.5 }]
  .map((l) => { const total = l.long + l.short + l.putt; return { total, long: l.long / total, short: l.short / total, putt: l.putt / total }; });

// Hvordan tapet ditt fordeler seg mot spillere som taper like mye totalt. Pluss betyr bedre enn dem.
export function against(avg) {
  if (!avg || avg.total > -8) return null; // kilden har ingen så gode amatører
  const share = (k) => lookup(LEVELS.map((l) => [l.total, l[k]]), Math.min(-avg.total, LEVELS.at(-1).total));
  const mine = { long: avg.groups.tee + avg.groups.approach, short: avg.groups.short, putt: avg.groups.putt };
  return Object.fromEntries(Object.keys(mine).map((k) => { const usual = avg.total * share(k); return [k, { mine: mine[k], usual, diff: mine[k] - usual }]; }));
}

export const number = (v) => { const s = Math.abs(v).toFixed(1).replace(".", ","); return s === "0,0" ? s : (v < 0 ? "−" : "+") + s; };
export function meters(text) {
  const v = Number(String(text).trim().replace(",", "."));
  return String(text).trim() && Number.isFinite(v) && v > 0 && v <= 700 ? Math.round(v * 10) / 10 : null;
}

export const exportRounds = (rounds) => JSON.stringify({ app: "golfsving-runder", version: 1, rounds });
export function parseRounds(text) {
  const bad = () => { throw new Error("format"); };
  let f; try { f = JSON.parse(text); } catch { bad(); }
  if (f?.app !== "golfsving-runder" || f.version !== 1 || !Array.isArray(f.rounds)) bad();
  const dist = (v) => (Number.isFinite(v) && v > 0 && v <= 700 ? v : bad());
  return f.rounds.map((r) => {
    if (!r || typeof r.id !== "string" || !r.id || !/^\d{4}-\d\d-\d\d$/.test(r.date) || Number.isNaN(Date.parse(r.date)) || ![9, 18].includes(r.holes?.length)) bad();
    return { id: r.id.slice(0, 80), date: r.date, course: String(r.course ?? "").slice(0, 60), holes: r.holes.map((h) => {
      if (!h || ![3, 4, 5].includes(h.par) || !Array.isArray(h.shots) || h.shots.length > 40 || (h.done && !h.shots.length)) bad();
      return { par: h.par, length: h.length === null ? null : dist(h.length), done: !!h.done,
        shots: h.shots.map((s) => (s && Object.hasOwn(LIES, s.lie) ? { lie: s.lie, dist: dist(s.dist), pen: s.pen === 1 ? 1 : 0 } : bad())) };
    }) };
  });
}
