// Viser teknikktemaene, og sender spørsmål videre til chatten.
import { TOPICS } from "./technique.js";
import { askAbout } from "./chat-view.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

function show(topic) {
  for (const b of $("topics").children) b.setAttribute("aria-pressed", b.textContent === topic.name);
  $("topic").replaceChildren(
    el("h2", { textContent: topic.name }), el("p", { textContent: topic.intro }),
    el("h3", { textContent: "Slik gjør du" }), el("ol", {}, ...topic.how.map((t) => el("li", { textContent: t }))),
    el("h3", { textContent: "Når det går galt" }), el("dl", {}, ...topic.faults.flatMap(([f, fix]) => [el("dt", { textContent: f }), el("dd", { textContent: fix })])),
    el("h3", { textContent: "Øvelse" }), el("p", { textContent: topic.drill }),
    el("button", { className: "primary", textContent: "Spør Claude om dette", onclick: () => askAbout(topic.ask) }));
}
$("topics").replaceChildren(...TOPICS.map((t) => el("button", { textContent: t.name, onclick: () => show(t) })));
show(TOPICS[0]);
