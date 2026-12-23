// Tre faner. Hver fane husker hvor langt ned du hadde bladd.
const TABS = ["swing", "technique", "rounds"], scroll = {};
let now = "swing";
export function openTab(name) {
  if (name !== now) scroll[now] = window.scrollY;
  for (const t of TABS) {
    document.getElementById(`tab-${t}`).hidden = t !== name;
    const b = document.getElementById(`go-${t}`);
    t === name ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current");
  }
  if (name !== now) window.scrollTo(0, scroll[name] || 0);
  now = name;
}
for (const t of TABS) document.getElementById(`go-${t}`).onclick = () => openTab(t);
