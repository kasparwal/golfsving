// Treningsmål: er en endring større enn din vanlige variasjon? Rene funksjoner, testes uten nettleser.
import { ZONES } from "./analysis.js";

export const NEED = 3; // svinger som trengs for å kjenne utgangspunktet
// 90 %-grenser fra t-fordelingen. Få svinger gir bredere grenser, så appen ikke konkluderer for tidlig.
const T90 = { 2: 2.92, 3: 2.35, 4: 2.13, 5: 2.02, 6: 1.94, 7: 1.89, 8: 1.86, 9: 1.83 };
const FLOOR = { "%": 2, "°": 2, ":1": 0.15 }; // modellen er ikke mer nøyaktig enn dette uansett

const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
const gap = ([lo, hi], v) => Math.max(0, lo - v, v - hi);

export function evaluate(swings, goal) {
  const all = swings.filter((s) => {
    const m = s.metrics[goal.key];
    return s.view === goal.view && (!goal.club || s.club === goal.club) && m && !m.unsure && Number.isFinite(m.value);
  }).map((s) => ({ id: s.id, date: s.date, value: s.metrics[goal.key].value, metric: s.metrics[goal.key] }));
  const before = all.filter((s) => s.date < goal.start), after = all.filter((s) => s.date >= goal.start);
  const fill = Math.max(0, NEED - before.length);
  const base = [...before.slice(-10), ...after.slice(0, fill)], fresh = after.slice(fill);
  if (base.length < NEED) return { ready: false, missing: NEED - base.length };

  const zone = ZONES[goal.key], n = base.length, avg = mean(base.map((s) => s.value));
  const sd = Math.max(FLOOR[base[0].metric.unit] || 0, Math.sqrt(base.reduce((a, s) => a + (s.value - avg) ** 2, 0) / (n - 1)));
  const margin = (m) => T90[n - 1] * sd * Math.sqrt(1 / n + 1 / m);
  const judge = (v, m) => {
    if (Math.abs(v - avg) <= margin(m)) return "same";
    if (gap(zone, v) < gap(zone, avg)) return "better";
    return gap(zone, v) > gap(zone, avg) ? "worse" : "same";
  };
  const recent = fresh.slice(-5), now = recent.length ? mean(recent.map((s) => s.value)) : null;
  return {
    ready: true, metric: base[0].metric, base: avg, count: n, band: [avg - margin(1), avg + margin(1)], margin: margin(1),
    startedInside: gap(zone, avg) === 0, recent: recent.length, now, inside: now !== null && gap(zone, now) === 0,
    overall: recent.length >= NEED ? judge(now, recent.length) : null,
    each: Object.fromEntries(fresh.map((s) => [s.id, judge(s.value, 1)])),
  };
}
