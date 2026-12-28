// Transportadoras › 📋 Scorecard mensal (Brenda 23/12): nota por transportadora para cobrar com dados, reunião mensal e redistribuir volume.
// Todos os pedidos da base (mesmos filtros do topo). Mês = data de criação, sem cancelados (mesma regra da performance do link).
// Nova data cumprida = promessas de nova data (retornos_hist) já vencidas: cumpriu se entregou até a data prometida.
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => Number(n || 0).toLocaleString("pt-BR");
  const pct = (a, b) => (b ? (a / b) * 100 : null);
  const pT = (x) => (x === null || x === undefined ? "—" : x.toFixed(1).replace(".", ",") + "%");
  const d1 = (x) => (x === null || x === undefined || isNaN(x) ? "—" : x.toFixed(1).replace(".", ","));
  const norm = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim();
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const hoje = () => iso(new Date());
  const dias = (a, b) => Math.round((Date.parse(String(b).slice(0, 10) + "T12:00:00") - Date.parse(String(a).slice(0, 10) + "T12:00:00")) / 864e5);
  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const mesRot = (m) => `${MESES[+m.slice(5, 7) - 1]}/${m.slice(2, 4)}`;
  const tNome = (r) => { const b = (window.__nomeTranspBase ? window.__nomeTranspBase(r.transp) : r.transp) || r.transp || "(sem transportadora)"; return /TEMPO JUSTO|^VM\b|VM TRANSPORTES/.test(norm(b)) ? "VM / Tempo Justo" : b; };
  const abrir = (tit, L) => window.__abrirListaCard && window.__abrirListaCard(`${tit} (${L.length})`, L, window.__excelG ? () => window.__excelG(L, tit) : null);
  const LISTAS = new Map(); let nL = 0; const guarda = (L) => { const k = "s" + ++nL; LISTAS.set(k, L); return k; };
  const cel = (txt, L, tit, cls = "num") => (L && L.length ? `<td class="${cls} clic" data-scl="${guarda(L)}" data-sct="${esc(tit)}">${txt}</td>` : `<td class="${cls}">${txt}</td>`);
  let linkResp = new Set(), mes = "", linhas = [], hist = null, histCarregando = false, ult = [], ordem = "perf";
  try { ordem = localStorage.getItem("painel.sc.ordem") || "perf"; } catch (_) {}

  function montar() {
    if ($("sc-box")) return true;
    const ancora = $("t-cards"); if (!ancora) return false;
    ancora.insertAdjacentHTML("afterend", `<section class="cartao" id="sc-box">
      <div class="cartao-topo"><div><h2>📋 Scorecard mensal das transportadoras</h2>
        <p class="sub">O SLA do mês de cada transportadora na régua da Multi (95%+ ótimo, 90–95% atenção, abaixo de 90% crítico), para cobrar com dados, levar na reunião mensal e decidir quem ganha ou perde volume. Todos os pedidos da base, pela <b>data de criação</b> (sem cancelados). Os filtros do topo valem aqui.</p></div>
        <div class="acoes-robo"><label class="lbl-linha">Mês <select id="sc-mes"></select></label>
          <button class="btn" id="sc-excel" type="button">⬇ Excel</button></div></div>
      <div class="kpis tpa-kpis" id="sc-k"></div>
      <div class="tabela-wrap tabela-alta"><table class="tabela-range" id="sc-tab"><thead><tr>
        <th data-sco="nome" class="ord">Transportadora</th><th data-sco="nota" class="num ord" title="35% SLA + 25% nova data cumprida + 20% abertos sem atraso + 10% abertos em movimento + 10% atualizado pelo link">Nota</th><th>Classificação</th>
        <th data-sco="ped" class="num ord">Pedidos do mês</th><th data-sco="ab" class="num ord">Pedidos em aberto</th><th data-sco="atr" class="num ord">Atrasados em aberto</th>
        <th data-sco="atp" class="num ord" title="Atrasados em aberto que já estão com a transportadora: sem os status Despachado, Falha ao criar pedido e Pré-lista de postagem">Atrasados com a TP</th>
        <th data-sco="perf" class="num ord" title="(entregues no prazo + em aberto no prazo) ÷ pedidos do mês · 95%+ ótimo, 90–95% atenção, abaixo de 90% crítico">Performance (SLA)</th>
        <th data-sco="sla" class="num ord" title="Entregues no prazo ÷ entregues">Entregues no prazo</th>
        <th data-sco="lk" class="num ord" title="Dos pedidos do mês que atrasaram, quantos receberam retorno da transportadora pelo link">% atualizado pelo link</th>
        <th class="num" title="Diferença da performance para o mês anterior">vs mês ant.</th>
        <th class="num" title="Média de dias de atraso: entregues com atraso (entrega − prometido) e abertos atrasados">Atraso médio (dias)</th><th class="num" title="Mediana de dias entre a expedição e a entrega">Expedição → entrega</th>
        <th data-sco="par" class="num ord" title="Em aberto, expedidos, 7+ dias sem atualização no rastreio">Parados 7+ dias</th>
        <th data-sco="nd" class="num ord" title="Das novas datas informadas que já venceram, quantas foram cumpridas (entregue até a data)">Nova data cumprida</th><th class="num" title="Atrasados em aberto sem nova data válida (≥ hoje)">Atrasados sem retorno</th>
      </tr></thead><tbody id="sc-l"></tbody></table></div>
      <p class="sub tpa-nota" id="sc-info"></p>
    </section>`);
    $("sc-mes").addEventListener("change", () => { mes = $("sc-mes").value; desenhar(); });
    $("sc-excel").addEventListener("click", excel);
    $("sc-box").addEventListener("click", (e) => {
      const o = e.target.closest("th[data-sco]"); if (o) { ordem = o.dataset.sco; try { localStorage.setItem("painel.sc.ordem", ordem); } catch (_) {} return desenhar(); }
      const c = e.target.closest("[data-scl]"); if (c) return abrir(c.dataset.sct, LISTAS.get(c.dataset.scl) || []);
      const tx = e.target.closest("[data-sctx]"); if (tx) { const x = ult.find((y) => y.t === tx.dataset.sctx); if (x) copiar(texto(x)); }
    });
    return true;
  }
  async function carregarHist() {
    if (hist || histCarregando || !window.__sb) return; histCarregando = true;
    const desde = new Date(); desde.setMonth(desde.getMonth() - 6); const out = [];
    try {
      for (let de = 0; de < 400000; de += 1000) {
        const { data, error } = await window.__sb.from("retornos_hist").select("pedido,nova_data,feito_em").gte("feito_em", iso(desde)).not("nova_data", "is", null).order("id").range(de, de + 999);
        if (error) throw error; out.push(...(data || [])); if (!data || data.length < 1000) break;
      }
      const m = new Map(); out.forEach((h) => { const a = m.get(h.pedido) || []; a.push(h); m.set(h.pedido, a); }); hist = m;
      // Brenda 28/12: adesão ao link = atrasados do mês que receberam retorno da transportadora pelo link
      const lr = new Set();
      for (let de = 0; de < 400000; de += 1000) {
        const { data, error } = await window.__sb.from("link_respostas").select("pedido").gte("em", iso(desde)).order("id").range(de, de + 999);
        if (error) break; (data || []).forEach((r) => lr.add(r.pedido)); if (!data || data.length < 1000) break;
      }
      linkResp = lr;
    } catch (_) { hist = new Map(); }
    histCarregando = false; desenhar();
  }
  function calcular(L, m) {
    const H = hoje(), porT = new Map();
    const novaVal = (r) => { const t = window.__tratDe ? window.__tratDe(r.pedido) : null; return t && t.nova_data && String(t.nova_data) >= H; };
    L.forEach((r) => {
      if (r._sit === "cancelado" || !r.criado || String(r.criado).slice(0, 7) !== m) return;
      const t = tNome(r), x = porT.get(t) || { t, lkAtr: [], lkCom: [], ped: [], entOk: [], ent: [], abOk: [], atr: [], atrDias: [], exEnt: [], par: [], abertos: [], semRet: [], ndOk: [], ndQ: [] };
      x.ped.push(r);
      if (r._sit === "ab_atraso" || r._sit === "ent_atraso") { x.lkAtr.push(r); if (linkResp.has(r.pedido)) x.lkCom.push(r); }
      if (r._sit === "ent_prazo" || r._sit === "ent_atraso") { x.ent.push(r); if (r._sit === "ent_prazo") x.entOk.push(r);
        if (r._sit === "ent_atraso" && r.entrega && r._prom) x.atrDias.push(Math.max(1, dias(r._prom, r.entrega)));
        if (r.despacho && r.entrega) { const d = dias(r.despacho, r.entrega); if (d >= 0) x.exEnt.push(d); } }
      else { x.abertos.push(r); if (r._sit !== "ab_atraso") x.abOk.push(r); else { x.atr.push(r); x.atrDias.push(r._atraso); if (!novaVal(r)) x.semRet.push(r); }
        if (!r._semExp && r._parado !== null && r._parado >= 7) x.par.push(r); }
      // promessas de nova data já vencidas
      [...new Set((hist && hist.get(r.pedido) || []).map((h) => String(h.nova_data).slice(0, 10)))].forEach((nd) => { if (nd >= H) return;
        const ok = r.entrega && String(r.entrega).slice(0, 10) <= nd; (ok ? x.ndOk : x.ndQ).push(r); });
      porT.set(t, x);
    });
    return [...porT.values()].map((x) => {
      const n = x.ped.length, perf = pct(x.entOk.length + x.abOk.length, n), sla = pct(x.entOk.length, x.ent.length), ndT = x.ndOk.length + x.ndQ.length, nd = pct(x.ndOk.length, ndT);
      const ab = x.abertos.length, okAb = ab ? 100 - pct(x.atr.length, ab) : 100, mov = ab ? 100 - pct(x.par.length, ab) : 100;
      const lk = pct(x.lkCom.length, x.lkAtr.length);
      const nota = perf === null ? null : Math.round(0.35 * perf + 0.25 * (nd === null ? perf : nd) + 0.2 * okAb + 0.1 * mov + 0.1 * (lk === null ? 100 : lk));
      const md = (a) => { const v = [...a].sort((p, q) => p - q); return v.length ? v[Math.floor(v.length / 2)] : null; };
      const ST0 = /^(DESPACHADO|FALHA AO CRIAR|PRE[ -]?LISTA DE POSTAGEM)/;
      const atrTp = x.atr.filter((r) => !ST0.test(norm(r.status)) && !ST0.test(norm(r.micro)));
      return { ...x, atrTp, lk, n, perf, sla, nd, ndT, nota, atrMed: x.atrDias.length ? x.atrDias.reduce((s, v) => s + v, 0) / x.atrDias.length : null, exMed: md(x.exEnt) };
    });
  }
  // régua da Multi (Brenda 23/12): SLA 95%+ ótimo · 90% a 95% atenção · abaixo de 90% crítico
  const classe = (x) => x.n < 20 ? ["cinza", "Pouco volume"] : x.perf === null ? ["cinza", "—"] : x.perf >= 95 ? ["verde", "Ótimo"] : x.perf >= 90 ? ["ambar", "Atenção"] : ["vermelho", "Crítico"];
  function desenhar() {
    if (!montar()) return;
    const meses = [...new Set(linhas.filter((r) => r.criado).map((r) => String(r.criado).slice(0, 7)))].sort().reverse().slice(0, 12);
    if (!mes || !meses.includes(mes)) mes = meses.find((m) => m < hoje().slice(0, 7)) || meses[0] || "";   // padrão: último mês fechado
    $("sc-mes").innerHTML = meses.map((m) => `<option value="${m}" ${m === mes ? "selected" : ""}>${mesRot(m)}${m === hoje().slice(0, 7) ? " (em andamento)" : ""}</option>`).join("");
    if (!mes) { $("sc-l").innerHTML = `<tr><td colspan="16" class="vazio">Sem pedidos.</td></tr>`; return; }
    const ant = (() => { const d = new Date(mes + "-15T12:00:00"); d.setMonth(d.getMonth() - 1); return iso(d).slice(0, 7); })();
    const A = calcular(linhas, mes), P = new Map(calcular(linhas, ant).map((x) => [x.t, x]));
    LISTAS.clear();
    const ord = { nota: (a, b) => (a.nota ?? 999) - (b.nota ?? 999), nome: (a, b) => a.t.localeCompare(b.t, "pt-BR"), ped: (a, b) => b.n - a.n, perf: (a, b) => (a.perf ?? 999) - (b.perf ?? 999),
      sla: (a, b) => (a.sla ?? 999) - (b.sla ?? 999), atr: (a, b) => b.atr.length - a.atr.length, atp: (a, b) => b.atrTp.length - a.atrTp.length, ab: (a, b) => b.abertos.length - a.abertos.length, par: (a, b) => b.par.length - a.par.length, nd: (a, b) => (a.nd ?? 999) - (b.nd ?? 999), lk: (a, b) => (a.lk ?? 999) - (b.lk ?? 999) }[ordem] || ((a, b) => 0);
    // as com pouco volume vão para o fim
    ult = A.sort((a, b) => (a.n < 20) - (b.n < 20) || ord(a, b) || b.n - a.n);
    const tot = { n: 0, ok: 0, ent: 0, entOk: 0, atr: 0 }; A.forEach((x) => { tot.n += x.n; tot.ok += x.entOk.length + x.abOk.length; tot.ent += x.ent.length; tot.entOk += x.entOk.length; tot.atr += x.atr.length; });
    const cont = (c) => A.filter((x) => x.n >= 20 && classe(x)[0] === c).length;
    $("sc-k").innerHTML = [["SLA geral", pT(pct(tot.ok, tot.n)), `${fmt(tot.n)} pedidos de ${mesRot(mes)}`, ""], ["Críticas", fmt(cont("vermelho")), "SLA abaixo de 90%", "vermelho"],
      ["Atenção", fmt(cont("ambar")), "SLA de 90% a 95%", "laranja"], ["Ótimas", fmt(cont("verde")), "SLA de 95% ou mais", "azul"]]
      .map(([r, v, s, c]) => `<div class="kpi ${c}"><span class="kpi-rot">${r}</span><b class="kpi-num">${v}</b><small>${s}</small></div>`).join("");
    $("sc-l").innerHTML = ult.map((x) => { const [c, rot] = classe(x), p = P.get(x.t), dv = p && p.perf !== null && x.perf !== null ? x.perf - p.perf : null;
      return `<tr><td>${esc(x.t)} <button class="link" data-sctx="${esc(x.t)}" title="Copiar texto de cobrança/reunião desta transportadora">⧉</button></td>
        <td class="num"><b class="sc-nota">${x.nota ?? "—"}</b></td><td><span class="chip ${c}">${rot}</span></td>
        ${cel(fmt(x.n), x.ped, `${x.t} · pedidos de ${mesRot(mes)}`)}${cel(fmt(x.abertos.length), x.abertos, `${x.t} · em aberto`)}${cel(fmt(x.atr.length), x.atr, `${x.t} · atrasados em aberto`)}${cel(fmt(x.atrTp.length), x.atrTp, `${x.t} · atrasados com a transportadora`)}
        <td class="num"><b class="sc-nota ${c}">${pT(x.perf)}</b></td>${cel(pT(x.sla), x.ent.filter((r) => r._sit === "ent_atraso"), `${x.t} · entregues com atraso`)}
        ${cel(x.lkAtr.length ? `<span class="${x.lk >= 90 ? "sc-melhor" : x.lk < 50 ? "sc-pior" : ""}">${pT(x.lk)}</span> <span class="s">(${fmt(x.lkCom.length)}/${fmt(x.lkAtr.length)})</span>` : "—", x.lkAtr.filter((r) => !linkResp.has(r.pedido)), `${x.t} · atrasados SEM retorno pelo link`)}
        <td class="num ${dv === null ? "" : dv < -0.05 ? "sc-pior" : dv > 0.05 ? "sc-melhor" : ""}">${dv === null ? "—" : (dv > 0 ? "▲ +" : dv < 0 ? "▼ " : "") + d1(dv) + " p.p."}</td>
        <td class="num">${d1(x.atrMed)}</td><td class="num">${x.exMed ?? "—"}</td>${cel(fmt(x.par.length), x.par, `${x.t} · parados 7+ dias`)}
        ${cel(x.ndT ? `${pT(x.nd)} <span class="s">(${fmt(x.ndOk.length)}/${fmt(x.ndT)})</span>` : "—", x.ndQ, `${x.t} · nova data NÃO cumprida`)}${cel(fmt(x.semRet.length), x.semRet, `${x.t} · atrasados sem retorno`)}</tr>`; }).join("")
      || `<tr><td colspan="16" class="vazio">Nenhum pedido neste mês com os filtros do topo.</td></tr>`;
    $("sc-info").innerHTML = `SLA = (entregues no prazo + em aberto no prazo) ÷ pedidos do mês. Classificação pelo SLA: 95% ou mais ótimo · 90% a 95% atenção · abaixo de 90% crítico · menos de 20 pedidos no mês = pouco volume. Nota (apoio para comparar) = 35% SLA + 25% nova data cumprida + 20% abertos sem atraso + 10% abertos em movimento + 10% atualizado pelo link. % atualizado pelo link = dos pedidos do mês que atrasaram, quantos tiveram retorno da transportadora pelo link. Clique nos números para ver os pedidos.`
      + (hist ? "" : " <b>Carregando o histórico de novas datas…</b>");
    if (!hist) carregarHist();
  }
  function texto(x) {
    const [, rot] = classe(x);
    return `${x.t} · Scorecard ${mesRot(mes)} (Multimóveis)\n\nSLA: ${pT(x.perf)} (${rot}; meta 95%)\nPedidos no mês: ${fmt(x.n)}\nNota geral: ${x.nota ?? "—"} de 100\nEntregues no prazo: ${pT(x.sla)}\n`
      + `Atrasados em aberto: ${fmt(x.atr.length)} (${fmt(x.semRet.length)} sem retorno de nova data)\nAtraso médio: ${d1(x.atrMed)} dias\nParados 7+ dias sem atualização: ${fmt(x.par.length)}\n`
      + `Atualização pelo link (atrasados com retorno): ${x.lkAtr.length ? `${pT(x.lk)} (${fmt(x.lkCom.length)} de ${fmt(x.lkAtr.length)})` : "—"}\nNovas datas cumpridas: ${x.ndT ? `${pT(x.nd)} (${fmt(x.ndOk.length)} de ${fmt(x.ndT)})` : "—"}\n\nPrecisamos de retorno com nova data para todos os atrasados em até 24h e de um plano de ação para os pontos acima.`;
  }
  function copiar(t) { (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => window.__toast ? window.__toast("Texto copiado.") : alert("Texto copiado."), () => prompt("Copie o texto:", t)); }
  function excel() {
    if (!window.XLSX || !ult.length) return;
    const cab = ["Transportadora", "Nota", "Classificação", "Pedidos do mês", "Pedidos em aberto", "Atrasados em aberto", "Atrasados com a TP", "Performance (SLA) %", "Entregues no prazo %", "% atualizado pelo link", "Atrasados com retorno no link", "Atrasados do mês", "Atrasados sem retorno", "Atraso médio (dias)", "Expedição → entrega (mediana)", "Parados 7+ dias", "Nova data cumprida %", "Novas datas vencidas", "Novas datas cumpridas"];
    const r1 = (v) => (v === null || v === undefined ? "" : Math.round(v * 10) / 10);
    const res = [cab].concat(ult.map((x) => [x.t, x.nota ?? "", classe(x)[1], x.n, x.abertos.length, x.atr.length, x.atrTp.length, r1(x.perf), r1(x.sla), r1(x.lk), x.lkCom.length, x.lkAtr.length, x.semRet.length, r1(x.atrMed), x.exMed ?? "", x.par.length, r1(x.nd), x.ndT, x.ndOk.length]));
    const ped = [["Transportadora", "Pedido", "NF", "Canal", "UF", "Cidade", "Situação", "Prometido", "Entrega", "Dias de atraso", "Micro status"]];
    ult.forEach((x) => x.ped.forEach((r) => ped.push([x.t, r.pedido, r.serie ? `${r.nf}-${r.serie}` : r.nf, r.canal || "", r.uf || "", r.cidade || "", { ent_prazo: "Entregue no prazo", ent_atraso: "Entregue com atraso", ab_atraso: "Em aberto atrasado", ab_risco: "Em aberto vence hoje/amanhã", ab_prazo: "Em aberto no prazo" }[r._sit] || r._sit, r._prom || "", r.entrega || "", r._sit === "ent_atraso" && r.entrega && r._prom ? dias(r._prom, r.entrega) : r._atraso || "", r.micro || ""])));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(res), "Scorecard"); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(ped), "Pedidos");
    XLSX.writeFile(wb, `scorecard_transportadoras_${mes}.xlsx`);
  }
  window.__scorecard = (L) => { linhas = L || []; desenhar(); };
})();
