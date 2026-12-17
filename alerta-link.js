// 🔔 Central de alertas (Brenda 03/12): um quadro no canto da tela, em todas as abas, que junta os alertas do painel.
//  1) 📦 Volume com problema: transportadora respondeu no link com extravio, avaria ou falta de volume (padrão: ligado só no login logistica07).
//  2) ⏰ Rota de amanhã: às 11h (seg–sex) lembra de pedir às TPs quantas notas saem em rota amanhã (padrão: ligado, menos no logistica07).
// Cada alerta liga/desliga no menu da conta. Quadro sempre visível, pode diminuir; alerta novo abre sozinho, com bipe e notificação.
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ls = { get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} } };
  const K_VOL = "painel.alertaLink", K_VISTO = "painel.alertaLinkVisto", K_MIN = "painel.alertaLinkMin", K_ROTA = "painel.alertaRota", K_ROTA_OK = "painel.alertaRotaFeito", K_ROTA_ADIA = "painel.alertaRotaAdia";
  const PAL = /extravi|avari|falta\s+de\s+vol|faltando\s+vol|volume\s+faltante|faltou\s+vol/i;
  const MOT = ["Avaria", "Extravio", "Falta de volumes"];
  const HORA_ROTA = 11, SEM_SINO = true;
  let email = "", itens = [], jaAvisados = new Set(), rotaAvisada = "", timer = null, mini = !!ls.get(K_MIN, false);
  const eEdu = () => /logistica07/i.test(email);
  const volOn = () => { const v = ls.get(K_VOL, null); return v == null ? eEdu() : !!v; };
  const rotaOn = () => { const v = ls.get(K_ROTA, null); return v == null ? !eEdu() : !!v; };
  const algumOn = () => volOn() || rotaOn();
  const memVisto = new Set();
  const vistos = () => new Set([...ls.get(K_VISTO, []), ...memVisto]);
  const quando = (ts) => new Date(ts).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", " às");
  const agoraBR = () => { const d = new Date(Date.now() - 3 * 3600e3); return { dia: d.toISOString().slice(0, 10), hora: d.getUTCHours(), sem: d.getUTCDay() }; };
  const rotaPendente = () => { if (!rotaOn()) return false; const a = agoraBR(); if (a.sem === 0 || a.sem === 6 || a.hora < HORA_ROTA) return false;
    if (ls.get(K_ROTA_OK, "") === a.dia) return false; const ad = +ls.get(K_ROTA_ADIA, 0); return !(ad && Date.now() < ad); };

  const css = document.createElement("style");
  css.textContent = `#al-central{position:fixed;right:16px;bottom:16px;z-index:9999;display:flex;flex-direction:column;align-items:flex-end;gap:8px;max-height:calc(100vh - 32px);font:14px system-ui,sans-serif;color:#222}
.al-sino{position:relative;width:44px;height:44px;border-radius:50%;border:1px solid #d6dbe6;background:#fff;box-shadow:0 3px 10px rgba(0,0,0,.18);font-size:20px;cursor:pointer;opacity:.75}
.al-sino:hover,.al-sino.al-tem{opacity:1}.al-sino.al-tem{border-color:#c62828}
.al-sino .al-n{position:absolute;top:-4px;right:-4px;min-width:18px;height:18px;border-radius:9px;background:#c62828;color:#fff;font-size:11px;font-weight:700;line-height:18px;padding:0 4px}
.al-sino.al-balanca{animation:alBal .5s 6}@keyframes alBal{25%{transform:rotate(-15deg)}75%{transform:rotate(15deg)}}
.al-box{width:min(380px,calc(100vw - 32px));max-height:40vh;overflow:auto;background:#fff;border:1px solid #e3b3b0;border-radius:10px;box-shadow:0 6px 20px rgba(0,0,0,.18)}
.al-box .al-top{position:sticky;top:0;background:#fdecec;color:#8f1d1d;padding:7px 10px;font-weight:700;font-size:12.5px;display:flex;gap:8px;align-items:center}
.al-box .al-top span{flex:1}.al-box .al-top button{background:#fff;color:#8f1d1d;border:1px solid #e3b3b0;border-radius:6px;padding:2px 7px;font-size:12px;cursor:pointer}
.al-box .al-it{padding:8px 10px;border-top:1px solid #f0f0f0;font-size:13px}.al-box .al-it b{color:#8f1d1d}
.al-box .al-obs{margin:4px 0;white-space:pre-wrap;background:#fafafa;border-radius:6px;padding:5px;font-size:12.5px}
.al-box .al-it button{border:1px solid #ccc;background:#fff;color:#333;border-radius:6px;padding:2px 8px;font-size:12px;cursor:pointer;margin:4px 4px 0 0}
#al-rota{border-color:#ecd28a}#al-rota .al-top{background:#fff6dc;color:#7a5200}#al-rota .al-it b{color:#7a5200}#al-rota .al-pri{background:#f5c542;border-color:#f5c542;color:#1f2a44;font-weight:700}
.al-box.al-ok{border-color:#b7dfc0}.al-box.al-ok .al-top{background:#eaf7ee;color:#1e6b34}`;
  document.head.appendChild(css);

  function som() { try { const a = new (window.AudioContext || window.webkitAudioContext)(); [0, .35].forEach((t) => { const o = a.createOscillator(), g = a.createGain(); o.frequency.value = 880; o.connect(g); g.connect(a.destination); g.gain.setValueAtTime(.2, a.currentTime + t); g.gain.exponentialRampToValueAtTime(.001, a.currentTime + t + .3); o.start(a.currentTime + t); o.stop(a.currentTime + t + .3); }); } catch (_) {} }
  function notif(tit, corpo) { try { if (window.Notification && Notification.permission === "granted") new Notification(tit, { body: String(corpo).slice(0, 140), tag: "al-central" }); } catch (_) {} }
  function abrir() { desenhar(); const b = document.querySelector("#al-central .al-sino"); if (b) { b.classList.remove("al-balanca"); void b.offsetWidth; b.classList.add("al-balanca"); } }

  // Brenda 03/12: cada alerta no seu próprio quadrinho, empilhados no canto (cada um diminui sozinho)
  let miniR = !!ls.get(K_MIN + "R", false);
  function caixa(id) { let c = $("al-central"); if (!c) { c = document.createElement("div"); c.id = "al-central"; document.body.appendChild(c); }
    let b = $(id); if (!b) { b = document.createElement("div"); b.id = id; b.className = "al-box"; id === "al-rota" ? c.prepend(b) : c.appendChild(b); } return b; }
  // Brenda 03/12 (18h): "ficou muito poluída" → só um sininho pequeno no canto com o número de pendências;
  // clicar abre os quadrinhos (separados). Alerta novo faz o sino balançar, não abre nada sozinho.
  let aberto = false;
  function desenhar() {
    if (document.body.dataset.perfil === "sac") { const c = $("al-central"); if (c) c.innerHTML = ""; return; }
    let c = $("al-central");
    if (!email || !algumOn()) { if (c) c.remove(); return; }
    if (!c) { c = document.createElement("div"); c.id = "al-central"; document.body.appendChild(c); }
    const v = vistos(), V = volOn() ? itens.filter((x) => !v.has(x.id)) : [], R = rotaPendente(), n = V.length + (R ? 1 : 0);
    let h = "";
    if (aberto) {
      if (R) h += `<div class="al-box" id="al-rota"><div class="al-top"><span>⏰ Rota de hoje · cobrar as transportadoras</span></div>
        <div class="al-it al-rota"><div><b>Lembrete das ${HORA_ROTA}h: perguntar às transportadoras quantas notas nossas saem em rota hoje</b></div>
        <div>Em Preventivo › 📨 Retornos dos links, botão <b>📦 Rota de hoje</b> de cada transportadora.</div>
        <button class="al-pri" data-al-rota-abrir type="button">Abrir as transportadoras</button><button data-al-rota-ok type="button">✓ Enviei hoje</button><button data-al-rota-adia type="button">Lembrar em 30 min</button></div></div>`;
      if (V.length) h += `<div class="al-box" id="al-link"><div class="al-top"><span>⚠ ${V.length} retorno${V.length > 1 ? "s" : ""} com problema de volume</span>${V.length > 1 ? '<button data-al-todos type="button">✓ Vi todos</button>' : ""}</div>` +
        V.map((x) => `<div class="al-it"><div><b>${esc(x.motivo || "Observação")}</b> · ${esc(x.transportadora || "")}</div>
        <div>NF ${esc(x.nf || "-")} · pedido ${esc(x.pedido)}${x.sku ? " · SKU " + esc(x.sku) : ""} · ${esc(quando(x.em))}</div>
        ${x.obs ? `<div class="al-obs">${esc(x.obs)}</div>` : ""}<button data-al-visto="${x.id}" type="button">✓ Visto</button></div>`).join("") + "</div>";
      if (!n) h += `<div class="al-box al-ok"><div class="al-top"><span>✓ Nenhum alerta pendente</span></div></div>`;
    }
    h += `<button type="button" class="al-sino${n ? " al-tem" : ""}" data-al-sino title="Central de alertas">🔔${n ? `<span class="al-n">${n}</span>` : ""}</button>`;
    c.innerHTML = h;
  }
  window.__alertaRedesenhar = () => { memVisto.clear(); desenhar(); };   // aba Chamados de rastreio (chamados.js) marca/desmarca
  function marcar(ids) { const v = vistos(); ids.forEach((i) => { v.add(i); memVisto.add(i); }); ls.set(K_VISTO, [...v].slice(-800)); desenhar(); }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-al-visto]"); if (b) return marcar([Number(b.dataset.alVisto)]);
    if (e.target.closest("[data-al-todos]")) return marcar(itens.map((x) => x.id));
    if (e.target.closest("[data-al-sino]")) { aberto = !aberto; return desenhar(); }
    if (aberto && !e.target.closest("#al-central") && !e.target.closest("[data-al-onoff]")) { aberto = false; desenhar(); }
    if (e.target.closest("[data-al-rota-ok]")) { ls.set(K_ROTA_OK, agoraBR().dia); return desenhar(); }
    if (e.target.closest("[data-al-rota-adia]")) { ls.set(K_ROTA_ADIA, Date.now() + 30 * 60000); rotaAvisada = ""; return desenhar(); }
    if (e.target.closest("[data-al-rota-abrir]")) { const pv = document.querySelector('.menu-item[data-pagina="preventivo"]'); if (pv) pv.click(); setTimeout(() => { const r = $("btn-pv-retlink"); if (r) r.click(); setTimeout(() => { const t = $("rl-tp"); if (t) t.scrollIntoView({ behavior: "smooth", block: "center" }); }, 1500); }, 300); return; }
    const on = e.target.closest("[data-al-onoff]"); if (on) { const k = on.dataset.alOnoff === "rota" ? K_ROTA : K_VOL; ls.set(k, !(k === K_ROTA ? rotaOn() : volOn())); rotulo(); pedirNotif(); buscar(); }
  });
  function rotulo() {
    document.querySelectorAll("[data-al-onoff]").forEach((b) => { const r = b.dataset.alOnoff === "rota", on = r ? rotaOn() : volOn();
      b.textContent = r ? `${on ? "⏰" : "🔕"} Lembrete 11h · rota de hoje: ${on ? "ligado" : "desligado"}` : `${on ? "🔔" : "🔕"} Alerta de extravio/avaria: ${on ? "ligado" : "desligado"}`; });
  }
  const pedirNotif = () => { try { algumOn() && window.Notification && Notification.permission === "default" && Notification.requestPermission(); } catch (_) {} };

  async function buscar() {
    const sb = window.__sb; if (!sb || !email || document.body.dataset.perfil === "sac") return;   // SAC não recebe alertas (Brenda 04/12)
    // ⏰ rota de amanhã
    const a = agoraBR();
    if (rotaPendente() && rotaAvisada !== a.dia) { rotaAvisada = a.dia; som(); notif("⏰ Rota de hoje", "Perguntar às transportadoras quantas notas saem em rota hoje."); abrir(); }
    // 📦 volume com problema
    if (volOn()) {
      const desde = new Date(Date.now() - 3 * 864e5).toISOString();
      const { data, error } = await sb.from("link_respostas").select("id,pedido,nf,transportadora,motivo,sku,obs,em")
        .gte("em", desde).or(`motivo.in.(${MOT.map((m) => `"${m}"`).join(",")}),obs.ilike.*extravi*,obs.ilike.*avari*,obs.ilike.*falta*vol*,obs.ilike.*faltando*vol*,obs.ilike.*faltou*vol*,obs.ilike.*volume*faltante*`)
        .order("em", { ascending: false }).limit(200);
      if (!error && data) {
        let I = data.filter((x) => MOT.includes(x.motivo) || PAL.test(x.obs || ""));
        const peds = [...new Set(I.map((x) => x.pedido))];   // pedido entregue/cancelado sai (Brenda 03/12)
        if (peds.length) { const fech = new Set();
          const [f, b] = await Promise.all([sb.from("intelipost_fechados").select("pedido,status").in("pedido", peds), sb.from("base_pedidos").select("pedido,status_intelipost").in("pedido", peds)]);
          (f.data || []).forEach((r) => fech.add(r.pedido)); (b.data || []).forEach((r) => { if (/entreg|cancel/i.test(r.status_intelipost || "")) fech.add(r.pedido); });
          I = I.filter((x) => !fech.has(x.pedido)); }
        itens = I;
        const v = vistos(), novos = itens.filter((x) => !v.has(x.id) && !jaAvisados.has(x.id)); novos.forEach((x) => jaAvisados.add(x.id));
        if (novos.length) { som(); notif(`⚠ ${novos.length > 1 ? novos.length + " retornos" : "Retorno"} com problema de volume`, `${novos[0].transportadora || ""} · NF ${novos[0].nf || novos[0].pedido} · ${novos[0].motivo || ""}`); abrir(); return; }
      }
    } else itens = [];
    desenhar();
  }
  async function iniciar() {
    if (SEM_SINO) return;   // Brenda 17/12: sininho saiu da tela; o número fica na aba Reposições › Chamados de rastreio (chamados.js)
    const sb = window.__sb; if (!sb) return setTimeout(iniciar, 1000);
    const { data } = await sb.auth.getSession(); email = data?.session?.user?.email || "";
    if (!email) return setTimeout(iniciar, 3000);
    rotulo(); pedirNotif();
    buscar(); clearInterval(timer); timer = setInterval(buscar, 60000);
  }
  iniciar();
})();
