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
  const vistos = () => new Set(lsGet(K_VISTO, []));
  const quando = (ts) => new Date(ts).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "");
  const tipo = (x) => MOT.includes(x.motivo) ? x.motivo : /extravi|roubad/i.test(x.obs || "") ? "Extravio" : /avari/i.test(x.obs || "") ? "Avaria" : "Falta de volumes";
  let itens = [], dias = 30, card = "pend", tp = "", busca = "", carregando = false, montado = false;

  function montar() {
    const box = $("rp-chamados"); if (!box || montado) return; montado = true;
    box.innerHTML = `<div class="titulo-pagina com-acoes"><div><h1>🔔 Chamados de rastreio · verificar</h1>
      <p class="sub">Retornos das transportadoras no link com <b>extravio, avaria ou falta de volume</b> (nos links, no rastreio da transportadora e na Intelipost). Pedido entregue ou cancelado sai sozinho.</p></div>
      <div class="acoes-robo"><select id="ch-dias" aria-label="Período"><option value="3">Últimos 3 dias</option><option value="7">Últimos 7 dias</option><option value="30" selected>Últimos 30 dias</option><option value="90">Últimos 90 dias</option></select>
      <select id="ch-tp" aria-label="Transportadora"><option value="">Todas as transportadoras</option></select>
      <input id="ch-busca" type="search" placeholder="NF ou pedido" aria-label="Buscar"> <button id="ch-atualizar" class="btn contorno" type="button">↻ Atualizar</button></div></div>
      <div class="kpis" id="ch-cards"></div>
      <section class="cartao"><div class="tabela-wrap"><table class="tabela-pedidos" id="ch-tab"><thead><tr><th>Quando</th><th>Fonte</th><th>Tipo</th><th>Transportadora</th><th>NF</th><th>Pedido</th><th>SKU</th><th>Observação da transportadora</th><th>Situação</th></tr></thead><tbody></tbody></table></div>
      <p id="ch-vazio" class="info-base" hidden></p></section>`;
    $("ch-dias").addEventListener("change", (e) => { dias = +e.target.value; buscar(); });
    $("ch-tp").addEventListener("change", (e) => { tp = e.target.value; desenhar(); });
    $("ch-busca").addEventListener("input", (e) => { busca = e.target.value.trim().toLowerCase(); desenhar(); });
    $("ch-atualizar").addEventListener("click", buscar);
    box.addEventListener("click", (e) => {
      const c = e.target.closest("[data-ch-card]"); if (c) { card = c.dataset.chCard; return desenhar(); }
      const v = e.target.closest("[data-ch-ver]"); if (v) {
        const id = /^\d+$/.test(v.dataset.chVer) ? Number(v.dataset.chVer) : v.dataset.chVer, s = vistos(); s.has(id) ? s.delete(id) : s.add(id); lsSet(K_VISTO, [...s].slice(-800));
        if (window.__alertaRedesenhar) window.__alertaRedesenhar(); return desenhar(); }
    });
  }

  async function buscar() {
    const sb = window.__sb; if (!sb || carregando) return; carregando = true;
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
      const peds = [...new Set(I.map((x) => x.pedido))], fech = new Set();
      for (let i = 0; i < peds.length; i += 300) {
        const parte = peds.slice(i, i + 300);
        const [f, b] = await Promise.all([sb.from("intelipost_fechados").select("pedido").in("pedido", parte), sb.from("base_pedidos").select("pedido,status_intelipost").in("pedido", parte)]);
        (f.data || []).forEach((r) => fech.add(r.pedido)); (b.data || []).forEach((r) => { if (/entreg|cancel/i.test(r.status_intelipost || "")) fech.add(r.pedido); });
      }
      itens = I.filter((x) => !fech.has(x.pedido)).map((x) => ({ ...x, tipo: tipo(x) }));
      badge();
      const sel = $("ch-tp"); if (!sel) { carregando = false; return; } const tps = [...new Set(itens.map((x) => x.transportadora || "—"))].sort();
      sel.innerHTML = `<option value="">Todas as transportadoras</option>` + tps.map((t) => `<option${t === tp ? " selected" : ""}>${esc(t)}</option>`).join("");
      if (tp && !tps.includes(tp)) tp = "";
    } catch (e) { itens = []; if (!$("ch-vazio")) { carregando = false; return; } $("ch-vazio").textContent = "Não consegui carregar: " + (e.message || e); carregando = false; return; }
    carregando = false; desenhar();
  }

  // Brenda 17/12: o número de pendentes fica no botão da aba (o sininho saiu da tela)
  function badge() { const b = $("ch-badge"); if (!b) return; const v = vistos(), n = itens.filter((x) => !v.has(x.id)).length; b.textContent = n; b.hidden = !n; }
  function desenhar() {
    badge();
    if (!$("ch-cards")) return;
    const v = vistos();
    const base = itens.filter((x) => (!tp || (x.transportadora || "—") === tp) && (!busca || String(x.nf || "").toLowerCase().includes(busca) || String(x.pedido || "").toLowerCase().includes(busca)));
    const pend = base.filter((x) => !v.has(x.id));
    const C = [["pend", "Para verificar", pend.length, "pendentes", "vermelho"], ["Extravio", "Extravio", pend.filter((x) => x.tipo === "Extravio").length, "pendentes", "laranja"],
      ["Avaria", "Avaria", pend.filter((x) => x.tipo === "Avaria").length, "pendentes", "laranja"], ["Falta de volumes", "Falta de volumes", pend.filter((x) => x.tipo === "Falta de volumes").length, "pendentes", "roxo"],
      ["ok", "Verificados", base.length - pend.length, "já vistos", "verde"], ["todos", "Todos", base.length, `últimos ${dias} dias`, ""]];
    $("ch-cards").innerHTML = C.map(([k, r, n, s, cor]) => `<button type="button" class="kpi ${cor}${card === k ? " ativo" : ""}" data-ch-card="${esc(k)}"><span class="kpi-rot">${r}</span><b class="kpi-num">${n}</b><small>${s}</small></button>`).join("");
    const L = card === "todos" ? base : card === "ok" ? base.filter((x) => v.has(x.id)) : card === "pend" ? pend : pend.filter((x) => x.tipo === card);
    $("ch-tab").querySelector("tbody").innerHTML = L.map((x) => { const ok = v.has(x.id);
      return `<tr${ok ? ' style="opacity:.6"' : ""}><td>${esc(quando(x.em))}</td><td>${esc(x.fonte || "Link")}</td><td><b>${esc(x.tipo)}</b></td><td>${esc(x.transportadora || "—")}</td><td>${esc(x.nf || "—")}</td><td>${esc(x.pedido)}</td><td>${esc(x.sku || "")}</td>
        <td style="white-space:pre-wrap;max-width:420px">${esc(x.obs || "")}</td>
        <td><button type="button" class="btn ${ok ? "contorno" : "amarelo"}" data-ch-ver="${esc(x.id)}">${ok ? "↩ Voltar para verificar" : "✓ Verificado"}</button></td></tr>`; }).join("");
    $("ch-vazio").hidden = L.length > 0; $("ch-vazio").textContent = "Nenhum caso aqui.";
  }

  window.__chamadosAbrir = () => { montar(); buscar(); };
  (async function iniciar() { const sb = window.__sb; if (!sb) return setTimeout(iniciar, 1500);
    const { data } = await sb.auth.getSession(); if (!data?.session || document.body.dataset.perfil === "sac") return setTimeout(iniciar, 5000);
    buscar(); setInterval(() => { if (!document.hidden && !$("ch-cards")?.offsetParent) buscar(); }, 5 * 60000); })();
  window.addEventListener("storage", (e) => { if (e.key === K_VISTO) desenhar(); });
})();
