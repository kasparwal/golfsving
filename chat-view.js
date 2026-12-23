// Chat med Claude. Nøkkelen og samtalen ligger på enheten. Meldinger går rett til Anthropic, uten mellomledd.
import { PHASES } from "./analysis.js";
import { MODEL, request, describe, cost, dollars, explain, keyProblem, blocks, bold } from "./chat.js";
import { allSwings } from "./history.js";
import { openTab } from "./tabs.js";

const SDK = "https://cdn.jsdelivr.net/npm/@anthropic-ai/sdk@1.25.0/+esm";
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
let chat = [], spent = 0, photo = null, stream = null, busy = false, makeClient = null;

// ---------- Lagring ----------
let opening = null;
const db = () => (opening ??= new Promise((resolve, reject) => {
  const r = indexedDB.open("golfsving-chat", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("chat");
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => { opening = null; reject(r.error); };
}));
async function store(mode, fn) {
  const tx = (await db()).transaction("chat", mode), req = fn(tx.objectStore("chat"));
  return new Promise((resolve, reject) => { tx.oncomplete = () => resolve(req.result); tx.onerror = tx.onabort = () => reject(tx.error); });
}
const keep = () => store("readwrite", (s) => s.put({ chat, spent }, "now")).catch(() => say("Samtalen kunne ikke lagres på enheten.", true));

const KEY = "golfsving-claude-key";
let memoryKey = "";
const getKey = () => { try { return localStorage.getItem(KEY) || memoryKey; } catch { return memoryKey; } };

// ---------- Claude ----------
export function setClient(fn) { makeClient = fn; } // brukes av testen
async function client(key) {
  if (makeClient) return makeClient(key);
  const { default: Anthropic } = await import(SDK);
  return new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true }); // greit her: nøkkelen er brukerens egen, på egen enhet
}
const problem = (e) => explain(e?.status, e?.error?.error?.message || e?.message || "");

function say(text, warn = false) {
  $("chatStatus").textContent = text; $("chatStatus").hidden = !text; $("chatStatus").classList.toggle("warn", warn);
}

// ---------- Visning ----------
function answer(text) {
  const rich = (line) => bold(line).map((x) => (x.strong ? el("strong", { textContent: x.text }) : x.text));
  return blocks(text).map((b) => (b.type === "p" ? el("p", {}, ...b.lines.flatMap((l, i) => (i ? [el("br"), ...rich(l)] : rich(l))))
    : el(b.type, {}, ...b.lines.map((l) => el("li", {}, ...rich(l))))));
}
function bubble(m) {
  const me = m.role === "user";
  return el("li", { className: me ? "me" : "claude" }, el("strong", { className: "who", textContent: me ? "Du" : "Claude" }),
    ...(m.swing ? [el("div", { className: "thumbs" }, ...PHASES.map((p) => el("img", { src: m.swing.shots[p], alt: "" }))), el("small", { textContent: `Sving: ${m.swing.name}` })] : []),
    ...(m.photo ? [el("img", { className: "photo", src: m.photo, alt: "Bildet du sendte" })] : []),
    ...(me ? [el("p", { textContent: m.text })] : answer(m.text)),
    ...(m.cut ? [el("small", { textContent: m.cut })] : []));
}
function render() {
  const has = !!getKey();
  $("keyBox").hidden = has; $("chatBox").hidden = !has;
  $("messages").replaceChildren(...chat.map(bubble));
  $("chatEmpty").hidden = chat.length > 0;
  $("chatNew").hidden = !chat.length;
  $("chatCost").textContent = spent ? `Samtalen har kostet omtrent ${dollars(spent)}.` : "";
  controls();
}
function controls() {
  $("send").textContent = busy ? "Stopp" : "Send";
  for (const id of ["ask", "photo", "chatSwing", "chatNew", "keyRemove"]) $(id).disabled = busy;
  $("photoName").textContent = photo ? "Bytt bilde" : "Legg ved bilde";
  $("photoShow").hidden = !photo;
  if (photo) $("photoImg").src = photo; else $("photoImg").removeAttribute("src");
}
const nameOf = (s) => `${s.club || "Uten kølle"}, ${new Date(s.date).toLocaleDateString("nb-NO", { day: "numeric", month: "short" })}`;

let swings = [];
async function swingList(choose = $("chatSwing").value) {
  swings = (await allSwings().catch(() => [])).reverse();
  $("chatSwing").replaceChildren(el("option", { value: "", textContent: "Ingen" }), ...swings.map((s) => el("option", { value: s.id, textContent: nameOf(s) })));
  $("chatSwing").value = swings.some((s) => s.id === choose) ? choose : "";
  $("chatSwing").parentElement.hidden = !swings.length;
}

export async function askAbout(text, swing = "") {
  openTab("chat");
  if (busy) return;
  await swingList(swing);
  if (!$("ask").value.trim() || TEMPLATES.has($("ask").value)) $("ask").value = text; // ikke overskriv noe du har skrevet
  TEMPLATES.add(text);
  const to = getKey() ? $("ask") : $("key");
  to.focus({ preventScroll: true });
  (getKey() ? $("askBox") : $("keyBox")).scrollIntoView({ block: getKey() ? "end" : "start" });
}
const TEMPLATES = new Set();

// ---------- Sending ----------
async function send() {
  if (busy) { if (stream?.abort) stream.abort(); else stream = "stopped"; return; }
  const text = $("ask").value.trim(), picked = swings.find((s) => s.id === $("chatSwing").value);
  if (!text && !photo && !picked) { $("ask").focus(); return; }
  const m = { role: "user", text: text || (picked ? "Hva bør jeg øve på?" : "Hva ser du på bildet?") };
  if (photo) m.photo = photo;
  if (picked) m.swing = { id: picked.id, name: nameOf(picked), about: describe(picked), shots: picked.shots };
  chat.push(m); busy = true; stream = null; photo = null;
  $("ask").value = ""; $("chatSwing").value = "";
  render(); keep(); say("Claude tenker …");
  const out = el("li", { className: "claude" });
  $("messages").append(out);
  out.scrollIntoView({ block: "end" });
  let got = "", failed = "";
  try {
    const c = await client(getKey());
    if (stream === "stopped") throw new Error("stopped");
    stream = c.beta.messages.stream(request(chat));
    for await (const e of stream) {
      if (e.type !== "content_block_delta" || e.delta.type !== "text_delta") continue;
      if (!got) say("Claude svarer …");
      got += e.delta.text;
      out.replaceChildren(el("strong", { className: "who", textContent: "Claude" }), ...answer(got));
    }
    const final = await stream.finalMessage();
    spent += cost(final.usage);
    if (final.stop_reason === "refusal") { got = ""; failed = "Claude kunne ikke svare på dette. Prøv å spørre på en annen måte."; }
    else if (!got) failed = "Claude ga ikke noe svar. Prøv igjen.";
    else chat.push({ role: "assistant", text: got, ...(final.stop_reason === "max_tokens" ? { cut: "Svaret ble for langt og er kuttet." } : {}) });
  } catch (e) {
    const stopped = stream === "stopped" || stream?.aborted;
    if (!stopped) console.error(e);
    failed = stopped ? "Stoppet." : problem(e);
    if (got) { chat.push({ role: "assistant", text: got, cut: stopped ? "Du stoppet svaret." : "Svaret ble avbrutt." }); if (stopped) failed = ""; }
  }
  busy = false; stream = null;
  if (chat.at(-1).role === "user") takeBack();
  render(); keep(); say(failed, true);
}
// Uten svar går spørsmålet tilbake i skrivefeltet, så ingenting må skrives på nytt.
function takeBack() {
  const m = chat.pop();
  $("ask").value = m.text; photo = m.photo || null;
  if (m.swing && swings.some((s) => s.id === m.swing.id)) $("chatSwing").value = m.swing.id;
}

// Bildet krympes på enheten før det sendes. Da følger heller ikke posisjonsdata fra kameraet med.
async function usePhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = el("canvas", { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) });
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    photo = c.toDataURL("image/jpeg", 0.85);
    say("");
  } catch { say("Klarte ikke å åpne bildet. Prøv et annet, eller ta et skjermbilde av det.", true); }
  finally { URL.revokeObjectURL(url); controls(); }
}

$("keyForm").onsubmit = async (e) => {
  e.preventDefault();
  const key = $("key").value.trim(), bad = keyProblem(key);
  const tell = (t) => { $("keyStatus").textContent = t; $("keyStatus").hidden = !t; };
  if (bad) return tell(bad);
  $("keySave").disabled = true; tell("Sjekker nøkkelen …");
  try {
    await (await client(key)).models.retrieve(MODEL); // gratis kall som bare sjekker tilgangen
    memoryKey = key;
    try { localStorage.setItem(KEY, key); } catch { /* da huskes den til appen lukkes */ }
    $("key").value = ""; tell(""); render();
  } catch (err) { tell(problem(err)); }
  $("keySave").disabled = false;
};
$("keyRemove").onclick = () => {
  if (!confirm("Fjerne nøkkelen fra denne enheten? Samtalen beholdes.")) return;
  memoryKey = ""; try { localStorage.removeItem(KEY); } catch { /* ikke lagret */ }
  render();
};
$("chatNew").onclick = () => {
  if (!confirm("Starte en ny samtale? Den gamle slettes fra enheten.")) return;
  chat = []; spent = 0; say(""); render(); keep();
};
$("askForm").onsubmit = (e) => { e.preventDefault(); send(); };
$("photo").onchange = (e) => { if (e.target.files[0]) usePhoto(e.target.files[0]); e.target.value = ""; };
$("photoDrop").onclick = () => { photo = null; controls(); };
let opened = false;
$("go-chat").addEventListener("click", async () => {
  if (!busy) await swingList();
  if (!opened && chat.length && getKey()) $("askBox").scrollIntoView({ block: "end" }); // første gang: der samtalen slapp
  opened = true;
});

(async () => {
  try { ({ chat, spent } = (await store("readonly", (s) => s.get("now"))) || { chat: [], spent: 0 }); } catch { /* starter tomt */ }
  await swingList("");
  if (chat.at(-1)?.role === "user") { takeBack(); say("Appen ble lukket før svaret kom. Spørsmålet ligger klart til å sendes på nytt.", true); }
  render();
})();
