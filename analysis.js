// Ren beregningslogikk: ingen nettleser-avhengigheter, så den kan testes alene.
// En frame er { t, lm, world } der lm/world er 33 MediaPipe-punkter (eller null).

export const PHASES = ["address", "top", "impact", "finish"];
export const PHASE_NAMES = { address: "Oppstilling", top: "Toppen", impact: "Treff", finish: "Avslutning" };

const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: ((a.z || 0) + (b.z || 0)) / 2 });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const deg = (r) => (r * 180) / Math.PI;
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

function fillMissing(list, times) {
  const known = list.map((v, i) => (v ? i : -1)).filter((i) => i >= 0);
  if (!known.length) return null;
  return list.map((v, i) => {
    if (v) return v;
    const before = known.filter((k) => k < i).pop();
    const after = known.find((k) => k > i);
    if (before === undefined) return list[after];
    if (after === undefined) return list[before];
    const f = (times[i] - times[before]) / (times[after] - times[before]);
    return list[before].map((p, j) => {
      const q = list[after][j];
      return { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f, z: p.z + (q.z - p.z) * f, visibility: 0 };
    });
  });
}

function smooth(list) {
  return list.map((pts, i) => {
    const a = list[Math.max(0, i - 1)], b = list[Math.min(list.length - 1, i + 1)];
    return pts.map((p, j) => ({
      x: (a[j].x + 2 * p.x + b[j].x) / 4,
      y: (a[j].y + 2 * p.y + b[j].y) / 4,
      z: (a[j].z + 2 * p.z + b[j].z) / 4,
      visibility: p.visibility ?? 1,
    }));
  });
}

// Fyller hull, retter opp for bildeformat (så vinkler blir riktige) og glatter lett.
export function prepare(frames, aspect) {
  const t = frames.map((f) => f.t);
  const lm = fillMissing(frames.map((f) => (f.lm ? f.lm.map((p) => ({ ...p, x: p.x * aspect })) : null)), t);
  const world = fillMissing(frames.map((f) => f.world || null), t);
  if (!lm || !world) return null;
  const detected = frames.filter((f) => f.lm).length / frames.length;
  return { t, lm: smooth(lm), world: smooth(world), detected };
}

const torsoOf = (p) => dist(mid(p[11], p[12]), mid(p[23], p[24]));

function handSignals(d) {
  const torso = median(d.lm.map(torsoOf)) || 1;
  const hands = d.lm.map((p) => mid(p[15], p[16]));
  const height = d.lm.map((p, i) => (mid(p[23], p[24]).y - hands[i].y) / torso);
  const speed = hands.map((_, i) => {
    const a = Math.max(0, i - 1), b = Math.min(hands.length - 1, i + 1);
    return b === a ? 0 : dist(hands[a], hands[b]) / torso / Math.max(1e-6, d.t[b] - d.t[a]);
  });
  return { height, speed };
}

// Veksler mellom topper og bunner som skiller seg med minst `threshold`.
function turningPoints(v, threshold) {
  const out = [];
  let hi = 0, lo = 0, dir = 0;
  for (let i = 1; i < v.length; i++) {
    if (v[i] > v[hi]) hi = i;
    if (v[i] < v[lo]) lo = i;
    if (dir >= 0 && v[hi] - v[i] >= threshold) {
      out.push({ i: hi, high: true }); dir = -1; lo = i;
    } else if (dir <= 0 && v[i] - v[lo] >= threshold) {
      out.push({ i: lo, high: false }); dir = 1; hi = i;
    }
  }
  if (dir > 0) out.push({ i: hi, high: true });
  if (dir < 0) out.push({ i: lo, high: false });
  return out;
}

// Svingen er høy -> lav -> høy (toppen, treff, avslutning) med raskest fall.
export function detectPhases(d) {
  if (!d || d.t.length < 8) return null;
  const { height, speed } = handSignals(d);
  const tp = turningPoints(height, 0.45);
  let best = null;
  for (let k = 0; k + 2 < tp.length; k++) {
    if (!tp[k].high) continue;
    const [top, low, end] = [tp[k].i, tp[k + 1].i, tp[k + 2].i];
    const rate = (height[top] - height[low]) / Math.max(1e-6, d.t[low] - d.t[top]);
    // Ved omtrent like raske svinger er den siste som regel slaget, ikke prøvesvingen.
    if (!best || rate > best.rate * 0.9) best = { rate, top, impact: low, end, from: k ? tp[k - 1].i : 0 };
  }
  if (!best) return null;
  const { top, impact, end, from } = best;

  let maxBack = 0;
  for (let i = from; i <= top; i++) maxBack = Math.max(maxBack, speed[i]);
  let low = Infinity;
  for (let i = from; i <= top; i++) low = Math.min(low, height[i]);
  const limit = low + 0.25 * (height[top] - low);
  let address = top;
  while (address > 0 && height[address] > limit) address--;
  while (address > 0 && speed[address] > 0.12 * maxBack) address--;

  let maxThrough = 0;
  for (let i = impact; i <= end; i++) maxThrough = Math.max(maxThrough, speed[i]);
  let finish = end;
  for (let i = end; i < d.t.length && height[i] > height[end] - 0.3; i++) {
    finish = i;
    if (speed[i] < 0.12 * maxThrough) break;
  }
  if (!(address < top && top < impact && impact < finish)) return null;
  return { address, top, impact, finish };
}

function angleAt(a, b, c) {
  const u = [a.x - b.x, a.y - b.y, a.z - b.z], v = [c.x - b.x, c.y - b.y, c.z - b.z];
  const dot = u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  return deg(Math.acos(Math.max(-1, Math.min(1, dot / (Math.hypot(...u) * Math.hypot(...v) || 1)))));
}

function turn(from, to, a, b) {
  const yaw = (w) => Math.atan2(w[a].z - w[b].z, w[a].x - w[b].x);
  let r = yaw(to) - yaw(from);
  while (r > Math.PI) r -= 2 * Math.PI;
  while (r < -Math.PI) r += 2 * Math.PI;
  return Math.abs(deg(r));
}

const lean = (p) => {
  const s = mid(p[11], p[12]), h = mid(p[23], p[24]);
  return deg(Math.atan2(Math.abs(s.x - h.x), h.y - s.y));
};

// Gjetter kameravinkel: skuldrene ser brede ut forfra og smale bakfra.
export function guessView(d, ph) {
  const p = d.lm[ph.address];
  const ratio = Math.abs(p[11].x - p[12].x) / torsoOf(p);
  return ratio > 0.5 ? "front" : ratio < 0.32 ? "back" : null;
}

const PLAUSIBLE = {
  tempo: [1.5, 7], shoulderTurn: [15, 135], hipTurn: [0, 85], headTop: [-60, 60], headImpact: [-60, 60],
  hipTop: [-50, 50], hipImpact: [-50, 70], leadArm: [60, 180], spine: [5, 65], spineTop: [-35, 35],
  spineImpact: [-40, 40], hipBall: [-50, 50], headUp: [-60, 60], kneeTop: [-50, 50],
};

// Alle lengder er i prosent av overkroppslengden, så avstand til kamera ikke betyr noe.
export function measure(d, ph, { view, hand }) {
  const [lead, trail] = hand === "right" ? [0, 1] : [1, 0]; // venstre=oddetall, høyre=partall
  const L = (left) => left + lead, T = (left) => left + trail;
  const at = Object.fromEntries(PHASES.map((k) => [k, d.lm[ph[k]]]));
  const w = Object.fromEntries(PHASES.map((k) => [k, d.world[ph[k]]]));
  const torso = torsoOf(at.address) || 1;
  const head = (p) => mid(p[7], p[8]);
  const hips = (p) => mid(p[23], p[24]);
  const pct = (v) => (100 * v) / torso;

  const back = d.t[ph.top] - d.t[ph.address], down = d.t[ph.impact] - d.t[ph.top];
  const m = {
    tempo: { label: "Tempo (baksving : nedsving)", value: back / down, unit: ":1", digits: 1, rough: ph.impact - ph.top < 7 },
    shoulderTurn: { label: "Skulderrotasjon til toppen", value: turn(w.address, w.top, 11, 12), unit: "°", rough: true },
    hipTurn: { label: "Hofterotasjon til toppen", value: turn(w.address, w.top, 23, 24), unit: "°", rough: true },
  };
  if (view === "front") {
    const target = Math.sign(at.address[L(11)].x - at.address[T(11)].x) || 1;
    const shift = (f, k) => pct((f(at[k]).x - f(at.address).x) * target);
    m.headTop = { label: "Hode sideveis til toppen", value: shift(head, "top"), unit: "%", signed: true };
    m.headImpact = { label: "Hode sideveis til treff", value: shift(head, "impact"), unit: "%", signed: true };
    m.hipTop = { label: "Hofter sideveis til toppen", value: shift(hips, "top"), unit: "%", signed: true };
    m.hipImpact = { label: "Hofter sideveis til treff", value: shift(hips, "impact"), unit: "%", signed: true };
    m.leadArm = { label: "Fremre arm på toppen (180° = strak)", value: angleAt(w.top[L(11)], w.top[L(13)], w.top[L(15)]), unit: "°", rough: true };
  } else {
    const s = mid(at.address[11], at.address[12]);
    const ball = Math.sign(s.x - hips(at.address).x) || 1;
    const up = (k) => pct(head(at.address).y - head(at[k]).y);
    m.spine = { label: "Ryggvinkel i oppstilling", value: lean(at.address), unit: "°" };
    m.spineTop = { label: "Endring i ryggvinkel til toppen", value: lean(at.top) - lean(at.address), unit: "°", signed: true };
    m.spineImpact = { label: "Endring i ryggvinkel til treff", value: lean(at.impact) - lean(at.address), unit: "°", signed: true };
    m.hipBall = { label: "Hofter mot ballen til treff", value: pct((hips(at.impact).x - hips(at.address).x) * ball), unit: "%", signed: true };
    m.headUp = { label: "Hodehøyde til treff (pluss = opp)", value: up("impact"), unit: "%", signed: true };
    m.kneeTop = {
      label: "Bakre kne retter seg til toppen",
      value: angleAt(w.top[T(23)], w.top[T(25)], w.top[T(27)]) - angleAt(w.address[T(23)], w.address[T(25)], w.address[T(27)]),
      unit: "°", signed: true, rough: true,
    };
  }
  // Verdier et menneske knapt kan ha, betyr at modellen eller fasene bommet: vis dem ikke som fakta.
  for (const [k, [min, max]] of Object.entries(PLAUSIBLE)) {
    if (m[k] && !(m[k].value >= min && m[k].value <= max)) m[k].unsure = true;
  }
  return m;
}

// Tommelfingerregler. `over` = hvor langt utenfor grensen, delt på hva som er "mye".
const RULES = [
  { key: "tempo", over: (v) => (2.2 - v) / 0.8, title: "Baksvingen er rask i forhold til nedsvingen",
    why: "Et vanlig utgangspunkt er at baksvingen tar omtrent tre ganger så lang tid som nedsvingen.",
    drill: "Tell «en-to-tre» i baksvingen og «fire» i treff. Slå ti rolige baller med samme telling." },
  { key: "tempo", over: (v) => (v - 4.2) / 1.5, title: "Baksvingen er lang og treg",
    why: "En veldig langsom baksving gjør det lett å rykke i gang nedsvingen.",
    drill: "Slå ti baller der du starter baksvingen i jevn flyt rett etter en liten bevegelse med køllen." },
  { key: "headTop", view: "front", over: (v) => (Math.abs(v) - 15) / 10, title: "Hodet flytter seg mye sideveis i baksvingen",
    why: "Da må du flytte deg nøyaktig tilbake for å treffe ballen rent.",
    drill: "Sving uten ball med pannen lett mot en vegg eller en pute, og roter uten at trykket endrer seg." },
  { key: "headImpact", view: "front", over: (v) => (v - 12) / 10, title: "Hodet glir mot målet før treff",
    why: "Når overkroppen kommer foran ballen, blir treffpunktet ustabilt.",
    drill: "Slå halve svinger der du kjenner at hodet er bak ballen til etter treff." },
  { key: "hipTop", view: "front", over: (v) => (-v - 12) / 8, title: "Hoftene glir bort fra målet i baksvingen",
    why: "Sideveis glidning erstatter rotasjon og gjør vektoverføringen vanskeligere.",
    drill: "Sett en stang i bakken rett utenfor bakre hofte. Roter til toppen uten å dytte på den." },
  { key: "hipImpact", view: "front", over: (v) => (4 - v) / 8, title: "Vekten blir hengende igjen",
    why: "Hoftene bør ha beveget seg litt mot målet ved treff. Ellers kommer ofte bunnen av svingen bak ballen.",
    drill: "Løft bakre hæl i treff og hold avslutningen i tre sekunder med vekten på fremre fot." },
  { key: "leadArm", view: "front", over: (v) => (140 - v) / 25, title: "Fremre arm bøyer seg mye på toppen",
    why: "En tydelig bøy gjør svingbuen kortere og mindre lik fra gang til gang.",
    drill: "Stopp baksvingen når fremre arm er vannrett, kjenn bredden, og slå derfra." },
  { key: "spineImpact", view: "back", over: (v) => (-v - 8) / 8, title: "Du reiser deg før treff",
    why: "Når ryggvinkelen forsvinner, endres avstanden til ballen. Det gir ofte toppede eller tynne slag.",
    drill: "Stå med baken mot en vegg eller stol. Behold kontakten gjennom hele nedsvingen." },
  { key: "hipBall", view: "back", over: (v) => (v - 10) / 8, title: "Hoftene går mot ballen i nedsvingen",
    why: "Da får armene mindre plass, og treffpunktet flytter seg på køllebladet.",
    drill: "Stå med baken mot en stol. Bytt fra bakre til fremre setehalvdel mot stolen i nedsvingen." },
  { key: "headUp", view: "back", over: (v) => (Math.abs(v) - 12) / 10, title: "Hodehøyden endrer seg mye før treff",
    why: "Stor bevegelse opp eller ned gjør det vanskelig å treffe bakken på samme sted.",
    drill: "Slå halve svinger og prøv å holde hodet i samme høyde til ballen er borte." },
  { key: "kneeTop", view: "back", over: (v) => (v - 20) / 15, title: "Bakre kne retter seg mye i baksvingen",
    why: "Litt er normalt, men mye gjør at hoftene lett reiser seg.",
    drill: "Øv baksving med litt bøy i bakre kne, og stopp to sekunder på toppen." },
];

// Området der hver regel over ikke slår ut. Brukes av treningsmålene.
export const ZONES = {
  tempo: [2.2, 4.2], headTop: [-15, 15], headImpact: [-Infinity, 12], hipTop: [-12, Infinity], hipImpact: [4, Infinity],
  leadArm: [140, Infinity], spineImpact: [-8, Infinity], hipBall: [-Infinity, 10], headUp: [-12, 12], kneeTop: [-Infinity, 20],
};
export const drillFor = (key, value) => (RULES.filter((r) => r.key === key).sort((a, b) => b.over(value) - a.over(value))[0] || {}).drill || "";

export function advise(m, view) {
  return RULES
    .filter((r) => (!r.view || r.view === view) && m[r.key] && Number.isFinite(m[r.key].value) && !m[r.key].unsure)
    .map((r) => ({ ...r, score: r.over(m[r.key].value) * (m[r.key].rough ? 0.6 : 1), metric: m[r.key] }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map(({ key, title, why, drill, metric }) => ({ key, title, why, drill, metric }));
}

export function format(x) {
  if (!Number.isFinite(x.value) || x.unsure) return "Usikker";
  const s = Math.abs(x.value).toFixed(x.digits ?? 0).replace(".", ",");
  const zero = Number(s.replace(",", ".")) === 0;
  return (x.value < 0 && !zero ? "−" : x.signed && !zero ? "+" : "") + s + (x.unit === "%" ? " %" : x.unit);
}
