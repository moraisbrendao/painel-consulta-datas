// 🔔 Chamados de rastreio · verificar (Brenda 14/12): a visão do sininho numa aba de Reposições.
// Retornos dos links das transportadoras com extravio, avaria ou falta de volume, separados para verificar.
// "Verificado" usa a mesma marca do sininho (localStorage painel.alertaLinkVisto): marcar aqui some do sino e vice-versa.
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const K_VISTO = "painel.alertaLinkVisto";
  const PAL = /extravi|avari|falta\s+de\s+vol|faltando\s+vol|volume\s+faltante|faltou\s+vol/i;
  const MOT = ["Avaria", "Extravio", "Falta de volumes"];
  const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  // Brenda 17/12: observação do caso + histórico compartilhado (tabela chamados_hist, parte 133); "Verificado" também vale para todos
  let H = [], hBusca = "", semTabela = false;
  const ultVer = () => { const m = new Map(); [...H].reverse().forEach((h) => { if (h.acao === "verificado" || h.acao === "finalizado") m.set(h.caso, true); else if (h.acao === "desfeito") m.set(h.caso, false); }); return m; };
  // Brenda 17/12: Finalizado é um passo depois de Verificado (os dois saem dos pendentes)
  const finais = () => { const m = new Map(); [...H].reverse().forEach((h) => { if (["verificado", "finalizado", "desfeito"].includes(h.acao)) m.set(h.caso, h.acao === "finalizado"); }); const f = new Set([...m].filter((e) => e[1]).map((e) => e[0]));
    auto().forEach((v, k) => { if (v === "fim") f.add(k); }); return f; };
  // Brenda 18/12: lugar automático a cada atualização: pedido entregue/cancelado → Finalizado; com ticket de reposição → Verificado.
  // O que a pessoa mexer à mão no caso vale mais (exceto entregue/cancelado, que só sai de Finalizado se ela puxar de volta).
  const ultMan = () => { const m = new Map(); [...H].reverse().forEach((h) => { if (["verificado", "finalizado", "desfeito", "trat", "novo"].includes(h.acao)) m.set(h.caso, h.acao); }); return m; };
  const auto = () => { const m = ultMan(), r = new Map(); itens.forEach((x) => { const id = String(x.id), u = m.get(id);
      const cliCancelou = x.repo && fechado(x.repo.status) && x.cancAberto;
      if ((x.fechou || cliCancelou) && !["desfeito", "trat", "novo"].includes(u)) r.set(id, "fim"); else if (x.repo && !u) r.set(id, "ver"); }); return r; };
  const vistos0 = () => { const s = new Set(lsGet(K_VISTO, []).map(String)); ultVer().forEach((v, k) => (v ? s.add(k) : s.delete(k))); return s; };
  const vistos = () => { const s = vistos0(); auto().forEach((v, k) => s.add(k)); return s; };
  async function lerHist() { const sb = window.__sb; if (!sb) return;
    const { data, error } = await sb.from("chamados_hist").select("*").order("em", { ascending: false }).limit(5000);
    if (error) { semTabela = /chamados_hist|does not exist|schema cache/i.test(error.message); return; } semTabela = false; H = data || []; }
  async function gravarHist(x, acao, texto) { const sb = window.__sb;
    const { data, error } = await sb.from("chamados_hist").insert({ caso: String(x.id), pedido: x.pedido || null, nf: x.nf || null, tipo: x.tipo || null, transportadora: x.transportadora || null, fonte: x.fonte || null, acao, texto: texto || null }).select().single();
    if (error) { (window.toast || alert)(/chamados_hist|does not exist|schema cache/i.test(error.message) ? "Falta rodar a parte 133 no Supabase para guardar o histórico." : "Não salvou: " + error.message, true); return false; }
    H.unshift(data); return true; }
  const quem = (e) => String(e || "").split("@")[0];
  const brH = (ts) => new Date(ts).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "");
  const quando = (ts) => new Date(ts).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "");
  const tipo = (x) => MOT.includes(x.motivo) ? x.motivo : MOT.includes(x.tipo) ? x.tipo : /extravi|roubad/i.test(x.obs || "") ? "Extravio" : /avari/i.test(x.obs || "") ? "Avaria" : "Falta de volumes";
  let itens = [], dias = 30, card = "pend", tp = "", busca = "", carregando = false, montado = false;
  // Brenda 17/12 (v=640): "Radar de chamados" — visão BI escura com quadro por etapa, linha do tempo e mapa de calor
  let vista = lsGet("painel.ch.vista", "quadro"), fTipo = "", fDia = "", fFonte = "", hmTodas = false, verTodosOk = false;
  const COR = { Extravio: "var(--ch-ext)", Avaria: "var(--ch-ava)", "Falta de volumes": "var(--ch-fal)" };
  const ICO = { Extravio: "📦", Avaria: "💥", "Falta de volumes": "🧩" };
  const idade = (x) => Math.max(0, Math.floor((Date.now() - new Date(x.em).getTime()) / 864e5));
  const corIdade = (d) => d >= 7 ? "r" : d >= 3 ? "a" : "v";
  const diaDe = (x) => { const t = new Date(x.em); return isNaN(t) ? "" : new Date(t.getTime() - 3 * 36e5).toISOString().slice(0, 10); };
  const ddmm = (d) => d.slice(8, 10) + "/" + d.slice(5, 7);
  // Brenda 17/12: o id do Rastreio/Intelipost muda quando muda o evento → a anotação também vale pelo pedido + fonte
  const evDe = (id, acoes) => { const x = typeof id === "object" ? id : itens.find((i) => String(i.id) === String(id)), k = String(x ? x.id : id);
    return H.filter((h) => acoes.includes(h.acao) && (h.caso === k || (x && x.ids && x.ids.includes(h.caso)) || (x && x.fonte !== "Link" && h.pedido && h.pedido === x.pedido && (h.fonte || "") === (x.fonte || "")))); };
  const obsDe = (id) => evDe(id, ["obs"]);
  // Brenda 17/12: "rastreio não mudou" → volta para Novos mas as anotações ficam; nova anotação (ou 🛠) depois disso = em tratativa de novo
  const emTrat = (x) => { const n = evDe(x, ["novo"])[0], ult = n ? n.em : ""; return evDe(x, ["obs", "trat"]).some((h) => h.em > ult) || (!!x.repo && !n); };

  function montar() {
    const box = $("rp-chamados"); if (!box || montado) return; montado = true;
    box.innerHTML = `<div class="ch-bi">
      <header class="ch-top"><div class="ch-tit"><span class="ch-radar" aria-hidden="true"><i></i></span><div><h1>Radar de chamados</h1>
        <p>Extravio, avaria e falta de volume vindos dos <b>links</b>, do <b>rastreio da transportadora</b> e da <b>Intelipost</b>. Entregue ou cancelado sai sozinho.</p></div></div>
        <div class="ch-ctl"><select id="ch-dias" aria-label="Período"><option value="3">3 dias</option><option value="7">7 dias</option><option value="30" selected>30 dias</option><option value="90">90 dias</option></select>
        <select id="ch-tp" aria-label="Transportadora"><option value="">Todas as transportadoras</option></select>
        <input id="ch-busca" type="search" placeholder="NF, pedido ou texto" aria-label="Buscar">
        <div class="ch-seg" role="group" aria-label="Visão"><button type="button" data-ch-vista="quadro">▦ Quadro</button><button type="button" data-ch-vista="lista">☰ Lista</button></div>
        <button id="ch-atualizar" class="ch-ic" type="button" title="Atualizar">↻</button></div></header>
      <div class="ch-kpis" id="ch-cards"></div>
      <div class="ch-chips" id="ch-chips"></div>
      <div class="ch-insights" id="ch-ins"></div>
      <div class="ch-g2"><div class="ch-col"><section class="ch-pn"><div class="ch-pn-h"><h3>Entradas por dia</h3><span class="ch-leg" id="ch-leg"></span></div><div id="ch-tl"></div><small class="ch-tl-nota">Casos pelo dia em que chegaram, por motivo (não muda quando você verifica).</small></section>
        <section class="ch-pn"><div class="ch-pn-h"><h3>Saídas por dia</h3><span class="ch-leg" id="ch-leg2"></span></div><div id="ch-tl2"></div><small class="ch-tl-nota" id="ch-tl2-nota"></small></section></div>
        <section class="ch-pn"><div class="ch-pn-h"><h3>Mapa de calor · pendentes</h3><span id="ch-fontes" class="ch-fontes"></span></div><div id="ch-hm"></div></section></div>
      <section class="ch-pn" id="ch-quadro-box"><div class="ch-pn-h"><h3>Quadro de casos</h3><small>do mais antigo para o mais novo · anote o que fez e marque ✓ quando resolver</small></div><div class="ch-board" id="ch-board"></div></section>
      <section class="ch-pn" id="ch-lista-box"><div class="tabela-wrap"><table class="tabela-pedidos ch-tab" id="ch-tab"><thead><tr><th>Quando</th><th>Idade</th><th>Fonte</th><th>Tipo</th><th>Transportadora</th><th>NF</th><th>Pedido</th><th>SKU</th><th>Observação da transportadora</th><th>Ticket de reposição</th><th>Situação</th><th style="min-width:260px">O que eu fiz (fica no histórico)</th></tr></thead><tbody></tbody></table></div></section>
      <p id="ch-vazio" class="ch-vazio" hidden></p>
      <section class="ch-pn"><div class="ch-pn-h"><h3>🗂 Histórico de tratativas</h3><div class="ch-ctl"><input id="ch-h-busca" type="search" placeholder="NF, pedido ou texto" aria-label="Buscar no histórico"> <button id="ch-h-xl" class="ch-ic" type="button" title="Baixar Excel">⬇ Excel</button></div></div>
        <div class="tabela-wrap" style="max-height:380px"><table class="tabela-pedidos ch-tab" id="ch-h-tab"><thead><tr><th>Quando</th><th>Quem</th><th>NF</th><th>Pedido</th><th>Tipo</th><th>Transportadora</th><th>O que foi feito</th><th>Mover caso</th></tr></thead><tbody></tbody></table></div>
        <p id="ch-h-vazio" class="ch-vazio" hidden></p></section></div>`;
    $("ch-dias").addEventListener("change", (e) => { dias = +e.target.value; fDia = ""; buscar(); });
    $("ch-tp").addEventListener("change", (e) => { tp = e.target.value; desenhar(); });
    $("ch-busca").addEventListener("input", (e) => { busca = e.target.value.trim().toLowerCase(); desenhar(); });
    $("ch-atualizar").addEventListener("click", buscar);
    $("ch-h-busca").addEventListener("input", (e) => { hBusca = e.target.value.trim().toLowerCase(); desenharHist(); });
    $("ch-h-xl").addEventListener("click", () => { if (!window.XLSX) return;
      const L = histFiltrado().map((h) => ({ Quando: brH(h.em), Quem: quem(h.por), NF: h.nf || "", Pedido: h.pedido || "", Tipo: h.tipo || "", Transportadora: h.transportadora || "", Fonte: h.fonte || "", "O que foi feito": rotAcao(h) }));
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(L), "Histórico"); XLSX.writeFile(wb, `chamados_historico_${new Date().toISOString().slice(0, 10)}.xlsx`); });
    box.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.dataset && e.target.dataset.chObs) { const b = box.querySelector(`[data-ch-obs-ok="${CSS.escape(e.target.dataset.chObs)}"]`); if (b) b.click(); } });
    box.addEventListener("click", (e) => {
      const sw = e.target.closest("[data-ch-ssw]"); if (sw) { if (window.__abrirSSW) window.__abrirSSW(sw.dataset.chSsw, sw.dataset.transp, sw.dataset.pedido); return; }
      const vs = e.target.closest("[data-ch-vista]"); if (vs) { vista = vs.dataset.chVista; lsSet("painel.ch.vista", vista); return desenhar(); }
      const c = e.target.closest("[data-ch-card]"); if (c) { card = c.dataset.chCard; if (card === "pend") fTipo = ""; if (card === "tk") card = vista === "quadro" ? "trat" : "tk";
        if (vista === "quadro") { desenhar(); const col = box.querySelector(`[data-ch-col="${card}"]`); if (col) col.scrollIntoView({ behavior: "smooth", block: "nearest" }); return; } return desenhar(); }
      const t = e.target.closest("[data-ch-tipo]"); if (t) { fTipo = fTipo === t.dataset.chTipo ? "" : t.dataset.chTipo; return desenhar(); }
      const dd = e.target.closest("[data-ch-dia]"); if (dd) { fDia = fDia === dd.dataset.chDia ? "" : dd.dataset.chDia; return desenhar(); }
      const ff = e.target.closest("[data-ch-fonte]"); if (ff) { fFonte = fFonte === ff.dataset.chFonte ? "" : ff.dataset.chFonte; return desenhar(); }
      const hc = e.target.closest("[data-ch-hm]"); if (hc) { const [tr, ti] = JSON.parse(hc.dataset.chHm); const igual = tp === tr && fTipo === ti; tp = igual ? "" : tr; fTipo = igual ? "" : ti;
        const sel = $("ch-tp"); if (sel) sel.value = tp; return desenhar(); }
      if (e.target.closest("[data-ch-hm-todas]")) { hmTodas = !hmTodas; return desenhar(); }
      if (e.target.closest("[data-ch-ok-todos]")) { verTodosOk = !verTodosOk; return desenhar(); }
      const lp = e.target.closest("[data-ch-limpa]"); if (lp) { const k = lp.dataset.chLimpa;
        if (k === "tipo") fTipo = ""; else if (k === "dia") fDia = ""; else if (k === "fonte") fFonte = ""; else if (k === "tp") { tp = ""; $("ch-tp").value = ""; } else if (k === "busca") { busca = ""; $("ch-busca").value = ""; }
        else { fTipo = fDia = fFonte = tp = busca = ""; $("ch-tp").value = ""; $("ch-busca").value = ""; } return desenhar(); }
      // Brenda 17/12: verificado → volta direto para "Em tratativa" (grava no histórico)
      const vt = e.target.closest("[data-ch-trat]"); if (vt) {
        const id = String(vt.dataset.chTrat), x = itens.find((i) => String(i.id) === id); if (!x) return;
        const loc = new Set(lsGet(K_VISTO, []).map(String)); loc.delete(id); lsSet(K_VISTO, [...loc].slice(-800)); vt.disabled = true;
        gravarHist(x, "desfeito").then((ok) => ok ? gravarHist(x, "trat") : false).then(() => { badge(); desenhar(); }); return; }
      // Brenda 17/12: botões do Histórico e dos Novos → mandar para Em tratativa ou Finalizado
      const mv = e.target.closest("[data-ch-mv]"); if (mv) {
        const id = String(mv.dataset.caso), h = H.find((r) => r.caso === id), x = itens.find((i) => String(i.id) === id) || (h && { id, pedido: h.pedido, nf: h.nf, tipo: h.tipo, transportadora: h.transportadora, fonte: h.fonte });
        if (!x) return; mv.disabled = true; const loc = new Set(lsGet(K_VISTO, []).map(String)), era = vistos().has(id);
        const alvo = mv.dataset.chMv, eraFim = finais().has(id); alvo !== "trat" ? loc.add(id) : loc.delete(id); lsSet(K_VISTO, [...loc].slice(-800));
        const passos = alvo === "fim" ? (eraFim ? [] : ["finalizado"]) : alvo === "ver" ? (era && !eraFim ? [] : ["verificado"]) : [...(era ? ["desfeito"] : []), "trat"];
        passos.reduce((p, a) => p.then((ok) => ok !== false && gravarHist(x, a)), Promise.resolve(true)).then(() => { const dentro = itens.some((i) => String(i.id) === id); badge(); dentro ? desenhar() : buscar(); }); return; }
      const vn = e.target.closest("[data-ch-novo]"); if (vn) {
        const x = itens.find((i) => String(i.id) === String(vn.dataset.chNovo)); if (!x) return; vn.disabled = true;
        gravarHist(x, "novo").then(() => desenhar()); return; }
      const v = e.target.closest("[data-ch-ver]"); if (v) {
        const id = String(v.dataset.chVer), s = vistos(), era = s.has(id), x = itens.find((i) => String(i.id) === id);
        const loc = new Set(lsGet(K_VISTO, []).map(String)); era ? loc.delete(id) : loc.add(id); lsSet(K_VISTO, [...loc].slice(-800));
        const cd = v.closest(".ch-card"); if (cd && !era) cd.classList.add("saindo");
        if (x) gravarHist(x, era ? "desfeito" : "verificado").then(() => desenhar());
        return setTimeout(desenhar, cd && !era ? 260 : 0); }
      const g = e.target.closest("[data-ch-obs-ok]"); if (g) {
        const id = g.dataset.chObsOk, inp = box.querySelector(`[data-ch-obs="${CSS.escape(id)}"]`), t = (inp && inp.value || "").trim(), x = itens.find((i) => String(i.id) === id);
        if (!t || !x) return; g.disabled = true; gravarHist(x, "obs", t).then((ok) => { g.disabled = false; if (ok) { inp.value = ""; desenhar(); } }); return; }
      const hh = e.target.closest("[data-ch-hist]"); if (hh) { const d = hh.nextElementSibling; if (d) d.hidden = !d.hidden; return; }
    });
  }

  async function buscar() {
    const sb = window.__sb; if (!sb || carregando) return; carregando = true; await lerHist();
    if ($("ch-vazio")) { $("ch-vazio").hidden = false; $("ch-vazio").textContent = "Carregando…"; }
    try {
      const desde = new Date(Date.now() - dias * 864e5).toISOString();
      const { data, error } = await sb.from("link_respostas").select("id,pedido,nf,transportadora,motivo,sku,obs,em")
        .gte("em", desde).or(`motivo.in.(${MOT.map((m) => `"${m}"`).join(",")}),obs.ilike.*extravi*,obs.ilike.*avari*,obs.ilike.*falta*vol*,obs.ilike.*faltando*vol*,obs.ilike.*faltou*vol*,obs.ilike.*volume*faltante*`)
        .order("em", { ascending: false }).limit(2000);
      if (error) throw error;
      let I = (data || []).filter((x) => MOT.includes(x.motivo) || PAL.test(x.obs || "")).map((x) => ({ ...x, fonte: "Link" }));
      // Brenda 17/12: também o que aparece no rastreio da transportadora (Conferência SSW) e na Intelipost (micro status da base)
      const dDia = desde.slice(0, 10);
      const [rs, ip] = await Promise.all([
        sb.from("conferencia_ssw").select("pedido,nf,transportadora,ultimo_evento,data_evento,consultado_em").neq("situacao", "entregue")
          .or("ultimo_evento.ilike.*extravi*,ultimo_evento.ilike.*avari*,ultimo_evento.ilike.*roubad*,ultimo_evento.ilike.*falta de vol*,ultimo_evento.ilike.*falta c busca*,ultimo_evento.ilike.*diverg*volume*").limit(2000),
        sb.from("base_aberta_bi").select("pedido,nf,transportadora,micro_status,ultima_atualizacao").or("micro_status.ilike.*extravi*,micro_status.ilike.*avari*,micro_status.ilike.*falta de merc*,micro_status.ilike.*falta de vol*").limit(2000)]);
      (rs.data || []).filter((x) => !/VEICULO/i.test(x.ultimo_evento || "") && (!x.data_evento || x.data_evento >= dDia)).forEach((x) => I.push({ id: "r:" + x.pedido + ":" + (x.ultimo_evento || "").slice(0, 30), pedido: x.pedido, nf: x.nf,
        transportadora: x.transportadora, obs: x.ultimo_evento + (x.data_evento ? " · " + x.data_evento.split("-").reverse().join("/") : ""), em: x.data_evento ? x.data_evento + "T12:00:00" : x.consultado_em, fonte: "Rastreio" }));
      (ip.data || []).forEach((x) => I.push({ id: "i:" + x.pedido + ":" + (x.micro_status || "").slice(0, 30), pedido: x.pedido, nf: x.nf, transportadora: x.transportadora, obs: "Intelipost: " + x.micro_status,
        em: x.ultima_atualizacao || new Date().toISOString(), fonte: "Intelipost" }));
      // Brenda 17/12: caso com anotação e ainda não verificado nunca some do Radar (mesmo se saiu da fonte ou do período)
      const vv = vistos(), ja = new Set(I.map((x) => String(x.id))), jaPF = new Set(I.filter((x) => x.fonte !== "Link").map((x) => x.pedido + "|" + x.fonte)), presos = new Map();
      // + verificado no período: continua na coluna Verificados mesmo se o pedido já fechou (Brenda 17/12)
      H.filter((h) => (vv.has(h.caso) ? h.em >= desde : h.acao === "obs") && !ja.has(h.caso) && !(h.fonte !== "Link" && jaPF.has(h.pedido + "|" + h.fonte))).forEach((h) => {
        const a = presos.get(h.caso); if (!a) presos.set(h.caso, { id: h.caso, pedido: h.pedido, nf: h.nf, transportadora: h.transportadora, fonte: h.fonte || "Link", motivo: h.tipo, em: h.em, saiu: true });
        else if (h.em < a.em) a.em = h.em; });
      // o link guarda a data e o texto originais: busca de volta
      const pL = [...presos.values()].filter((x) => x.fonte === "Link" && /^\d+$/.test(x.id)).map((x) => x.id);
      if (pL.length) { const { data: dl } = await sb.from("link_respostas").select("id,obs,sku,em,motivo").in("id", pL); (dl || []).forEach((r) => { const x = presos.get(String(r.id)); if (x) Object.assign(x, { obs: r.obs, sku: r.sku, em: r.em, motivo: r.motivo || x.motivo }); }); }
      presos.forEach((x) => { if (!x.obs) x.obs = "Não aparece mais na fonte (" + x.fonte + ")."; I.push(x); });
      const peds = [...new Set(I.map((x) => x.pedido))], fech = new Set(), linkIP = new Map(), anyP = new Map();
      for (let i = 0; i < peds.length; i += 300) {
        const parte = peds.slice(i, i + 300);
        const [f, b] = await Promise.all([sb.from("intelipost_fechados").select("pedido").in("pedido", parte), sb.from("base_pedidos").select("pedido,status_intelipost,link_rastreio,id_any:extra->>id_any").in("pedido", parte)]);
        (f.data || []).forEach((r) => fech.add(r.pedido)); let bd = b.data; if (b.error) bd = (await sb.from("base_pedidos").select("pedido,status_intelipost,link_rastreio").in("pedido", parte)).data;
        (bd || []).forEach((r) => { if (/^https?:\/\//i.test(r.link_rastreio || "")) linkIP.set(r.pedido, r.link_rastreio); if (r.id_any) anyP.set(r.pedido, String(r.id_any).replace(/\.0+$/, "")); if (/\bentregue\b|cancelad/i.test(r.status_intelipost || "")) fech.add(r.pedido); });
      }
      itens = I.map((x) => ({ ...x, fechou: fech.has(x.pedido), tipo: tipo(x), linkIP: linkIP.get(x.pedido) || "", idAny: anyP.get(x.pedido) || "" }));
      // Brenda 18/12: mesma NF/pedido e mesmo tipo (respostas repetidas do link, rastreio + link…) vira um cartão só
      { const G = new Map(), ultH = new Map(); H.forEach((h) => { if (!ultH.has(h.caso)) ultH.set(h.caso, h.em); });   // H vem do mais novo para o mais antigo
        itens.forEach((x) => { const k = (String(x.pedido || "").trim() || String(x.nf || "").trim()) + "|" + x.tipo; if (!G.has(k)) G.set(k, []); G.get(k).push(x); });
        itens = [...G.values()].map((L) => { if (L.length === 1) return L[0];
          const rep = [...L].sort((a, b) => String(ultH.get(String(b.id)) || "").localeCompare(String(ultH.get(String(a.id)) || "")) || String(b.em || "").localeCompare(String(a.em || "")))[0];
          const obs = [...new Set(L.map((x) => String(x.obs || "").trim()).filter(Boolean))].join(" · ");
          return { ...rep, obs, ids: L.map((x) => String(x.id)), fontes: [...new Set(L.map((x) => x.fonte))], em: L.map((x) => x.em).sort()[0], saiu: L.every((x) => x.saiu) }; }); }
      await cruzarRepo(sb);
      badge();
      const sel = $("ch-tp"); if (!sel) { carregando = false; return; } const tps = [...new Set(itens.map((x) => x.transportadora || "—"))].sort();
      sel.innerHTML = `<option value="">Todas as transportadoras</option>` + tps.map((t) => `<option${t === tp ? " selected" : ""}>${esc(t)}</option>`).join("");
      if (tp && !tps.includes(tp)) tp = "";
    } catch (e) { itens = []; if (!$("ch-vazio")) { carregando = false; return; } $("ch-vazio").textContent = "Não consegui carregar: " + (e.message || e); carregando = false; return; }
    carregando = false; desenhar();
  }

  // Brenda 17/12: cruza com a planilha de Reposições (repo360) pela NF e pelo pedido → "já tem ticket de reposição"
  const nfN = (n) => String(n || "").trim().split(/[-\s/]/)[0].replace(/\D/g, "").replace(/^0+/, "");
  const fechado = (st) => /resolvid|encerrad|cancelad|finaliz|conclu|solved|closed/i.test(st || "");
  async function cruzarRepo(sb) {
    const P = [...new Set(itens.map((x) => String(x.pedido || "").trim()).filter(Boolean))], N = [...new Set(itens.map((x) => nfN(x.nf)).filter(Boolean))];
    const q = (v) => `"${String(v).replace(/["\\]/g, "")}"`, R = [];
    const campos = "ticket,id_any,pedido,nf_ticket,status,fila,tipo,tipo_repo,data_solic,nf_promob";
    for (let i = 0; i < Math.max(P.length, N.length); i += 150) {
      const ps = P.slice(i, i + 150).map(q).join(","), ns = N.slice(i, i + 150).map(q).join(",");
      const o = [ps && `pedido.in.(${ps})`, ps && `id_any.in.(${ps})`, ns && `nf_ticket.in.(${ns})`].filter(Boolean).join(",");
      if (!o) continue; const { data, error } = await sb.from("repo360").select(campos).or(o).limit(3000); if (error) return; R.push(...(data || []));
    }
    // NF da planilha pode vir com série ("123-4"): segunda busca pelo começo
    const achou = new Set(R.map((r) => nfN(r.nf_ticket))), falta = N.filter((n) => !achou.has(n));
    for (let i = 0; i < falta.length; i += 60) { const o = falta.slice(i, i + 60).map((n) => `nf_ticket.like.${n}-*`).join(",");
      const { data } = await sb.from("repo360").select(campos).or(o).limit(3000); R.push(...(data || [])); }
    const porP = new Map(), porN = new Map(), pega = (m, k, r) => { if (!k) return; const a = m.get(k); if (!a || (fechado(a.status) && !fechado(r.status)) || (fechado(a.status) === fechado(r.status) && (r.data_solic || "") > (a.data_solic || ""))) m.set(k, r); };
    R.forEach((r) => { pega(porP, String(r.pedido || "").trim(), r); pega(porP, String(r.id_any || "").trim(), r); pega(porN, nfN(r.nf_ticket), r); });
    itens.forEach((x) => { x.repo = porN.get(nfN(x.nf)) || porP.get(String(x.pedido || "").trim()) || null; });
    // Brenda 18/12: reposição recente pode ainda não estar na planilha de Reposições → procura também nos tickets abertos (detalhamento do topo)
    // Brenda 18/12: também nos tickets do detalhamento (todos os tickets da NF, com tipo e status de cada um)
    const nfsT = [...new Set(itens.filter((x) => x.nf).map((x) => String(x.nf).trim()))];
    const linhasTk = (t) => { const L = String(t.filas || "").split("\n").filter(Boolean).map((l) => { const p = l.split("\t");
        return { id: (p[0] || "").trim(), fila: p.slice(1).filter((q) => !/^[§¤]/.test(q)).join(" ").trim(), tipo: (p.find((q) => q.startsWith("§")) || "").slice(1), st: (p.find((q) => q.startsWith("¤")) || "").slice(1) }; });
      return L.length ? L : [{ id: String(t.id_ticket || "").split(",")[0], fila: t.fila || "", tipo: t.tipo || "", st: "" }]; };
    const ehRepo = (tp) => /reposi/i.test(tp || "") && !/d[eé]bito/i.test(tp || ""), ehCanc = (tp) => /cancel/i.test(tp || "") && !/d[eé]bito/i.test(tp || "");
    for (let i = 0; i < nfsT.length; i += 200) {
      let { data, error } = await sb.from("tickets_abertos").select("nf,fila,tipo,motivo,id_ticket,criado_em,filas").in("nf", nfsT.slice(i, i + 200));
      if (error) ({ data, error } = await sb.from("tickets_abertos").select("nf,fila,tipo,motivo,id_ticket,criado_em").in("nf", nfsT.slice(i, i + 200)));   // sem a parte 92
      if (error) break;
      const m = new Map((data || []).map((t) => [String(t.nf).trim(), t]));
      itens.forEach((x) => { const t = m.get(String(x.nf || "").trim()); if (!t) return; const L = linhasTk(t);
        const rp = L.find((l) => ehRepo(l.tipo) && !fechado(l.st)) || L.find((l) => ehRepo(l.tipo));
        if (!x.repo && rp) x.repo = { ticket: rp.id, status: rp.st || "Em aberto", fila: rp.fila, tipo_repo: "", data_solic: t.criado_em ? String(t.criado_em).slice(0, 10) : "", fonteTk: true };
        // reposição finalizada + ticket de cancelamento aberto = cliente cancelou a compra
        x.cancAberto = L.some((l) => ehCanc(l.tipo) && !fechado(l.st)); });
    }
  }
  const tkChip = (x) => x.repo ? `<div class="ch-c-tk${fechado(x.repo.status) ? " fim" : ""}"><span>🎫 Ticket de reposição <b>${esc(x.repo.ticket || "")}</b>${x.repo.tipo_repo ? " · " + esc(x.repo.tipo_repo) : ""}</span><small>${esc(x.repo.status || "")}${x.repo.fila ? " · fila " + esc(x.repo.fila) : ""}${x.repo.data_solic ? " · aberto " + esc(x.repo.data_solic.split("-").reverse().join("/")) : ""}${x.repo.nf_promob ? " · NF nova " + esc(x.repo.nf_promob) : ""}</small></div>` : "";

  // Brenda 17/12: o número de pendentes fica no botão da aba (o sininho saiu da tela)
  function badge() { const b = $("ch-badge"); if (!b) return; const v = vistos(), n = itens.filter((x) => !v.has(String(x.id))).length; b.textContent = n; b.hidden = !n; }
  const txtBusca = (x) => [x.nf, x.pedido, x.obs, x.sku, x.transportadora].some((c) => String(c || "").toLowerCase().includes(busca));
  function desenhar() {
    badge();
    if (!$("ch-cards")) return;
    const v = vistos(), ok = (x) => v.has(String(x.id));
    const box = $("rp-chamados").querySelector(".ch-bi");
    box.querySelectorAll("[data-ch-vista]").forEach((b) => b.classList.toggle("on", b.dataset.chVista === vista));
    // base sem tipo/dia (para os gráficos mostrarem o todo) e base final com todos os filtros
    const b0 = itens.filter((x) => (!tp || (x.transportadora || "—") === tp) && (!busca || txtBusca(x)) && (!fFonte || x.fonte === fFonte));
    const base = b0.filter((x) => (!fTipo || x.tipo === fTipo) && (!fDia || diaDe(x) === fDia));
    const pend = base.filter((x) => !ok(x)), emT = emTrat, trat = pend.filter(emT), novos = pend.filter((x) => !emT(x)), comTk = pend.filter((x) => x.repo), feitos = base.filter(ok);
    const idM = pend.length ? Math.round(pend.reduce((s, x) => s + idade(x), 0) / pend.length) : 0, velhos = pend.filter((x) => idade(x) >= 7).length;
    const pctOk = base.length ? Math.round(feitos.length / base.length * 100) : 0, R = 34, CIR = 2 * Math.PI * R;
    const pT = (k) => b0.filter((x) => !ok(x) && (!fDia || diaDe(x) === fDia) && x.tipo === k).length;
    $("ch-cards").innerHTML = `<button type="button" class="ch-hero${card === "pend" ? " on" : ""}" data-ch-card="pend"><div><span class="ch-k">Para verificar</span><b class="ch-n">${pend.length}</b>
        <small>${novos.length} sem tratativa · ${trat.length} em tratativa</small></div>
        <svg viewBox="0 0 80 80" class="ch-ring" aria-label="${pctOk}% verificado"><circle cx="40" cy="40" r="${R}" class="bg"/><circle cx="40" cy="40" r="${R}" class="fg" stroke-dasharray="${CIR * pctOk / 100} ${CIR}"/><text x="40" y="38">${pctOk}%</text><text x="40" y="52" class="s">verificado</text></svg></button>`
      + MOT.map((k) => `<button type="button" class="ch-kpi t${fTipo === k ? " on" : ""}" style="--c:${COR[k]}" data-ch-tipo="${esc(k)}"><span class="ch-k">${ICO[k]} ${k}</span><b class="ch-n">${pT(k)}</b><small>pendentes</small></button>`).join("")
      + `<button type="button" class="ch-kpi${card === "trat" ? " on" : ""}" style="--c:var(--ch-blu)" data-ch-card="trat"><span class="ch-k">🛠 Em tratativa</span><b class="ch-n">${trat.length}</b><small>${comTk.length} com ticket de reposição</small></button>
        <button type="button" class="ch-kpi${card === "tk" ? " on" : ""}" style="--c:var(--ch-blu)" data-ch-card="tk"><span class="ch-k">🎫 Já tem ticket</span><b class="ch-n">${comTk.length}</b><small>reposição aberta na planilha</small></button>
        <button type="button" class="ch-kpi${card === "ok" ? " on" : ""}" style="--c:var(--ch-grn)" data-ch-card="ok"><span class="ch-k">✓ Verificados</span><b class="ch-n">${feitos.length}</b><small>de ${base.length} no período</small></button>
        <div class="ch-kpi" style="--c:${idM >= 7 ? "var(--ch-ext)" : idM >= 3 ? "var(--ch-ava)" : "var(--ch-grn)"}"><span class="ch-k">⏳ Idade média</span><b class="ch-n">${idM}<i>d</i></b><small>${velhos} com 7+ dias</small></div>`;
    // chips dos filtros ativos
    const ch = [fTipo && ["tipo", fTipo], fDia && ["dia", "dia " + ddmm(fDia)], fFonte && ["fonte", "fonte " + fFonte], tp && ["tp", tp], busca && ["busca", "“" + busca + "”"]].filter(Boolean);
    $("ch-chips").innerHTML = ch.length ? ch.map(([k, t]) => `<button type="button" data-ch-limpa="${k}">${esc(t)} ✕</button>`).join("") + `<button type="button" class="l" data-ch-limpa="tudo">limpar tudo</button>` : "";
    desenharInsights(b0.filter((x) => !ok(x)), pend);
    desenharTimeline(b0, ok);
    desenharHeat(itens.filter((x) => !ok(x) && (!busca || txtBusca(x)) && (!fFonte || x.fonte === fFonte) && (!fDia || diaDe(x) === fDia)));
    const F = {}; itens.filter((x) => !ok(x)).forEach((x) => (F[x.fonte] = (F[x.fonte] || 0) + 1));
    $("ch-fontes").innerHTML = ["Link", "Rastreio", "Intelipost"].map((f) => `<button type="button" class="${fFonte === f ? "on" : ""}" data-ch-fonte="${f}">${f} <b>${F[f] || 0}</b></button>`).join("");
    $("ch-quadro-box").hidden = vista !== "quadro"; $("ch-lista-box").hidden = vista !== "lista";
    if (vista === "quadro") desenharBoard(novos, trat, feitos);
    const L = card === "todos" ? base : card === "ok" ? feitos : card === "trat" ? trat : card === "tk" ? comTk : pend;
    if (vista === "lista") $("ch-tab").querySelector("tbody").innerHTML = L.map((x) => { const o = ok(x), d = idade(x);
      return `<tr${o ? ' style="opacity:.6"' : ""}><td>${esc(quando(x.em))}</td><td><span class="ch-age ${corIdade(d)}">${d}d</span></td><td><span class="ch-src">${esc((x.fontes || [x.fonte || "Link"]).join(" + "))}</span></td><td><b style="color:${COR[x.tipo]}">${esc(x.tipo)}</b></td><td>${esc(x.transportadora || "—")}</td><td>${esc(x.nf || "—")}</td><td>${esc(x.pedido)}</td><td>${esc(x.sku || "")}</td>
        <td style="white-space:pre-wrap;max-width:420px">${esc(x.obs || "")}</td>
        <td>${tkChip(x)}${links(x)}</td>
        <td>${o ? `<button type="button" class="ch-btn" data-ch-trat="${esc(x.id)}">🛠 Voltar p/ tratativa</button> ` : ""}<button type="button" class="ch-btn${o ? "" : " ok"}" data-ch-ver="${esc(x.id)}">${o ? "↩ Voltar" : "✓ Verificado"}</button></td>
        <td>${obsCelula(x)}</td></tr>`; }).join("");
    desenharHist();
    const vz = vista === "lista" ? !L.length : !base.length;
    $("ch-vazio").hidden = !vz; $("ch-vazio").textContent = itens.length ? "Nenhum caso com esses filtros." : "Nenhum chamado no período. 🎉";
  }

  function desenharInsights(P, pend) {
    const I = [];
    const porT = {}; P.forEach((x) => (porT[x.transportadora || "—"] = (porT[x.transportadora || "—"] || 0) + 1));
    const top = Object.entries(porT).sort((a, b) => b[1] - a[1])[0];
    if (top && P.length >= 3) I.push(["🎯", `<b>${esc(top[0])}</b> concentra <b>${Math.round(top[1] / P.length * 100)}%</b> dos pendentes (${top[1]} de ${P.length}).`]);
    const parados = pend.filter((x) => idade(x) >= 7 && !obsDe(x).length).length;
    if (parados) I.push(["🧊", `<b>${parados}</b> caso${parados > 1 ? "s" : ""} com 7+ dias e <b>sem nenhuma tratativa</b> anotada.`]);
    const hoje = diaDe({ em: new Date().toISOString() }), nh = pend.filter((x) => diaDe(x) === hoje).length;
    I.push(["⚡", nh ? `<b>${nh}</b> novo${nh > 1 ? "s" : ""} hoje.` : "Nada novo hoje."]);
    const vel = pend.reduce((m, x) => (!m || idade(x) > idade(m) ? x : m), null);
    if (vel) I.push(["⌛", `Mais antigo: NF <b>${esc(vel.nf || "—")}</b> · ${esc(vel.transportadora || "—")} · <b>${idade(vel)} dias</b>.`]);
    $("ch-ins").innerHTML = I.map(([i, t]) => `<div><span>${i}</span><p>${t}</p></div>`).join("");
  }

  // Brenda 21/12: "Entradas por dia" fica sempre com a cor do motivo (histórico do que chegou); "Saídas por dia" conta o que saiu dos pendentes
  // (Verificado/Finalizado) no dia em que foi marcado. Saída automática (entregue/cancelado ou com reposição) não tem data: aparece na nota.
  function barrasDia(el, D, S, cor, clicavel, tit) {
    const n = D.length, mx = Math.max(1, ...D.map((d) => Object.values(S[d]).reduce((a, b) => a + b, 0)));
    const W = 720, Hh = 150, bw = W / n, pad = Math.max(1, bw * .18);
    let svg = `<svg viewBox="0 0 ${W} ${Hh + 22}" class="ch-tl" preserveAspectRatio="none">`;
    [.25, .5, .75, 1].forEach((f) => (svg += `<line x1="0" x2="${W}" y1="${Hh - Hh * f}" y2="${Hh - Hh * f}" class="gl"/>`));
    D.forEach((d, i) => { let y = Hh; const x = i * bw + pad / 2, w = bw - pad, tot = Object.values(S[d]).reduce((a, b) => a + b, 0);
      svg += `<g${clicavel ? ` data-ch-dia="${d}" class="${fDia && fDia !== d ? "off" : ""}"` : ' class="nc"'}><title>${ddmm(d)}: ${tit(tot, S[d])}</title><rect x="${i * bw}" y="0" width="${bw}" height="${Hh}" class="hit"/>`;
      Object.keys(S[d]).forEach((k) => { const h = S[d][k] / mx * (Hh - 16); if (!h) return; y -= h; svg += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(3, w / 3)}" style="fill:${cor(k)}"><title>${ddmm(d)} · ${k}: ${S[d][k]}</title></rect>`;
        if (n <= 31 && h >= 11) svg += `<text x="${x + w / 2}" y="${y + h / 2 + 3.5}" class="sg">${S[d][k]}</text>`; });   // Brenda 21/12: quantidade dentro de cada cor
      if (tot && n <= 31) svg += `<text x="${i * bw + bw / 2}" y="${Math.max(9, y - 3)}" class="vl">${tot}</text>`;
      if (n <= 31 && (i % (n > 14 ? 3 : 1) === 0 || i === n - 1)) svg += `<text x="${i * bw + bw / 2}" y="${Hh + 15}">${ddmm(d)}</text>`;
      else if (n > 31 && i % 10 === 0) svg += `<text x="${i * bw + bw / 2}" y="${Hh + 15}">${ddmm(d)}</text>`;
      svg += `</g>`; });
    $(el).innerHTML = svg + "</svg>";
  }
  function desenharTimeline(B, ok) {
    const n = dias, hoje = new Date(Date.now() - 3 * 36e5), D = [];
    for (let i = n - 1; i >= 0; i--) D.push(new Date(hoje.getTime() - i * 864e5).toISOString().slice(0, 10));
    const zero = () => Object.fromEntries(MOT.map((k) => [k, 0]));
    const S = Object.fromEntries(D.map((d) => [d, zero()]));
    B.forEach((x) => { const d = diaDe(x); if (S[d] && x.tipo in S[d]) S[d][x.tipo]++; });
    barrasDia("ch-tl", D, S, (k) => COR[k], true, (tot) => `${tot} caso(s) chegaram`);
    $("ch-leg").innerHTML = MOT.map((k) => `<i style="background:${COR[k]}"></i>${k}`).join(" ");
    // saídas: dia da última marcação manual Verificado/Finalizado de cada caso que hoje está fora dos pendentes
    const quando = new Map(); H.forEach((h) => { if (h.acao === "verificado" || h.acao === "finalizado") { const a = quando.get(h.caso); if (!a || h.em > a) quando.set(h.caso, h.em); } });
    const S2 = Object.fromEntries(D.map((d) => [d, zero()])); let semData = 0, fora = 0;
    B.filter(ok).forEach((x) => { const ids = (x.ids || [String(x.id)]).map(String), em = ids.map((i) => quando.get(i)).filter(Boolean).sort().pop();
      if (!em) { semData++; return; } const d = diaDe({ em }); if (S2[d] && x.tipo in S2[d]) S2[d][x.tipo]++; else fora++; });
    barrasDia("ch-tl2", D, S2, (k) => COR[k], false, (tot) => `${tot} caso(s) saíram (verificados/finalizados)`);
    $("ch-leg2").innerHTML = MOT.map((k) => `<i style="background:${COR[k]}"></i>${k}`).join(" ");
    const tot2 = D.reduce((s, d) => s + Object.values(S2[d]).reduce((a, b) => a + b, 0), 0);
    $("ch-tl2-nota").textContent = `Pelo dia em que você marcou ✓ Verificado ou Finalizado: ${tot2} no período.` + (semData ? ` Mais ${semData} saíram sozinhos (entregue/cancelado ou com ticket de reposição), sem data de saída.` : "") + (fora ? ` ${fora} foram marcados antes do período.` : "");
  }

  function desenharHeat(P) {
    const M = {}; P.forEach((x) => { const t = x.transportadora || "—"; (M[t] = M[t] || { Extravio: 0, Avaria: 0, "Falta de volumes": 0, tot: 0, vel: 0 }); M[t][x.tipo]++; M[t].tot++; M[t].vel = Math.max(M[t].vel, idade(x)); });
    const rows = Object.entries(M).sort((a, b) => b[1].tot - a[1].tot), mx = Math.max(1, ...rows.flatMap(([, r]) => MOT.map((k) => r[k])));
    if (!rows.length) { $("ch-hm").innerHTML = `<p class="ch-vazio">Sem pendentes. 🎉</p>`; return; }
    const R = hmTodas ? rows : rows.slice(0, 10);
    $("ch-hm").innerHTML = `<table class="ch-hm"><thead><tr><th>Transportadora</th>${MOT.map((k) => `<th>${ICO[k]} ${k.replace(" de volumes", "")}</th>`).join("")}<th>Total</th><th title="Dias do caso mais antigo">⌛</th></tr></thead><tbody>`
      + R.map(([t, r]) => `<tr class="${tp === t ? "on" : ""}"><td title="${esc(t)}">${esc(t)}</td>${MOT.map((k) => { const n = r[k], a = n ? .18 + .82 * n / mx : 0;
          return `<td><button type="button" class="hc${tp === t && fTipo === k ? " sel" : ""}" style="--a:${a.toFixed(2)};--c:${COR[k]}" data-ch-hm='${esc(JSON.stringify([t, k]))}' ${n ? "" : "disabled"}>${n || "·"}</button></td>`; }).join("")}
          <td><button type="button" class="tot" data-ch-hm='${esc(JSON.stringify([t, ""]))}'><span style="width:${Math.round(r.tot / rows[0][1].tot * 100)}%"></span><b>${r.tot}</b></button></td><td><span class="ch-age ${corIdade(r.vel)}">${r.vel}d</span></td></tr>`).join("")
      + `</tbody></table>` + (rows.length > 10 ? `<button type="button" class="ch-mais" data-ch-hm-todas>${hmTodas ? "▲ só as 10 maiores" : `▼ ver todas (${rows.length})`}</button>` : "");
  }

  // Brenda 17/12: links do ticket de reposição, da Intelipost e do rastreio (SSW/Jadlog… pelo mesmo "Ver rastreio" do Preventivo)
  const idAny = (x) => x.idAny || (x.repo && /^\d{6,}$/.test(String(x.repo.id_any || "").replace(/\.0+$/, "")) ? String(x.repo.id_any).replace(/\.0+$/, "") : "");   // Brenda 17/12: link appv2 /pedidos/hub/<ID Anymarket>
  const links = (x) => `<div class="ch-links">${x.repo && x.repo.ticket ? `<a href="https://appv2.360multi.com/tickets/${encodeURIComponent(x.repo.ticket)}" target="_blank" rel="noopener">🎫 Ticket ${esc(x.repo.ticket)} ↗</a>` : ""}
    ${idAny(x) ? `<a href="https://appv2.360multi.com/pedidos/hub/${encodeURIComponent(idAny(x))}" target="_blank" rel="noopener" title="Pedido no 360">Pedido 360 ↗</a>` : ""}
    ${x.linkIP ? `<a href="${esc(x.linkIP)}" target="_blank" rel="noopener noreferrer" title="Rastreio da Intelipost">Rastreio Intelipost ↗</a>` : ""}
    ${x.nf ? `<button type="button" data-ch-ssw="${esc(x.nf)}" data-transp="${esc(x.transportadora || "")}" data-pedido="${esc(x.pedido || "")}">Rastreio SSW ↗</button>` : ""}</div>`;
  function cartao(x, ok) { const d = idade(x), hs = obsDe(x), tr = !ok && emTrat(x), hv = ok ? evDe(x, ["verificado", "finalizado"])[0] : null, X = esc(String(x.id));
    return `<article class="ch-card${ok ? " feito" : ""}" style="--c:${COR[x.tipo]}">
      <div class="ch-c-h"><span class="ch-tag">${ICO[x.tipo]} ${esc(x.tipo)}</span><span class="ch-src">${esc((x.fontes || [x.fonte || "Link"]).join(" + "))}</span><span class="ch-age ${corIdade(d)}" title="${esc(quando(x.em))}">${d}d</span></div>
      <div class="ch-c-t">${esc(x.transportadora || "—")}</div>
      <div class="ch-c-id">NF <b>${esc(x.nf || "—")}</b> · Pedido <b>${esc(x.pedido)}</b>${x.sku ? ` · SKU ${esc(x.sku)}` : ""}</div>
      <p class="ch-c-o" title="${esc(x.obs || "")}">${esc(x.obs || "")}</p>
      ${x.saiu ? `<div class="ch-c-saiu">${x.fechou ? "📬 Pedido já entregue ou cancelado na Intelipost" : "👀 Saiu da fonte ou do período"}${ok ? "" : " · continua aqui até marcar ✓"}</div>` : ""}
      ${links(x)}
      ${tkChip(x)}
      ${hs[0] ? `<div class="ch-c-tr"><b>📝 ${esc(hs[0].texto)}</b><small>${esc(quem(hs[0].por))} · ${esc(brH(hs[0].em))}${hs.length > 1 ? ` · +${hs.length - 1}` : ""}</small></div>` : ""}
      ${ok && !hv && x.fechou ? `<div class="ch-c-saiu" style="border-color:rgba(52,199,123,.5);background:rgba(52,199,123,.1)">🏁 Finalizado sozinho: pedido entregue ou cancelado</div>` : ok && !hv && x.repo && fechado(x.repo.status) && x.cancAberto ? `<div class="ch-c-saiu" style="border-color:rgba(52,199,123,.5);background:rgba(52,199,123,.1)">🏁 Finalizado sozinho: reposição finalizada e cancelamento aberto (cliente cancelou a compra)</div>` : ok && !hv && x.repo ? `<div class="ch-c-saiu" style="border-color:rgba(52,199,123,.5);background:rgba(52,199,123,.1)">✓ Verificado sozinho: ${fechado(x.repo.status) ? "tem ticket de reposição" : "reposição em andamento (seguiu com novo envio)"}</div>` : ""}
      ${hv ? `<div class="ch-c-saiu" style="border-color:rgba(52,199,123,.5);background:rgba(52,199,123,.1)">${hv.acao === "finalizado" ? "🏁 Finalizado" : "✓ Verificado"} ${esc(brH(hv.em))}${hv.por ? " · " + esc(quem(hv.por)) : ""}</div>` : ""}
      ${ok ? `<div class="ch-c-f"><button type="button" class="ch-btn" data-ch-mv="trat" data-caso="${X}" title="Enviar para Em tratativa">🛠 Em tratativa</button>${hv && hv.acao === "finalizado" ? `<button type="button" class="ch-btn" data-ch-mv="ver" data-caso="${X}">✓ Verificado</button>` : `<button type="button" class="ch-btn" data-ch-mv="fim" data-caso="${X}">🏁 Finalizar</button>`}<button type="button" class="ch-btn" data-ch-ver="${X}" title="Volta para Novos">↩ Novos</button></div>`
        : `<div class="ch-c-f"><input data-ch-obs="${esc(String(x.id))}" placeholder="O que foi feito…" maxlength="1000"><button type="button" class="ch-btn" data-ch-obs-ok="${esc(String(x.id))}" title="Salvar no histórico">💾</button>${tr ? `<button type="button" class="ch-btn" data-ch-novo="${esc(String(x.id))}" title="Rastreio não mudou: volta para Novos e mantém as anotações">↩ Novos</button>` : `<button type="button" class="ch-btn" data-ch-mv="trat" data-caso="${esc(String(x.id))}" title="Enviar para Em tratativa">🛠</button>`}<button type="button" class="ch-btn ok" data-ch-ver="${esc(x.id)}" title="Marcar como verificado">✓</button><button type="button" class="ch-btn" data-ch-mv="fim" data-caso="${X}" title="Finalizar o caso">🏁</button></div>`}
    </article>`; }
  function desenharBoard(novos, trat, feitos) {
    // Brenda 17/12: em cima Em tratativa + Verificados; embaixo os Novos separados por transportadora
    // Brenda 17/12: Verificados na ordem em que foram marcados (o último ✓ fica em cima)
    const verEm = (x) => { const h = evDe(x, ["verificado", "finalizado"])[0]; return h ? h.em : ""; };
    const fs = finais(), ord = [...feitos].sort((a, b) => verEm(b).localeCompare(verEm(a)));
    feitos = ord.filter((x) => !fs.has(String(x.id))); const fins = ord.filter((x) => fs.has(String(x.id)));
    const asc = (a, b) => new Date(a.em) - new Date(b.em), FO = verTodosOk ? feitos : feitos.slice(0, 12), FF = verTodosOk ? fins : fins.slice(0, 12);
    const col = (k, t, s, L, extra) => `<div class="ch-col${card === k || (card === "pend" && k !== "ok") ? " foco" : ""}" data-ch-col="${k}"><div class="ch-col-h"><b>${t}</b><span>${k === "ok" ? feitos.length : k === "fim" ? fins.length : L.length}</span><small>${s}</small></div>
      <div class="ch-col-b">${L.map((x) => cartao(x, k === "ok" || k === "fim")).join("") || `<p class="ch-vazio">Nada aqui.</p>`}${extra || ""}</div></div>`;
    const G = new Map(); novos.sort(asc).forEach((x) => { const t = x.transportadora || "—"; if (!G.has(t)) G.set(t, []); G.get(t).push(x); });
    const grupos = [...G].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
    $("ch-board").innerHTML = `<div class="ch-board-top">`
      + col("trat", "🛠 Em tratativa", "tem anotação · ↩ Novos quando o rastreio não mudou · com ticket de reposição vai sozinho para Verificados e entregue/cancelado para Finalizados", trat.sort(asc), "")
      + col("ok", "✅ Verificados", "o último marcado fica em cima", FO, feitos.length > 12 ? `<button type="button" class="ch-mais" data-ch-ok-todos>${verTodosOk ? "▲ menos" : `▼ ver todos (${feitos.length})`}</button>` : "")
      + col("fim", "🏁 Finalizados", "o último finalizado fica em cima", FF, fins.length > 12 ? `<button type="button" class="ch-mais" data-ch-ok-todos>${verTodosOk ? "▲ menos" : `▼ ver todos (${fins.length})`}</button>` : "")
      + `</div><div class="ch-col ch-novos${card === "pend" || card === "novos" ? " foco" : ""}" data-ch-col="pend"><div class="ch-col-h"><b>🆕 Novos por transportadora</b><span>${novos.length}</span><small>sem anotação nova · as anotações antigas continuam no cartão</small></div>
      ${grupos.map(([t, L]) => `<div class="ch-grp"><div class="ch-grp-h"><b>🚚 ${esc(t)}</b><span>${L.length}</span></div><div class="ch-grp-b">${L.map((x) => cartao(x, false)).join("")}</div></div>`).join("") || `<p class="ch-vazio">Nada aqui.</p>`}</div>`;
  }


  const rotAcao = (h) => h.acao === "obs" ? h.texto : h.acao === "verificado" ? "✓ Marcou como verificado" : h.acao === "finalizado" ? "🏁 Finalizou o caso" : h.acao === "desfeito" ? "↩ Tirou o verificado" : h.acao === "trat" ? "🛠 Voltou para em tratativa" : h.acao === "novo" ? "↩ Voltou para Novos (rastreio não mudou)" : h.acao;
  function obsCelula(x) { const id = String(x.id), hs = obsDe(x);
    const ult = hs[0] ? `<div class="s" style="margin-bottom:4px"><b>${esc(hs[0].texto)}</b><br>${esc(quem(hs[0].por))} · ${esc(brH(hs[0].em))}</div>` : "";
    const mais = hs.length > 1 ? `<button type="button" class="link" data-ch-hist>histórico (${hs.length})</button><div hidden class="s">${hs.slice(1).map((h) => `<div>• ${esc(h.texto)} <i>(${esc(quem(h.por))} · ${esc(brH(h.em))})</i></div>`).join("")}</div>` : "";
    return `${ult}${mais}<div style="display:flex;gap:4px;margin-top:4px"><input data-ch-obs="${esc(id)}" placeholder="O que foi feito…" maxlength="1000" style="flex:1;min-width:150px"><button type="button" class="ch-btn" data-ch-obs-ok="${esc(id)}">💾</button></div>`; }
  const histFiltrado = () => H.filter((h) => !hBusca || [h.nf, h.pedido, h.texto, h.transportadora, h.tipo, h.por].some((v) => String(v || "").toLowerCase().includes(hBusca)));
  function desenharHist() { const tb = $("ch-h-tab"); if (!tb) return;
    const L = histFiltrado();
    const v = vistos(), fs = finais(), visto1 = new Set();
    const mover = (h) => { if (visto1.has(h.caso)) return ""; visto1.add(h.caso); const c = esc(h.caso), it = itens.find((i) => String(i.id) === h.caso), fin = fs.has(h.caso), ver = v.has(h.caso) && !fin, tr = !v.has(h.caso) && it && emTrat(it);
      const bt = (a, t, on) => `<button type="button" class="ch-btn${on ? " ok" : ""}" data-ch-mv="${a}" data-caso="${c}"${on ? " disabled" : ""}>${t}</button>`;
      return `<span style="display:inline-flex;gap:4px;white-space:nowrap">${bt("trat", "🛠 Em tratativa", tr)}${bt("ver", "✓ Verificado", ver)}${bt("fim", "🏁 Finalizado", fin)}</span>`; };
    tb.querySelector("tbody").innerHTML = L.slice(0, 500).map((h) => `<tr><td>${esc(brH(h.em))}</td><td>${esc(quem(h.por))}</td><td>${esc(h.nf || "—")}</td><td>${esc(h.pedido || "—")}</td><td>${esc(h.tipo || "")}</td><td>${esc(h.transportadora || "")}</td><td style="white-space:pre-wrap;max-width:460px">${esc(rotAcao(h))}</td><td>${mover(h)}</td></tr>`).join("");
    $("ch-h-vazio").hidden = L.length > 0; $("ch-h-vazio").textContent = semTabela ? "Falta rodar a parte 133 no Supabase para guardar o histórico." : "Nada anotado ainda."; }
  window.__chamadosAbrir = () => { montar(); buscar(); };
  (async function iniciar() { const sb = window.__sb; if (!sb) return setTimeout(iniciar, 1500);
    const { data } = await sb.auth.getSession(); if (!data?.session || document.body.dataset.perfil === "sac") return setTimeout(iniciar, 5000);
    buscar(); setInterval(() => { if (!document.hidden && !$("ch-cards")?.offsetParent) buscar(); }, 5 * 60000); })();
  window.addEventListener("storage", (e) => { if (e.key === K_VISTO) desenhar(); });
})();
