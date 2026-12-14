// Panel privado de comprobantes de donación. La clave la entrega CLIMA PY a cada receptor; se guarda solo en sessionStorage.
const API = "https://climapy-push.animestudio-ai.workers.dev";
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const gs = n => "Gs. " + Math.round(n).toLocaleString("es-PY");
const GOAL = { precision: "🎯 Precisión", personas: "🤝 Gente afectada", animales: "🐾 Refugios de animales" };
const ST = { pend: "Por revisar", ok: "✅ Llegó", no: "❌ No llegó" };
const S = { key: sessionStorage.getItem("climapy:dakey") || "", items: [], f: "pend" };
const auth = () => ({ Authorization: "Bearer " + S.key });

async function load() {
  $("daMsg").textContent = "Cargando…";
  try {
    const r = await fetch(API + "/donaciones", { headers: auth() }), j = await r.json();
    if (!r.ok) throw new Error(j.error || "Error");
    sessionStorage.setItem("climapy:dakey", S.key);
    S.items = j.items; $("daWho").textContent = j.who; $("daLogin").hidden = true; $("daPanel").hidden = false; $("daMsg").textContent = "";
    render();
  } catch (e) { $("daMsg").textContent = e.message === "clave incorrecta" ? "Clave incorrecta." : "No se pudo cargar: " + e.message; sessionStorage.removeItem("climapy:dakey"); }
}
function render() {
  const ok = S.items.filter(i => i.st === "ok");
  $("daSum").textContent = `Confirmado: ${gs(ok.reduce((a, i) => a + i.amt, 0))} (${ok.length}) · por revisar: ${S.items.filter(i => i.st === "pend").length}`;
  document.querySelectorAll("[data-f]").forEach(b => b.classList.toggle("on", b.dataset.f === S.f));
  const list = S.items.filter(i => S.f === "all" || i.st === S.f);
  $("daList").innerHTML = list.length ? list.map(i => `<div class="da-item" data-k="${esc(i.k)}">
    <div class="da-row"><span class="da-amt">${gs(i.amt)}</span><span class="da-st ${i.st}">${ST[i.st]}</span></div>
    <div class="muted small">${GOAL[i.goal] || esc(i.goal)} · ${new Date(i.t).toLocaleString("es-PY", { timeZone: "America/Asuncion" })}${i.name ? " · " + esc(i.name) : ""}</div>
    <div class="small">Declaró: <b>${gs(i.amt)}</b> transferidos el <b>${i.fd ? esc(i.fd.split("-").reverse().join("/")) : "sin fecha"}</b></div>
    ${i.st === "pend" ? `<label class="small da-chk"><input type="checkbox" data-c ${i.seen ? "" : "disabled"}> En la captura se ve una transferencia válida con esa fecha y ese monto${i.seen ? "" : " (abrí el comprobante primero)"}</label>` : ""}
    <div class="da-act"><button data-a="img">🖼️ Ver comprobante</button><button class="ok" data-a="ok" ${i.st === "pend" ? "disabled" : ""}>✅ Llegó</button><button class="no" data-a="no">❌ No llegó</button>${i.st !== "pend" ? '<button data-a="pend">↩️ Volver a revisar</button>' : ""}</div>
    <div class="da-pic"></div></div>`).join("") : '<p class="muted">No hay comprobantes en esta lista.</p>';
}
$("daLogin").addEventListener("submit", e => { e.preventDefault(); S.key = $("daKey").value.trim(); load(); });
$("daOut").addEventListener("click", () => { sessionStorage.removeItem("climapy:dakey"); location.reload(); });
document.querySelector(".da-filter").addEventListener("click", e => { const b = e.target.closest("[data-f]"); if (b) { S.f = b.dataset.f; render(); } });
$("daList").addEventListener("change", e => { const c = e.target.closest("[data-c]"); if (c) c.closest(".da-item").querySelector('[data-a="ok"]').disabled = !c.checked; });
$("daList").addEventListener("click", async e => {
  const b = e.target.closest("[data-a]"); if (!b) return;
  const box = b.closest(".da-item"), k = box.dataset.k, a = b.dataset.a;
  b.disabled = true;
  try {
    if (a === "img") {
      const r = await fetch(API + "/donacion/img?k=" + encodeURIComponent(k), { headers: auth() }), j = await r.json();
      if (!r.ok) throw new Error(j.error);
      if (!/^data:image\/jpeg;base64,/.test(j.img)) throw new Error("imagen inválida");
      const img = document.createElement("img"); img.className = "da-img"; img.alt = "Comprobante"; img.src = j.img;
      const it = S.items.find(i => i.k === k); if (!it.seen) { it.seen = true; render(); }
      document.querySelector(`.da-item[data-k="${CSS.escape(k)}"] .da-pic`).replaceChildren(img);
    } else {
      const r = await fetch(API + "/donacion/estado", { method: "POST", headers: { ...auth(), "Content-Type": "application/json" }, body: JSON.stringify({ k, st: a, check: a === "ok" }) }), j = await r.json();
      if (!r.ok) throw new Error(j.error);
      S.items.find(i => i.k === k).st = a; render();
    }
  } catch (err) { alert("No se pudo: " + err.message); }
  if (document.contains(b)) b.disabled = false;
});
if (S.key) load();
