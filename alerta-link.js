// Alerta de volume com problema (Brenda 03/12): quando a transportadora responde no link com motivo ou observação de
// extravio, avaria ou falta de volume, aparece um aviso no canto da tela (com som e notificação do navegador).
// Ligado sozinho para o login logistica07 (Eduardo); qualquer um pode ligar/desligar no menu da conta. "Visto" fica neste navegador.
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ls = { get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} } };
  const K_ON = "painel.alertaLink", K_VISTO = "painel.alertaLinkVisto";
  const PAL = /extravi|avari|falta\s+de\s+vol|faltando\s+vol|volume\s+faltante|faltou\s+vol/i;
  const MOT = ["Avaria", "Extravio", "Falta de volumes"];
  let email = "", itens = [], jaAvisados = new Set(), timer = null;
  const ligado = () => { const v = ls.get(K_ON, null); return v == null ? /logistica07/i.test(email) : !!v; };
  const memVisto = new Set();   // se o navegador não deixar guardar, vale até recarregar
  const vistos = () => new Set([...ls.get(K_VISTO, []), ...memVisto]);
  const quando = (ts) => new Date(ts).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", " às");

  const css = document.createElement("style");
  css.textContent = `#al-link{position:fixed;right:16px;bottom:16px;z-index:9999;width:min(420px,calc(100vw - 32px));max-height:60vh;overflow:auto;background:#fff;border:3px solid #c62828;border-radius:12px;box-shadow:0 8px 28px rgba(0,0,0,.3);font:14px system-ui,sans-serif;color:#222}
#al-link .al-top{position:sticky;top:0;background:#c62828;color:#fff;padding:10px 12px;font-weight:700;display:flex;gap:8px;align-items:center}
#al-link .al-top span{flex:1}#al-link .al-top button{background:#fff;color:#c62828;border:0;border-radius:6px;padding:4px 8px;font-weight:700;cursor:pointer}
#al-link .al-it{padding:10px 12px;border-bottom:1px solid #eee}#al-link .al-it b{color:#c62828}
#al-link .al-it .al-obs{margin:4px 0;white-space:pre-wrap;background:#fff5f5;border-radius:6px;padding:6px}
#al-link .al-it button{border:1px solid #c62828;background:#fff;color:#c62828;border-radius:6px;padding:3px 8px;cursor:pointer}
#al-link.al-pisca{animation:alPisca 1s 6}@keyframes alPisca{50%{box-shadow:0 0 0 6px rgba(198,40,40,.45)}}
#al-link.al-ok{border-color:#2e7d32;width:auto;max-width:min(420px,calc(100vw - 32px))}#al-link.al-ok .al-top{background:#2e7d32}#al-link.al-ok .al-top button{color:#2e7d32}
#al-link.al-min{width:auto;max-width:min(420px,calc(100vw - 32px))}#al-link .al-top{font-size:13px}`;
  document.head.appendChild(css);

  function som() { try { const a = new (window.AudioContext || window.webkitAudioContext)(); [0, .35].forEach((t) => { const o = a.createOscillator(), g = a.createGain(); o.frequency.value = 880; o.connect(g); g.connect(a.destination); g.gain.setValueAtTime(.2, a.currentTime + t); g.gain.exponentialRampToValueAtTime(.001, a.currentTime + t + .3); o.start(a.currentTime + t); o.stop(a.currentTime + t + .3); }); } catch (_) {} }
  function notificar(novos) {
    try { if (window.Notification && Notification.permission === "granted") { const x = novos[0]; new Notification(`⚠ ${novos.length > 1 ? novos.length + " retornos" : "Retorno"} com problema de volume`, { body: `${x.transportadora || ""} · NF ${x.nf || x.pedido} · ${x.motivo || ""}`.slice(0, 120), tag: "al-link" }); } } catch (_) {}
  }
  // Brenda 03/12: o quadro fica sempre na tela (quando ligado); dá para diminuir (vira uma barrinha) e aumentar de novo. Aviso novo abre sozinho.
  const K_MIN = "painel.alertaLinkMin";
  let mini = !!ls.get(K_MIN, false);
  function desenhar() {
    const v = vistos(), L = itens.filter((x) => !v.has(x.id));
    let box = $("al-link");
    if (!ligado()) { if (box) box.remove(); return; }
    if (!box) { box = document.createElement("div"); box.id = "al-link"; document.body.appendChild(box); }
    box.classList.toggle("al-ok", !L.length); box.classList.toggle("al-min", mini);
    const tit = L.length ? `⚠ ${L.length} retorno${L.length > 1 ? "s" : ""} com problema de volume` : "✓ Nenhum extravio/avaria/falta de volume novo";
    box.innerHTML = `<div class="al-top"><span>${tit}</span>${L.length > 1 && !mini ? '<button data-al-todos type="button">✓ Vi todos</button>' : ""}<button data-al-min type="button" title="${mini ? "Aumentar" : "Diminuir"}">${mini ? "▴" : "▾"}</button></div>` +
      (mini ? "" : L.map((x) => `<div class="al-it"><div><b>${esc(x.motivo || "Observação")}</b> · ${esc(x.transportadora || "")}</div>
        <div>NF ${esc(x.nf || "-")} · pedido ${esc(x.pedido)}${x.sku ? " · SKU " + esc(x.sku) : ""} · ${esc(quando(x.em))}</div>
        ${x.obs ? `<div class="al-obs">${esc(x.obs)}</div>` : ""}<button data-al-visto="${x.id}" type="button">✓ Visto</button></div>`).join(""));
  }
  function marcar(ids) { const v = vistos(); ids.forEach((i) => { v.add(i); memVisto.add(i); }); ls.set(K_VISTO, [...v].slice(-800)); desenhar(); }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-al-visto]"); if (b) return marcar([Number(b.dataset.alVisto)]);
    if (e.target.closest("[data-al-todos]")) return marcar(itens.map((x) => x.id));
    if (e.target.closest("[data-al-min]")) { mini = !mini; ls.set(K_MIN, mini); return desenhar(); }
    if (e.target.closest("[data-al-onoff]")) { ls.set(K_ON, !ligado()); rotulo(); if (ligado()) { try { window.Notification && Notification.permission === "default" && Notification.requestPermission(); } catch (_) {} buscar(); } else desenhar(); }
  });
  function rotulo() { const b = document.querySelector("[data-al-onoff]"); if (b) b.textContent = ligado() ? "🔔 Alerta de extravio/avaria: ligado" : "🔕 Alerta de extravio/avaria: desligado"; }

  async function buscar() {
    const sb = window.__sb; if (!sb || !ligado()) return;
    const desde = new Date(Date.now() - 3 * 864e5).toISOString();
    const { data, error } = await sb.from("link_respostas").select("id,pedido,nf,transportadora,motivo,sku,obs,em")
      .gte("em", desde).or(`motivo.in.(${MOT.map((m) => `"${m}"`).join(",")}),obs.ilike.*extravi*,obs.ilike.*avari*,obs.ilike.*falta*vol*,obs.ilike.*faltando*vol*,obs.ilike.*faltou*vol*,obs.ilike.*volume*faltante*`)
      .order("em", { ascending: false }).limit(200);
    if (error || !data) return;
    let I = data.filter((x) => MOT.includes(x.motivo) || PAL.test(x.obs || ""));
    // Brenda 03/12: pedido já entregue ou cancelado (arquivo Intelipost ou status da base) não aparece mais no quadro
    const peds = [...new Set(I.map((x) => x.pedido))];
    if (peds.length) {
      const fech = new Set();
      const [f, b] = await Promise.all([sb.from("intelipost_fechados").select("pedido,status").in("pedido", peds), sb.from("base_pedidos").select("pedido,status_intelipost").in("pedido", peds)]);
      (f.data || []).forEach((r) => fech.add(r.pedido));
      (b.data || []).forEach((r) => { if (/entreg|cancel/i.test(r.status_intelipost || "")) fech.add(r.pedido); });
      I = I.filter((x) => !fech.has(x.pedido));
    }
    itens = I;
    const v = vistos(), novos = itens.filter((x) => !v.has(x.id) && !jaAvisados.has(x.id));
    novos.forEach((x) => jaAvisados.add(x.id));
    if (novos.length && mini) { mini = false; ls.set(K_MIN, false); }   // aviso novo abre o quadro
    desenhar();
    if (novos.length) { som(); notificar(novos); const box = $("al-link"); if (box) { box.classList.remove("al-pisca"); void box.offsetWidth; box.classList.add("al-pisca"); } }
  }
  async function iniciar() {
    const sb = window.__sb; if (!sb) return setTimeout(iniciar, 1000);
    const { data } = await sb.auth.getSession(); email = data?.session?.user?.email || "";
    if (!email) return setTimeout(iniciar, 3000);
    rotulo();
    if (ligado()) { try { window.Notification && Notification.permission === "default" && Notification.requestPermission(); } catch (_) {} }
    buscar(); clearInterval(timer); timer = setInterval(buscar, 60000);
  }
  iniciar();
})();
