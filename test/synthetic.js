// Lager en kunstig sving med kjente fasetidspunkter og kjente feil.
const ease = (f) => (1 - Math.cos(Math.PI * Math.max(0, Math.min(1, f)))) / 2;
export const TRUE = { address: 1.0, top: 1.9, impact: 2.2, finish: 2.8 };

export function pose(t, o = {}) {
  const { view = "front", mirror = false, headSway = 0, hipSlide = 0, hipBall = 0, rise = 0, aspect = 9 / 16, offset = 0, noise = 0, seed = { v: 1 } } = o;
  t -= offset;
  const T = TRUE, rnd = () => ((seed.v = (seed.v * 16807) % 2147483647) / 2147483647 - 0.5) * noise;
  let ang; // håndvinkel: 0 = ned, negativ = baksving, positiv = gjennomsving
  if (t < T.top) ang = -2.5 * ease((t - T.address) / (T.top - T.address));
  else if (t < T.impact) ang = -2.5 * (1 - ((t - T.top) / (T.impact - T.top)) ** 2);
  else ang = 2.6 * Math.sin((Math.PI / 2) * Math.min(1, (t - T.impact) / (T.finish - T.impact)));
  const b = t < T.top ? ease((t - T.address) / (T.top - T.address)) : t < T.impact ? 1 - (t - T.top) / (T.impact - T.top) : 0;
  const i = t < T.top ? 0 : t < T.impact ? (t - T.top) / (T.impact - T.top) : 1;
  const torso = 0.25, dir = mirror ? -1 : 1, p = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 1 }));
  const hipX = (view === "front" ? -hipSlide * b + 0.1 * i : hipBall * i) * torso;
  const leanA = view === "back" ? (35 - rise * i) * Math.PI / 180 : 0;
  const sx = hipX + Math.sin(leanA) * torso, sy = 0.55 - Math.cos(leanA) * torso;
  const half = view === "front" ? 0.09 : 0.015;
  const set = (k, x, y, z = 0) => (p[k] = { x, y, z, visibility: 1 });
  set(11, sx + half, sy); set(12, sx - half, sy);
  set(23, hipX + half * 0.6, 0.55); set(24, hipX - half * 0.6, 0.55);
  set(25, half * 0.7, 0.7); set(26, -half * 0.7, 0.7); set(27, half, 0.85); set(28, -half, 0.85);
  const hx = sx + (view === "front" ? -headSway * b * torso : 0.02);
  set(0, hx, sy - 0.07); set(7, hx + 0.02, sy - 0.08); set(8, hx - 0.02, sy - 0.08);
  const handX = sx + Math.sin(ang) * 0.24 * (view === "front" ? 1 : 0.4), handY = sy + Math.cos(ang) * 0.24;
  for (const [k, s] of [[15, 1], [16, -1]]) set(k, handX + s * 0.005, handY);
  set(13, (p[11].x + handX) / 2, (p[11].y + handY) / 2); set(14, (p[12].x + handX) / 2, (p[12].y + handY) / 2);
  const turnA = (90 * b * Math.PI) / 180;
  const world = p.map((q) => ({ ...q }));
  for (const [l, r, w, k] of [[11, 12, 0.18, 1], [23, 24, 0.12, 0.5]]) {
    const c = Math.cos(turnA * k) * w, z = Math.sin(turnA * k) * w;
    world[l] = { x: c, y: p[l].y, z, visibility: 1 }; world[r] = { x: -c, y: p[r].y, z: -z, visibility: 1 };
  }
  for (const [e, sh, wr] of [[13, 11, 15], [14, 12, 16]]) { // strak arm også i 3D
    const m = (k) => (world[sh][k] + world[wr][k]) / 2;
    world[e] = { x: m("x"), y: m("y"), z: m("z"), visibility: 1 };
  }
  const flip = (q) => ({ ...q, x: dir * q.x });
  const swap = (a) => { if (mirror) for (const k of [7, 11, 13, 15, 23, 25, 27]) [a[k], a[k + 1]] = [a[k + 1], a[k]]; return a; };
  return {
    lm: swap(p.map((q) => ({ ...flip(q), x: 0.5 + (dir * q.x + rnd()) / aspect, y: q.y + rnd() }))),
    world: swap(world.map(flip)),
  };
}
export function swing(o = {}) {
  const fps = o.fps || 60, end = o.end || 3.5, out = [];
  for (let k = 0; k <= end * fps; k++) out.push({ t: k / fps, ...pose(k / fps, o) });
  return out;
}
