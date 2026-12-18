// Reposição (nova, Brenda 11/12): planilha detalhamento_reposicoes360, aba Reposições (uma linha por ticket / NF de reposição).
//  Cards, dinâmica Tipo × Mês × Transportadora × Motivo (como a Planilha1 da Brenda), evolução por mês, abertos por fila e por analista, lista + Excel.
//  Contagem = tickets distintos (linhas repetidas da planilha não contam duas vezes). Dados na tabela repo360 (parte 128).
(function () {
  const $ = (id) => document.getElementById(id);
  const box = $("rp-r360"); if (!box) return;
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
  const fmt = (n) => Number(n || 0).toLocaleString("pt-BR");
  const brl = (n) => Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
  const pct = (a, b) => (b ? (a * 100 / b).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%" : "–");
  const pt = (a, b) => String(a).localeCompare(String(b), "pt-BR");
  const toast = (msg, erro) => { const t = $("toast"); if (!t) return alert(msg); t.textContent = msg; t.classList.toggle("erro", !!erro); t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), erro ? 9000 : 5000); };
  const sb = () => { const c = window.__sb; if (!c) throw new Error("Entre no painel de novo (sessão expirada)."); return c; };
  const brD = (d) => (d ? String(d).slice(0, 10).split("-").reverse().join("/") : "");
  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const rotMes = (k) => (k && k.length >= 7 ? `${MESES[+k.slice(5, 7) - 1]}/${k.slice(2, 4)}` : "Sem data");
  const ls = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (_) { return null; } };
  const SEM = "(vazio)";

  let R = [], T = [], info = null, infoFilas = null, ok = true, carregou = false, carregando = false;
  let cards = new Set(), pag = 1;
  const tipoPiv = "ambos", dimPiv = "ticket";   // pré/pós e mês vêm da lateral de filtros (Brenda 11/12)

  // ---------- campos derivados ----------
  const tp = (r) => (/PR[EÉ]/i.test(r.tipo || "") ? "pre" : "pos");
  const aberto = (r) => !/CONCLU|RESOLV|ENCERR|CANCEL/i.test(norm(r.status));
  const mes = (r) => String(r.data_solic || "").slice(0, 7);
  const DIM = {
    ticket: ["Transportadora da nota do ticket", (r) => r.transp_ticket],
    repo: ["Transportadora da reposição (redespacho, senão Promob)", (r) => r.transp_redesp || r.transp_repo],
    envio: ["Transportador definido para envio", (r) => r.transp_envio],
  };
  const val = (r, k) => {
    const v = k === "mes" ? mes(r) : k === "tipo" ? tp(r) : k === "dim" ? DIM[dimPiv][1](r) : k === "transp_rep" ? r.transp_redesp || r.transp_repo : k === "comnf" ? (r.nf_promob ? "Com NF emitida" : "Sem NF emitida") : r[k];
    return v == null || String(v).trim() === "" ? SEM : String(v).trim();
  };
  const CARDS = [
    ["todos", "Tickets", "", (r) => true, "reposições no período"],
    ["andamento", "Em andamento", "azul", (r) => /ANDAMENTO/.test(norm(r.status)), "status Em andamento"],
    ["aguardando", "Aguardando transportador", "laranja", (r) => /AGUARDANDO/.test(norm(r.status)), "esperando a transportadora"],
    ["concluido", "Concluídos", "verde", (r) => !aberto(r), "status Concluído"],
    ["pre", "Pré-entrega", "roxo", (r) => tp(r) === "pre", "Reposição Pré Entrega"],
    ["pos", "Pós-entrega", "roxo", (r) => tp(r) === "pos", "Reposição Pós Entrega"],
    ["total", "Total", "", (r) => /TOTAL/.test(norm(r.tipo_repo)), "tipo de reposição Total"],
    ["parcial", "Parcial", "", (r) => /PARCIAL/.test(norm(r.tipo_repo)), "tipo de reposição Parcial"],
    ["semnf", "Em aberto sem NF emitida", "vermelho", (r) => aberto(r) && !r.nf_promob, "ainda sem NF de reposição no Promob"],
  ];
  const FILTROS = [["mes", "Mês"], ["tipo", "Pré ou pós"], ["motivo", "Motivo"], ["transp_ticket", "Transportadora do ticket"], ["transp_rep", "Transportadora da reposição"], ["transp_envio", "Transportador definido para envio"],
    ["status", "Status"], ["fila", "Fila atual"], ["tipo_repo", "Parcial ou total"], ["comnf", "NF de reposição"], ["analisado_por", "Analisado por"]];
  const ABERTOS0 = new Set(["mes", "tipo", "motivo", "transp_ticket"]);   // blocos que já começam abertos na lateral

  // ---------- tela ----------
  box.innerHTML = `
    <div class="r3-grid"><div class="r3-main">
    <div class="r3-topo">
      <h1><span class="r3-logo" aria-hidden="true"><img src="mascara.png?v=581" alt=""></span>Reposições</h1>
      <div class="r3-topo-acoes"><button class="btn mini contorno btn-lua" type="button" data-rep-lua title="Fundo preto ou branco">◐ Preto / branco</button><button id="r3-excel" class="btn mini contorno" type="button">⬇ Baixar Excel</button></div>
    </div>
    <section class="kpis" id="r3-cards"></section>
    <section class="cartao">
      <div class="cartao-topo"><div><h2>Dinâmica · tipo de reposição × transportadora × motivo</h2>
        <p class="sub" id="r3-piv-sub"></p></div>
      </div>
      <div class="tabela-wrap"><table class="tabela-pedidos rp-tab r3-piv"><thead id="r3-piv-cab"></thead><tbody id="r3-piv-corpo"></tbody><tfoot id="r3-piv-pe"></tfoot></table></div>
    </section>
    <section class="cartao">
      <div class="cartao-topo"><div><h2>Evolução por mês</h2><p class="sub">Tickets pela data de solicitação (segue todos os filtros, inclusive o mês). Clique num número para ver os tickets.</p></div></div>
      <div class="tabela-wrap"><table class="tabela-pedidos rp-tab"><thead id="r3-mes-cab"></thead><tbody id="r3-mes-corpo"></tbody></table></div>
    </section>
    <section class="cartao r3-q">
      <div class="cartao-topo"><div><h2>Reposições por transportadora · comparação com o mês anterior</h2><p class="sub" id="r3-tp-sub"></p></div></div>
      <div class="tabela-wrap"><table class="tabela-pedidos rp-tab r3-tp"><thead id="r3-tp-cab"></thead><tbody id="r3-tp-corpo"></tbody></table></div>
    </section>
    <section class="cartao r3-cte" id="r3-cte">
      <div class="cartao-topo"><div><h2>Em nome de quem saiu a NF de reposição · CT-e cobrado</h2><p class="sub" id="r3-cte-sub"></p></div>
        <div class="acoes-titulo r3-cte-abas" id="r3-cte-abas"></div></div>
      <div id="r3-cte-corpo"></div>
    </section>
    <section class="cartao r3-onde">
      <div class="cartao-topo"><div><h2>Onde agir · estratégia e pontos de atenção</h2><p class="sub">Calculado com os filtros atuais. As ideias são sugestões para discutir com as transportadoras. Clique num cartão para ver os tickets.</p></div></div>
      <div id="r3-alertas" class="r3-onde-box"></div>
    </section>
      <section class="cartao"><div class="cartao-topo"><div><h2>Em aberto por fila atual</h2><p class="sub">Tickets que ainda não foram concluídos. Clique para ver.</p></div></div>
        <div class="tabela-wrap tabela-alta"><table class="tabela-pedidos rp-tab"><thead><tr><th>Fila</th><th class="num">Pré</th><th class="num">Pós</th><th class="num">Total</th><th class="num">Sem NF</th></tr></thead><tbody id="r3-filas"></tbody></table></div></section>
    <section class="cartao">
      <div class="cartao-topo"><div><h2>Itens mais enviados na reposição</h2><p class="sub" id="r3-it-sub"></p></div></div>
      <div class="tabela-wrap"><table class="tabela-pedidos rp-tab r3-it"><thead id="r3-it-cab"></thead><tbody id="r3-it-corpo"></tbody></table></div>
    </section>
    <section class="cartao" id="r3-lista-box">
      <div class="cartao-topo"><div><h2 id="r3-lista-tit">Tickets</h2><p class="sub" id="r3-lista-sub"></p></div>
        <div class="acoes-titulo"><button id="r3-lista-xl" class="btn mini amarelo" type="button">⬇ Excel desta lista</button></div></div>
      <div class="tabela-wrap"><table class="tabela-pedidos r3-lista"><thead><tr><th>Ticket</th><th>Solicitado</th><th>Tipo</th><th>Motivo</th><th>NF do ticket</th><th>Transp. do ticket</th><th>Status</th><th>Fila atual</th><th>Parcial/Total</th><th>Analisado por</th><th>NF reposição</th><th>Transp. reposição</th><th class="num">Valor NF</th></tr></thead><tbody id="r3-lista"></tbody></table></div>
      <p class="sub" id="r3-mais"></p>
    </section>
    </div>
    <aside class="r3-side" aria-label="Planilhas e filtros">
      <div class="r3-envios">
        <label class="r3-envio" title="Planilha detalhamento_reposicoes360 (aba Reposições)"><span>⇪ Detalhamento de reposições</span><small id="r3-info">carregando…</small><input id="r3-arq" type="file" accept=".xlsx,.xlsm,.xls" hidden></label>
        <label class="r3-envio" for="arquivo-rep" title="Planilha TABELA DE ACOMPANHAMENTO do BI (aba Export), com todas as filas: atualiza a aba Filas atualizadas e ocorrências"><span>⇪ Tabela de acompanhamento (filas)</span><small id="r3-info-filas">–</small></label>
      </div>
      <div class="r3-side-topo"><b>⛉ Filtros</b><button id="r3-limpar" class="link limpar" type="button">Limpar tudo</button></div>
      <input id="r3-busca" class="r3-busca" type="search" placeholder="Buscar ticket, NF, pedido…">
      <div id="r3-ativos" class="r3-ativos"></div>
      <div id="r3-slicers"></div>
    </aside></div>
    <div id="r3-modal" class="r3-modal" hidden><div class="r3-modal-box" role="dialog" aria-modal="true">
      <div class="r3-modal-topo"><div><h3 id="r3-modal-tit"></h3><p class="sub" id="r3-modal-sub"></p></div><div><button id="r3-modal-xl" class="btn mini amarelo" type="button">⬇ Excel destes casos</button> <button id="r3-modal-x" class="btn mini contorno" type="button">✕ Fechar</button></div></div>
      <div class="r3-modal-resumo" id="r3-modal-resumo"></div>
      <div class="tabela-wrap"><table class="tabela-pedidos r3-lista"><thead><tr><th>Ticket</th><th>Solicitado</th><th>Tipo</th><th>Motivo</th><th>NF do ticket</th><th>Transp. do ticket</th><th>Status</th><th>Fila atual</th><th>Parcial/Total</th><th>Analisado por</th><th>NF reposição</th><th>Transp. reposição</th><th class="num">Valor NF</th></tr></thead><tbody id="r3-modal-corpo"></tbody></table></div>
      <p class="sub" id="r3-modal-mais"></p>
    </div></div>`;

  // ---------- leitura ----------
  async function carregar() {
    if (carregando) return; carregando = true; $("r3-info").textContent = "Carregando…";
    try {
      const out = []; let ult = 0;
      for (;;) { const { data, error } = await sb().from("repo360").select("*").gt("id", ult).order("id").limit(1000); if (error) throw error; out.push(...data); if (data.length < 1000) break; ult = data[data.length - 1].id; }
      const { data: inf } = await sb().from("repo360_info").select("*").limit(1); info = inf && inf[0]; ok = true;
      try { const { data: fi } = await sb().from("filas_tk_info").select("*").limit(1); infoFilas = fi && fi[0]; } catch (_) {}
      // tira linhas exatamente repetidas; o ticket conta uma vez (a 1ª linha dele), as NFs de reposição de todas as linhas aparecem na lista
      const vistos = new Set(); R = out.filter((r) => { const { id, ...x } = r; const k = JSON.stringify(x); if (vistos.has(k)) return false; vistos.add(k); return true; });
      const porTk = new Map(); R.forEach((r) => { const t = porTk.get(r.ticket); const its = String(r.volumes || "").split(/[,;\s]+/).map((v) => v.trim().replace(/\.0$/, "")).filter(Boolean);
        if (!t) porTk.set(r.ticket, { ...r, _nfs: r.nf_promob ? [r.nf_promob] : [], _valor: Number(r.valor) || 0, _itens: [...new Set(its)] });
        else { its.forEach((v) => { if (!t._itens.includes(v)) t._itens.push(v); }); if (r.nf_promob && !t._nfs.includes(r.nf_promob)) { t._nfs.push(r.nf_promob); t._valor += Number(r.valor) || 0; } if (!t.nf_promob && r.nf_promob) t.nf_promob = r.nf_promob; } });
      // Brenda 17/12: a planilha traz "Descrição volume" ao lado de cada volume → vale mais que a planilha de volumes
      R.forEach((r) => { if (!r.desc_volume) return; const vs = String(r.volumes || "").split(/[,;\s]+/).map((v) => v.trim().replace(/\.0$/, "")).filter(Boolean); if (vs.length === 1) DESC.set(vs[0], r.desc_volume); });
      // Brenda 17/12: detalhe de cada NF de reposição (série, razão social, CT-e), uma vez por NF; CT-e uma vez por chave
      // linha com valor/razão social mas sem nº da NF ainda conta (chave = pedido Promob), para o total bater com o cartão Tickets
      R.forEach((r) => { const t = porTk.get(r.ticket), kn = nfKey(r); if (!t || !kn) return; t._nfd = t._nfd || new Map();
        let d = t._nfd.get(kn); if (!d) { d = { k: kn, nf: r.nf_promob || `sem nº (Promob ${r.pedido_promob || "?"})`, serie: serieNF(r.nf_promob, r.chave_nf), cli: r.cliente_nf || "", valor: Number(r.valor) || 0, cte: new Map() }; t._nfd.set(kn, d); }
        if (!d.cli && r.cliente_nf) d.cli = r.cliente_nf;
        if (r.chave_cte || r.valor_cte != null) d.cte.set(r.chave_cte || "sem chave", Number(r.valor_cte) || 0); });
      porTk.forEach((t) => { t._valor = t._nfd ? [...t._nfd.values()].reduce((a, d) => a + d.valor, 0) : 0; /* valor do ticket = soma das NFs (mesma conta do quadro CT-e) */
        (t._nfd || new Map()).forEach((d) => { const c = emNome(d.cli, t); d.quem = c[0]; d.transp = c[1]; d.vcte = [...d.cte.values()].reduce((a, b) => a + b, 0); }); });
      T = [...porTk.values()]; carregou = true; await descricoes();
    } catch (e) { ok = !/repo360|relation|schema cache|does not exist/i.test(e.message || ""); T = []; R = []; if (ok) toast("Reposição: " + e.message, true); }
    carregando = false; desenhar();
  }

  // ---------- filtros ----------
  const FS = {}; FILTROS.forEach(([k]) => (FS[k] = new Set()));
  const abertos = new Set(ABERTOS0), buscaSl = {};
  const selec = (k) => FS[k] || new Set();
  const rotV = (k, v) => (k === "mes" ? rotMes(v === SEM ? "" : v) : k === "tipo" ? (v === "pre" ? "Pré-entrega" : "Pós-entrega") : v);
  function opcoes() {   // lateral de filtros no estilo BI: cada bloco com busca, caixinhas e a contagem que sobra com os outros filtros
    const html = FILTROS.map(([k, rot]) => {
      const base = porCards(filtrar(k)), c = new Map(); base.forEach((r) => c.set(val(r, k), (c.get(val(r, k)) || 0) + 1));
      FS[k].forEach((v) => { if (!c.has(v)) c.set(v, 0); });
      let vs = [...c.keys()]; vs = k === "mes" ? vs.sort().reverse() : k === "tipo" || k === "comnf" ? vs.sort(pt) : vs.sort((a, b) => c.get(b) - c.get(a) || pt(a, b));
      const max = Math.max(1, ...c.values()), n = FS[k].size, q = norm(buscaSl[k] || "");
      return `<details class="r3-sl${n ? " tem" : ""}" data-sl="${k}"${abertos.has(k) ? " open" : ""}><summary><span>${esc(rot)}</span><em>${n ? `${n} ✓` : "Todos"}</em></summary>
        ${vs.length > 8 ? `<input class="r3-sl-busca" data-slb="${k}" type="search" placeholder="Procurar…" value="${esc(buscaSl[k] || "")}">` : ""}
        <div class="r3-sl-lista">${vs.map((v) => { const lb = k === "transp_ticket" || k === "transp_rep" || k === "transp_envio" ? nomeC(v) : rotV(k, v);
          return `<label class="r3-op${FS[k].has(v) ? " on" : ""}"${q && !norm(lb).includes(q) ? " hidden" : ""} title="${esc(rotV(k, v))}"><input type="checkbox" data-slk="${k}" value="${esc(v)}"${FS[k].has(v) ? " checked" : ""}><span class="r3-op-t">${esc(lb)}</span><span class="r3-op-n">${fmt(c.get(v))}</span><span class="r3-op-b" style="width:${Math.round(c.get(v) * 100 / max)}%"></span></label>`; }).join("")}</div>
        ${n ? `<button type="button" class="link r3-sl-limpa" data-sllimpa="${k}">Limpar</button>` : ""}</details>`; }).join("");
    $("r3-slicers").innerHTML = html;
    const at = FILTROS.filter(([k]) => FS[k].size).flatMap(([k, rot]) => [...FS[k]].map((v) => `<button type="button" class="r3-chip" data-chipk="${k}" data-chipv="${esc(v)}" title="Tirar este filtro">${esc(rot)}: ${esc(k.startsWith("transp") ? nomeC(v) : rotV(k, v))} ✕</button>`));
    $("r3-ativos").innerHTML = at.join("");
  }
  function filtrar(sem) {
    const busca = norm($("r3-busca").value);
    const fs = FILTROS.filter(([k]) => k !== sem).map(([k]) => [k, selec(k)]).filter(([, s]) => s.size);
    return T.filter((r) => fs.every(([k, s]) => s.has(val(r, k))) && (!busca || norm([r.ticket, r.nf_ticket, r.pedido, r.id_any, r.pedido_promob, ...(r._nfs || [])].join(" ")).includes(busca)));
  }
  const porCards = (L) => (cards.size ? L.filter((r) => [...cards].some((c) => (CARDS.find((x) => x[0] === c) || [, , , () => true])[3](r))) : L);

  // ---------- desenho ----------
  function desenhar() {
    if (!ok) { $("r3-info").innerHTML = "Falta rodar a <b>parte 128</b> no Supabase (SQL Editor) para usar a Reposição nova."; return; }
    const qd = (d) => new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", " às");
    $("r3-info").textContent = info ? `último: ${qd(info.enviado_em)}${info.enviado_por ? " · " + info.enviado_por.split("@")[0] : ""} · ${fmt(T.length)} tickets` : "ainda não enviado";
    $("r3-info-filas").textContent = infoFilas ? `último: ${qd(infoFilas.enviado_em)}${infoFilas.enviado_por ? " · " + infoFilas.enviado_por.split("@")[0] : ""}` : "ainda não enviada";
    const F = filtrar(), FC = porCards(F);
    // cards
    const cmp = comparar();
    $("r3-cards").innerHTML = CARDS.map(([k, rot, cor, fn, sub]) => { const n = F.filter(fn).length;
      const extra = k === "todos" ? `NFs de reposição ${brl(F.reduce((a, r) => a + r._valor, 0))}` : `${pct(n, F.length)} · ${sub}`;
      return `<button class="kpi r3-kpi ${k === "todos" ? "r3-hero " : ""}${cor}${(k === "todos" ? !cards.size : cards.has(k)) ? " ativa" : ""}" data-r3c="${k}"><span class="kpi-rot">${rot}</span><b class="kpi-num">${fmt(n)}</b><small>${esc(extra)}</small><i data-r3abre="${k}" title="Ver a lista">↗</i></button>`; }).join("");
    opcoes(); alertas(FC, cmp); transportadoras(FC, cmp); cteQuadro(FC); pivo(FC); meses(FC); filas(FC); itens(FC); lista(FC);
  }
  const cel = (n, s, cls) => (n ? `<a href="#" class="rp-ir r3-ir${cls ? " " + cls : ""}" data-r3s="${esc(JSON.stringify(s))}">${fmt(n)}</a>` : `<span class="r3-zero">–</span>`);

  // ---------- Em nome de quem saiu a NF de reposição (Brenda 17/12) ----------
  const brl2 = (n) => Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const nfKey = (r) => r.nf_promob || (Number(r.valor) > 0 ? "P:" + (r.pedido_promob || "") : "");
  function serieNF(nf, chave) { const m = String(nf || "").match(/-\s*(\d+)\s*$/); if (m) return String(+m[1]);
    const c = String(chave || "").replace(/\D/g, ""); return c.length === 44 ? String(+c.slice(22, 25)) : ""; }
  // transportadoras conhecidas: junta filiais e variações num nome só (ex.: Dominalog SP / Dominalog Sul → Dominalog)
  const TRANSP_UNE = [[/DOMINALOG/, "Dominalog"], [/TEMPO JUSTO|\bVM TRANSP/, "Tempo Justo (VM)"], [/JADLOG/, "Jadlog"], [/ACEVILLE/, "Aceville"], [/VIA CARGAS/, "Via Cargas"], [/PROLOG/, "Prolog"],
    [/ATUAL CARGAS/, "Atual Cargas"], [/PETRYMAR/, "Petrymar"], [/BENTO BRASIL/, "Bento Brasil"], [/\bIDH\b/, "IDH"], [/ZELOG/, "Zelog"], [/TRANSLOVATO/, "Translovato"], [/RAPIDO ALEM PARAIBA/, "Rápido Além Paraíba"],
    [/SAJOB/, "Sajob"], [/REUNIDAS/, "Reunidas"], [/\bTSL\b/, "TSL"], [/TRANSCAI/, "Transcai"], [/\bHB TRANSP/, "HB Transportes"], [/\bFLOG\b/, "Flog"], [/\bLDC\b/, "LDC Cargas"], [/\bLLS\b/, "LLS Transportes"],
    [/TRADICIONAL LOG/, "Tradicional Log"], [/TRANS ?SUA/, "Trans Sua"], [/TRANSVANIO/, "Transvanio"], [/ZUCCO/, "Zucco"], [/TRANSFARRAPOS/, "Transfarrapos"], [/TRANSIGA/, "Transiga"], [/FORMATO/, "Formato"], [/TRANSITO BRASIL/, "Trânsito Brasil"], [/RAJLOG/, "Rajlog"]];
  const PAL_TRANSP = /TRANSP|LOGIST|CARGAS|EXPRESS|\bLOG\b|RODOVI|ENCOMENDA|ENTREGAS|FRETE/;
  function emNome(cli, t) { const n = norm(cli); if (!n) return ["", ""];
    const un = TRANSP_UNE.find(([re]) => re.test(n)); if (un) return ["transp", un[1]];
    // mesma 1ª palavra da transportadora do ticket/envio (ex.: "MOVVI" = Movvi Logística); nome de pessoa não entra
    const prim = (x) => { const w = norm(x).split(" ")[0] || ""; return w.length >= 4 && !/^(TRANSP|TRANSPORTES|TRANSPORTADORA|LOGISTICA|EXPRESS|CARGAS|RAPIDO)$/.test(w) ? w : ""; };
    const daTk = [t.transp_ticket, t.transp_envio, t.transp_repo, t.transp_redesp].map(prim).filter(Boolean);
    if (PAL_TRANSP.test(n) || daTk.includes(n.split(" ")[0]))
      return ["transp", nomeC(String(cli).replace(/\b(TRANSPORTES?|TRANSPORTADORA|E LOGISTICA|LOGISTICA|INTEGRADA|DE CARGAS|RODOVIARIOS?|SOLUCOES)\b/gi, " ")) || nomeC(cli)];
    return ["cliente", ""]; }
  // Débitos (18/12) usa a mesma regra de "em nome de quem" e de nomes de transportadora
  window.__r3emNome = emNome; window.__r3une = (n) => { const u = TRANSP_UNE.find(([re]) => re.test(norm(n))); return u ? u[1] : nomeC(String(n || "").trim()); };
  let cteAba = "todas", cteTodas = false; const CTE_L = new Map();
  function cteQuadro(F) {
    const box = $("r3-cte-corpo"); if (!box) return;
    const N = []; F.forEach((t) => (t._nfd || new Map()).forEach((d) => N.push({ t, d })));
    const temCol = N.some((x) => x.d.cli || x.d.cte.size);
    const sers = [["todas", "Visão geral (todas as séries)"], ["4", "Série 4"], ["7", "Série 7"], ["outras", "Outras séries"]];
    const naAba = (x, a) => a === "todas" ? true : a === "outras" ? !["7", "4"].includes(x.d.serie) : x.d.serie === a;
    $("r3-cte-abas").innerHTML = sers.map(([k, r]) => { const L = N.filter((x) => naAba(x, k)), al = L.filter((x) => x.d.quem === "transp" && x.d.vcte > 0).length;
      return `<button type="button" class="r3-cte-aba${cteAba === k ? " on" : ""}" data-r3cte="${k}">${r} <b>${fmt(L.length)}</b>${al ? `<span class="r3-cte-al" title="Em nome da transportadora com CT-e">⚠ ${fmt(al)}</span>` : ""}</button>`; }).join("");
    $("r3-cte-sub").textContent = "Cada linha é uma NF de reposição emitida (segue os filtros da lateral). Em nome da transportadora com CT-e cobrado é alerta: nesses casos não pode ter CT-e. Clique num número para ver os tickets.";
    if (!temCol) { box.innerHTML = `<p class="r3-cte-vazio">As colunas <b>Cliente NF emitida</b>, <b>Chave CTE</b> e <b>Valor CTE</b> ainda não estão no banco. Rode a <b>parte 134</b> no Supabase e suba a planilha de novo.</p>`; return; }
    const L = N.filter((x) => naAba(x, cteAba)), cli = L.filter((x) => x.d.quem === "cliente"), tr = L.filter((x) => x.d.quem === "transp"), sem = L.filter((x) => !x.d.quem);
    const comCte = L.filter((x) => x.d.vcte > 0), al = tr.filter((x) => x.d.vcte > 0), soma = (A, f) => A.reduce((a, x) => a + f(x), 0);
    CTE_L.clear(); const guarda = (k, A, tit) => { CTE_L.set(k, { tks: [...new Set(A.map((x) => x.t))], nfs: new Set(A.map((x) => x.t.ticket + "|" + x.d.k)), tit }); return k; };
    const num = (A, k, tit, cls) => A.length ? `<a href="#" class="r3-ir ${cls || ""}" data-r3cten="${guarda(k, A, tit)}">${fmt(A.length)}</a>` : `<span class="r3-zero">–</span>`;
    const rotA = sers.find((x) => x[0] === cteAba)[1];
    // Brenda 17/12: visão "tudo em nome do cliente × tudo em nome da transportadora", com valor das NFs, CT-e emitidos e valor total final (NF + CT-e)
    const vNF = (A) => soma(A, (x) => x.d.valor), vCT = (A) => soma(A, (x) => x.d.vcte), cC = (A) => A.filter((x) => x.d.vcte > 0);
    const grupo = (cls, ico, tit, A, k, extra) => `<div class="r3-cte-gp ${cls} r3-cte-clic" data-r3cten="${guarda(k, A, `${rotA} · ${tit.toLowerCase()}`)}" title="Clique para ver e exportar os casos"><div class="r3-cte-gp-h"><span>${ico} ${tit}</span><b>${num(A, k, `${rotA} · ${tit.toLowerCase()}`)}</b><small>NFs · ${pct(A.length, L.length)}</small></div>
      <div class="r3-cte-gp-l"><span>Valor das NFs</span><b>${brl2(vNF(A))}</b></div>
      <div class="r3-cte-gp-l"><span>CT-e emitidos</span><b>${num(cC(A), k + "c", `${rotA} · ${tit.toLowerCase()} · com CT-e`)} <small>· ${brl2(vCT(A))}</small></b></div>
      <div class="r3-cte-gp-l tot"><span>Valor total final <small>(NF + CT-e)</small></span><b>${brl2(vNF(A) + vCT(A))}</b></div>${extra || ""}</div>`;
    let h = `<div class="r3-cte-gps">${grupo("cli", "👤", "Em nome do cliente", cli, "cli")}
      ${grupo("tr", "🚚", "Em nome da transportadora", tr, "tr", `<div class="r3-cte-gp-l al${al.length ? " on" : ""}"><span>⚠ Com CT-e (não pode)</span><b>${al.length ? `${num(al, "al", rotA + " · ⚠ em nome da transportadora com CT-e", "r3-vm")} <small>· ${brl2(vCT(al))}</small>` : "nenhum 👍"}</b></div>`)}
      <div class="r3-cte-gp tot r3-cte-clic" data-r3cten="${guarda("all", L, rotA)}" title="Clique para ver e exportar os casos"><div class="r3-cte-gp-h"><span>Σ Total</span><b>${num(L, "all", rotA)}</b><small>NFs de reposição (com nº ou com valor)${sem.length ? ` · ${num(sem, "sem", rotA + " · sem razão social")} sem razão social` : ""}</small></div>
        <div class="r3-cte-gp-l"><span>Valor das NFs</span><b>${brl2(vNF(L))}</b></div><div class="r3-cte-gp-l"><span>CT-e emitidos</span><b>${num(comCte, "cte", rotA + " · com CT-e")} <small>· ${brl2(vCT(L))}</small></b></div>
        <div class="r3-cte-gp-l tot"><span>Valor total final</span><b>${brl2(vNF(L) + vCT(L))}</b></div></div></div>`;
    // Brenda 17/12: fechamento com o cartão Tickets — todo ticket cai numa destas caixas
    const temNum = (t) => t._nfd && [...t._nfd.values()].some((d) => !String(d.k).startsWith("P:")), soP = (t) => t._nfd && t._nfd.size && !temNum(t);
    const TA = F.filter(temNum), TB = F.filter(soP), TC = F.filter((t) => !t._nfd || !t._nfd.size), ab = (A) => A.filter(aberto), nfA = soma(TA, (t) => [...t._nfd.values()].filter((d) => !String(d.k).startsWith("P:")).length);
    const gT = (k, A, tit) => { CTE_L.set(k, { tks: A, nfs: null, tit }); return k; };
    const cx = (cls, rot, A, k, sub) => `<div class="r3-cte-fx ${cls} r3-cte-clic" data-r3cten="${gT(k, A, rot)}" title="Clique para ver e exportar"><span>${rot}</span><b>${fmt(A.length)}</b><small>${sub}</small></div>`;
    h = `<div class="r3-cte-fecha"><div class="r3-cte-fx tot r3-cte-clic" data-r3cten="${gT("ftk", F, "Todos os tickets")}"><span>Tickets</span><b>${fmt(F.length)}</b><small>igual ao cartão lá em cima</small></div><i>=</i>
      ${cx("ok", "Com NF emitida", TA, "fa", `${fmt(nfA)} NFs (ticket pode ter mais de uma)`)}<i>+</i>
      ${cx("am", "Com valor e sem nº de NF", TB, "fb", `${brl2(soma(TB, (t) => t._valor))} · ${fmt(ab(TB).length)} em aberto · ${fmt(TB.length - ab(TB).length)} concluídos`)}<i>+</i>
      ${cx("ci", "Sem NF e sem valor", TC, "fc", `${fmt(ab(TC).length)} em aberto · ${fmt(TC.length - ab(TC).length)} concluídos`)}</div>` + h;
    h += `<div class="r3-cte-barra" title="Cliente × transportadora"><span class="c" style="width:${L.length ? cli.length * 100 / L.length : 0}%">${cli.length ? "Cliente " + pct(cli.length, L.length) : ""}</span><span class="t" style="width:${L.length ? tr.length * 100 / L.length : 0}%">${tr.length ? "Transportadora " + pct(tr.length, L.length) : ""}</span></div>`;
    // por transportadora (em nome dela)
    const G = new Map(); tr.forEach((x) => { const g = G.get(x.d.transp) || []; g.push(x); G.set(x.d.transp, g); });
    const ord = [...G.entries()].sort((a, b) => b[1].length - a[1].length), mx = ord.length ? ord[0][1].length : 1;
    const linhas = (cteTodas ? ord : ord.slice(0, 12)).map(([k, A], i) => { const c = A.filter((x) => x.d.vcte > 0);
      return `<tr><td class="r3-tp-nome" title="${esc(k)}"><span class="r3-barra" style="width:${Math.round(A.length * 100 / mx)}%"></span><span>${esc(k)}</span></td><td class="num">${num(A, "g" + i, `${rotA} · em nome de ${k}`)}</td><td class="num">${brl2(soma(A, (x) => x.d.valor))}</td>
        <td class="num">${num(c, "gc" + i, `${rotA} · ${k} com CT-e`, c.length ? "r3-vm" : "")}</td><td class="num ${c.length ? "r3-vm" : ""}">${c.length ? brl2(soma(c, (x) => x.d.vcte)) : "–"}</td><td class="num"><b>${brl2(vNF(A) + vCT(A))}</b></td></tr>`; }).join("");
    // por mês
    const M = new Map(); L.forEach((x) => { const m = mes(x.t) || ""; const o = M.get(m) || { c: [], t: [], a: [] }; if (x.d.quem === "cliente") o.c.push(x); if (x.d.quem === "transp") o.t.push(x); if (x.d.quem === "transp" && x.d.vcte > 0) o.a.push(x); M.set(m, o); });
    const ms = [...M.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 12);
    h += `<div class="r3-cte-g2"><div><h3>Em nome da transportadora · por transportadora <small>(filiais juntas)</small></h3><div class="tabela-wrap"><table class="tabela-pedidos rp-tab r3-tp"><thead><tr><th>Transportadora</th><th class="num">NFs</th><th class="num">Valor NF</th><th class="num">Com CT-e ⚠</th><th class="num">Valor CT-e</th><th class="num">Total final</th></tr></thead><tbody>${linhas || `<tr><td colspan="6" class="vazio">Nenhuma NF em nome de transportadora.</td></tr>`}</tbody></table></div>
        ${ord.length > 12 ? `<button type="button" class="link" data-r3cte-todas>${cteTodas ? "▲ só as 12 maiores" : `▼ ver todas (${ord.length})`}</button>` : ""}</div>
      </div>
      <div class="r3-cte-mes"><h3>Por mês · cliente × transportadora</h3><div class="tabela-wrap"><table class="tabela-pedidos rp-tab"><thead><tr><th rowspan="2">Mês</th><th colspan="4" class="r3-cte-thc">👤 Em nome do cliente</th><th colspan="5" class="r3-cte-tht">🚚 Em nome da transportadora</th></tr>
        <tr><th class="num">NFs</th><th class="num">Valor NF</th><th class="num">CT-e</th><th class="num">Total final</th><th class="num">NFs</th><th class="num">Valor NF</th><th class="num">CT-e</th><th class="num">Total final</th><th class="num">⚠ c/ CT-e</th></tr></thead>
        <tbody>${ms.map(([m, o], i) => `<tr><td>${esc(rotMes(m))}</td><td class="num">${num(o.c, "mc" + i, `${rotA} · ${rotMes(m)} · cliente`)}</td><td class="num">${brl2(vNF(o.c))}</td><td class="num">${vCT(o.c) ? brl2(vCT(o.c)) : "–"}</td><td class="num"><b>${brl2(vNF(o.c) + vCT(o.c))}</b></td>
          <td class="num">${num(o.t, "mt" + i, `${rotA} · ${rotMes(m)} · transportadora`)}</td><td class="num">${brl2(vNF(o.t))}</td><td class="num ${vCT(o.t) ? "r3-vm" : ""}">${vCT(o.t) ? brl2(vCT(o.t)) : "–"}</td><td class="num"><b>${brl2(vNF(o.t) + vCT(o.t))}</b></td><td class="num">${num(o.a, "ma" + i, `${rotA} · ${rotMes(m)} · ⚠ transportadora com CT-e`, "r3-vm")}</td></tr>`).join("")}</tbody></table></div></div>`;
    // lista de alertas
    const AL = al.slice().sort((a, b) => b.d.vcte - a.d.vcte);
    h += `<div class="r3-cte-alerta"><div class="r3-cte-alerta-h"><h3>⚠ Alerta · NF em nome da transportadora com CT-e emitido (${fmt(AL.length)})</h3>${AL.length ? `<button type="button" class="btn mini amarelo" data-r3cte-xl>⬇ Excel dos alertas</button>` : ""}</div>
      ${AL.length ? `<div class="tabela-wrap" style="max-height:420px"><table class="tabela-pedidos rp-tab"><thead><tr><th>Ticket</th><th>Solicitado</th><th>Motivo</th><th>NF do ticket</th><th>NF reposição</th><th>Série</th><th>Em nome de</th><th>Transp. do ticket</th><th>Chave CT-e</th><th class="num">Valor CT-e</th><th>Status</th></tr></thead><tbody>${AL.map((x) => `<tr><td><a href="https://appv2.360multi.com/tickets/${encodeURIComponent(x.t.ticket)}" target="_blank" rel="noopener">${esc(x.t.ticket)}</a></td><td>${brD(x.t.data_solic)}</td><td>${esc(x.t.motivo || "")}</td><td>${esc(x.t.nf_ticket || "")}</td><td><b>${esc(x.d.nf)}</b></td><td>${esc(x.d.serie)}</td><td title="${esc(x.d.cli)}">${esc(x.d.transp)}</td><td>${esc(nomeC(x.t.transp_ticket || ""))}</td><td class="r3-mono">${esc([...x.d.cte.keys()].filter((k) => k !== "sem chave").join(", ") || "–")}</td><td class="num r3-vm"><b>${brl2(x.d.vcte)}</b></td><td>${esc(x.t.status || "")}</td></tr>`).join("")}</tbody></table></div>`
        : `<p class="r3-cte-vazio">Nenhum caso nesta aba. 👍</p>`}</div>`;
    box.innerHTML = h; cteAlertas = AL;
  }
  let cteAlertas = [];

  // nome mais curto só para mostrar (sem LTDA, ME, EIRELI...); filtros e Excel usam o nome completo
  const nomeC = (k) => String(k).replace(/\s*[-–]\s*(ME|EPP)\b/gi, "").replace(/\b(LTDA|EIRELI|S\/?A|ME)\b\.?/gi, "").replace(/\s{2,}/g, " ").trim().toLowerCase().replace(/(^|\s)(\S)/g, (m, a, b) => a + b.toUpperCase()) || k;
  let tpTodas = false;
  const mesAnt = (k) => { if (!k) return ""; let y = +k.slice(0, 4), m = +k.slice(5, 7) - 1; if (!m) { m = 12; y--; } return `${y}-${String(m).padStart(2, "0")}`; };
  // mês de referência: o escolhido no filtro; sem filtro, o último mês FECHADO (o mês atual ainda está no começo)
  const mesRef = (F) => { const ms = selec("mes"); if (ms.size === 1) return [...ms][0]; const d = new Date(), atual = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const k = F.map(mes).filter((x) => x && x < atual).sort(); return k[k.length - 1] || ""; };
  const varia = (a, b) => (!b ? (a ? `<span class="r3-up">novo</span>` : "–") : a === b ? `<span class="r3-eq">=</span>` : a > b ? `<span class="r3-up">▲ ${fmt(Math.round((a - b) * 100 / b))}%</span>` : `<span class="r3-down">▼ ${fmt(Math.round((b - a) * 100 / b))}%</span>`);
  function comparar() {   // mês de referência × mês anterior, com os outros filtros
    const G = porCards(filtrar("mes")), ref = mesRef(porCards(filtrar()));
    return { ref, ant: mesAnt(ref), A: G.filter((r) => mes(r) === ref), B: G.filter((r) => mes(r) === mesAnt(ref)) };
  }
  // Onde agir: pontos de atenção + ideias para reduzir custo e levar às transportadoras (Brenda 11/12). Tudo calculado dos dados filtrados.
  function alertas(F, cmp) {
    const its = [];   // [tipo (atencao|ideia), etiqueta, texto html, detalhe, ideia, seleção]
    const nomeOk = (k) => k && k !== SEM;
    const porT = new Map(); F.forEach((r) => { const k = val(r, "dim"); const x = porT.get(k) || { n: 0, ab: 0, sem: 0, v: 0, av: 0, fa: 0, ex: 0, iv: 0, tot: 0, tp: 0 }; x.n++; x.v += r._valor;
      if (aberto(r)) { x.ab++; if (!r.nf_promob) x.sem++; } const mo = norm(r.motivo); if (/AVARIA/.test(mo)) x.av++; else if (/FALTA/.test(mo)) x.fa++; else if (/EXTRAVIO/.test(mo)) x.ex++; else if (/INVERS/.test(mo)) x.iv++;
      if (r.tipo_repo) { x.tp++; if (/TOTAL/.test(norm(r.tipo_repo))) x.tot++; } porT.set(k, x); });
    const T2 = [...porT.entries()].filter(([k]) => nomeOk(k)), vTot = F.reduce((a, r) => a + r._valor, 0), n = F.length || 1;
    // custo concentrado
    const topV = T2.filter(([, x]) => x.v).sort((a, b) => b[1].v - a[1].v)[0];
    if (topV && vTot) its.push(["ideia", "Custo concentrado", `${esc(nomeC(topV[0]))}: <b>${brl(topV[1].v)}</b> em NFs de reposição`, `${pct(topV[1].v, vTot)} de todo o valor de reposições · ${fmt(topV[1].n)} tickets`, "Levar o valor para a reunião com a transportadora e negociar ressarcimento ou débito das reposições em que ela teve culpa (avaria, extravio, falta).", { dim: topV[0] }]);
    // motivo acima da média por transportadora
    const motv = [["av", "AVARIA", "Avaria acima da média", "avaria", "Pedir plano de ação de manuseio e embalagem, mostrar os itens que mais avariam e cobrar as avarias (débito)."],
      ["fa", "FALTA", "Falta de volumes acima da média", "falta de volumes", "Exigir conferência por volume na coleta (romaneio assinado com a quantidade) e na entrega; volume que some depois da coleta é cobrado da transportadora."],
      ["ex", "EXTRAVIO", "Extravio acima da média", "extravio", "Cobrar o valor integral da NF extraviada e pedir rastreio por volume; extravio recorrente é motivo para rever a carteira com ela."]];
    motv.forEach(([c, re, et, rot, idea]) => { const media = T2.reduce((a, [, x]) => a + x[c], 0) / Math.max(1, T2.reduce((a, [, x]) => a + x.n, 0));
      const cand = T2.filter(([, x]) => x.n >= 10 && x[c] >= 5 && x[c] / x.n >= media + 0.1).sort((a, b) => b[1][c] / b[1].n - a[1][c] / a[1].n)[0];
      if (cand) its.push(["ideia", et, `${esc(nomeC(cand[0]))}: <b>${pct(cand[1][c], cand[1].n)}</b> dos tickets são ${rot}`, `média das transportadoras: ${pct(media, 1)} · ${fmt(cand[1][c])} tickets`, idea, { dim: cand[0], motre: re }]); });
    // inversão = possível erro interno
    const inv = F.filter((r) => /INVERS/.test(norm(r.motivo))).length;
    if (inv >= 5) its.push(["ideia", "Inversão de volumes", `<b>${fmt(inv)}</b> tickets por inversão de volumes`, `${pct(inv, n)} das reposições`, "Inversão costuma ser erro de separação ou etiqueta: conferir se começa no CD (custo nosso) ou na transportadora antes de cobrar.", { motre: "INVERS" }]);
    // reposição total
    const comTp = F.filter((r) => r.tipo_repo), tot = comTp.filter((r) => /TOTAL/.test(norm(r.tipo_repo))).length;
    if (comTp.length >= 10 && tot / comTp.length >= 0.35) its.push(["ideia", "Muita reposição total", `<b>${pct(tot, comTp.length)}</b> foram reposição total`, `${fmt(tot)} de ${fmt(comTp.length)} tickets com tipo informado`, "Reposição total manda o produto inteiro de novo. Avaliar mandar só o volume afetado (parcial) sempre que der: frete e produto mais baratos.", { total: 1 }]);
    // item que mais volta
    const ci = new Map(); F.forEach((r) => (r._itens || []).forEach((v) => ci.set(v, (ci.get(v) || 0) + 1))); const ti = [...ci.entries()].sort((a, b) => b[1] - a[1])[0];
    if (ti && ti[1] >= 5) its.push(["ideia", "Item que mais volta", `Item <b>${esc(ti[0])}</b>${DESC.get(ti[0]) ? " · " + esc(DESC.get(ti[0])) : ""}: <b>${fmt(ti[1])}</b> reposições`, "veja o quadro Itens mais enviados", "Rever a embalagem desse produto com a Qualidade/fornecedor; se o problema se repete numa transportadora, levar o caso para ela.", { item: ti[0] }]);
    // valor médio mais alto
    const vm = T2.filter(([, x]) => x.n >= 10 && x.v).sort((a, b) => b[1].v / b[1].n - a[1].v / a[1].n)[0];
    if (vm && vTot) its.push(["ideia", "Reposição mais cara", `${esc(nomeC(vm[0]))}: <b>${brl(vm[1].v / vm[1].n)}</b> por ticket`, `média geral ${brl(vTot / n)} por ticket`, "Entender por que as reposições dela saem mais caras (produto, total × parcial, região) e usar isso na negociação.", { dim: vm[0] }]);
    // atenção
    const topAb = T2.filter(([, x]) => x.ab).sort((a, b) => b[1].ab - a[1].ab)[0];
    if (topAb) its.push(["atencao", "Mais em aberto", `${esc(nomeC(topAb[0]))}: <b>${fmt(topAb[1].ab)}</b> em aberto`, `${fmt(topAb[1].sem)} sem NF de reposição`, "", { dim: topAb[0], ab: 1 }]);
    if (cmp.ref) { const ca = new Map(), cb = new Map(); cmp.A.forEach((r) => ca.set(val(r, "dim"), (ca.get(val(r, "dim")) || 0) + 1)); cmp.B.forEach((r) => cb.set(val(r, "dim"), (cb.get(val(r, "dim")) || 0) + 1));
      [...ca.entries()].filter(([k, q]) => nomeOk(k) && q >= 5 && q >= (cb.get(k) || 0) * 1.3).sort((a, b) => b[1] - (cb.get(b[0]) || 0) - (a[1] - (cb.get(a[0]) || 0))).slice(0, 3)
        .forEach(([k, q]) => its.push(["atencao", "Transportadora em alta", `${esc(nomeC(k))}: <b>${fmt(q)}</b> em ${rotMes(cmp.ref)}`, `${fmt(cb.get(k) || 0)} em ${rotMes(cmp.ant)}`, "", { dim: k, mes: cmp.ref }])); }
    const ag = F.filter((r) => /AGUARDANDO/.test(norm(r.status))); if (ag.length) its.push(["atencao", "Aguardando transportador", `<b>${fmt(ag.length)}</b> tickets`, "esperando retorno da transportadora", "", { status: ag[0].status }]);
    const sn = F.filter((r) => aberto(r) && !r.nf_promob).length; if (sn) its.push(["atencao", "Sem NF de reposição", `<b>${fmt(sn)}</b> em aberto sem NF emitida`, "ainda não faturados no Promob", "", { ab: 1, semnf: 1 }]);
    const pf = new Map(); F.filter(aberto).forEach((r) => pf.set(val(r, "fila"), (pf.get(val(r, "fila")) || 0) + 1)); const tf = [...pf.entries()].sort((a, b) => b[1] - a[1])[0];
    if (tf) its.push(["atencao", "Fila mais cheia", `${esc(tf[0])}: <b>${fmt(tf[1])}</b>`, "tickets em aberto", "", { fila: tf[0], ab: 1 }]);
    const bloco = (tipo, tit) => { const L = its.filter((x) => x[0] === tipo); return L.length ? `<h3 class="r3-onde-h">${tit}</h3><div class="r3-onde-lista">${L.map(([t, et, a, b, idea, sel]) => `<a href="#" class="r3-al ${t}" data-r3s="${esc(JSON.stringify(sel))}"><span class="r3-tag">${esc(et)}</span><span class="r3-al-tx">${a}</span><small>${esc(b)}</small>${idea ? `<span class="r3-ideia">💡 ${esc(idea)}</span>` : ""}<i>↗</i></a>`).join("")}</div>` : ""; };
    $("r3-alertas").innerHTML = (bloco("ideia", "Ideias para reduzir custo e levar às transportadoras") + bloco("atencao", "Pontos de atenção")) || `<p class="vazio">Nada para destacar com esses filtros.</p>`;
  }
  function transportadoras(F, cmp) {   // comparação com o mês anterior (a quebra por motivo fica na dinâmica)
    const m = new Map(); F.forEach((r) => { const k = val(r, "dim"); const x = m.get(k) || { n: 0, ab: 0, ag: 0, sem: 0, tot: 0, tp: 0, v: 0 };
      x.n++; if (aberto(r)) { x.ab++; if (!r.nf_promob) x.sem++; } if (/AGUARDANDO/.test(norm(r.status))) x.ag++; if (r.tipo_repo) { x.tp++; if (/TOTAL/.test(norm(r.tipo_repo))) x.tot++; } x.v += r._valor; m.set(k, x); });
    const ca = new Map(), cb = new Map(); cmp.A.forEach((r) => ca.set(val(r, "dim"), (ca.get(val(r, "dim")) || 0) + 1)); cmp.B.forEach((r) => cb.set(val(r, "dim"), (cb.get(val(r, "dim")) || 0) + 1));
    const maxN = Math.max(1, ...[...m.values()].map((x) => x.n));
    $("r3-tp-sub").textContent = `Transportadora da nota do ticket. Clique num número para ver os tickets.${cmp.ref ? ` Comparação: ${rotMes(cmp.ref)} × ${rotMes(cmp.ant)}.` : ""}`;
    const nc = cmp.ref ? 12 : 9;
    $("r3-tp-cab").innerHTML = `<tr><th>Transportadora</th><th class="num">Tickets</th><th class="num">% do total</th><th class="num">Em aberto</th><th class="num">Aguard. transp.</th><th class="num">Sem NF</th><th class="num">% reposição total</th><th class="num">Valor NFs</th><th class="num">Valor médio</th>${cmp.ref ? `<th class="num">${esc(rotMes(cmp.ant))}</th><th class="num">${esc(rotMes(cmp.ref))}</th><th class="num">Variação</th>` : ""}</tr>`;
    const ord = [...m.entries()].sort((a, b) => b[1].n - a[1].n), LIM = 15;
    $("r3-tp-corpo").innerHTML = (tpTodas ? ord : ord.slice(0, LIM)).map(([k, x]) => `<tr><td class="r3-tp-nome" title="${esc(k)}"><span class="r3-barra" style="width:${Math.round(x.n * 100 / maxN)}%"></span><span>${esc(nomeC(k))}</span></td><td class="num"><b>${cel(x.n, { dim: k })}</b></td><td class="num">${pct(x.n, F.length)}</td><td class="num r3-vm">${cel(x.ab, { dim: k, ab: 1 })}</td><td class="num r3-la">${cel(x.ag, { dim: k, status: "Aguardando transportador" })}</td><td class="num r3-vm">${cel(x.sem, { dim: k, ab: 1, semnf: 1 })}</td><td class="num">${pct(x.tot, x.tp)}</td><td class="num">${x.v ? brl(x.v) : "–"}</td><td class="num">${x.v ? brl(x.v / x.n) : "–"}</td>${cmp.ref ? `<td class="num">${cel(cb.get(k) || 0, { dim: k, mes: cmp.ant })}</td><td class="num">${cel(ca.get(k) || 0, { dim: k, mes: cmp.ref })}</td><td class="num">${varia(ca.get(k) || 0, cb.get(k) || 0)}</td>` : ""}</tr>`).join("") || `<tr><td colspan="${nc}" class="vazio">Nada com esses filtros.</td></tr>`;
    if (ord.length > LIM) $("r3-tp-corpo").insertAdjacentHTML("beforeend", `<tr class="r3-tp-mais"><td colspan="${nc}"><a href="#" id="r3-tp-todas">${tpTodas ? "▴ Mostrar só as 15 maiores" : `▾ Mostrar todas as ${fmt(ord.length)} transportadoras`}</a></td></tr>`);
  }
  function pivo(F) {
    const L = F.filter((r) => tipoPiv === "ambos" || tp(r) === tipoPiv);
    const ms = selec("mes");
    $("r3-piv-sub").textContent = `Contagem de tickets · ${(() => { const t = selec("tipo"); return t.size === 1 ? (t.has("pre") ? "Reposição Pré Entrega" : "Reposição Pós Entrega") : "pré e pós-entrega (escolha em Pré ou pós, na lateral)"; })()} · ${ms.size ? [...ms].map((m) => rotMes(m)).join(", ") : "todos os meses (escolha o mês no filtro)"}. Clique num número para ver os tickets.`;
    const mots = [...new Set(L.map((r) => val(r, "motivo")))].sort((a, b) => (a === SEM) - (b === SEM) || pt(a, b));
    const linhas = new Map(); L.forEach((r) => { const k = val(r, "dim"); const m = linhas.get(k) || {}; m[val(r, "motivo")] = (m[val(r, "motivo")] || 0) + 1; linhas.set(k, m); });
    const tot = (m) => Object.values(m).reduce((a, b) => a + b, 0);
    const ord = [...linhas.entries()].sort((a, b) => tot(b[1]) - tot(a[1]) || pt(a[0], b[0]));
    const base = { tipo: tipoPiv };
    $("r3-piv-cab").innerHTML = `<tr><th>${esc(DIM[dimPiv][0])}</th>${mots.map((m) => `<th class="num">${esc(m)}</th>`).join("")}<th class="num">Total</th></tr>`;
    $("r3-piv-corpo").innerHTML = ord.map(([k, m]) => `<tr><td title="${esc(k)}">${esc(nomeC(k))}</td>${mots.map((mo) => `<td class="num">${cel(m[mo] || 0, { ...base, dim: k, motivo: mo })}</td>`).join("")}<td class="num"><b>${cel(tot(m), { ...base, dim: k })}</b></td></tr>`).join("") || `<tr><td colspan="${mots.length + 2}" class="vazio">Nada com esses filtros.</td></tr>`;
    const tm = {}; L.forEach((r) => { tm[val(r, "motivo")] = (tm[val(r, "motivo")] || 0) + 1; });
    $("r3-piv-pe").innerHTML = ord.length ? `<tr><th>Total geral</th>${mots.map((mo) => `<th class="num">${cel(tm[mo] || 0, { ...base, motivo: mo })}</th>`).join("")}<th class="num">${cel(L.length, base)}</th></tr>` : "";
  }
  function meses(F) {
    const m = new Map(); F.forEach((r) => { const k = mes(r) || SEM; const x = m.get(k) || { pre: 0, pos: 0, ab: 0, v: 0 }; x[tp(r)]++; if (aberto(r)) x.ab++; x.v += r._valor; m.set(k, x); });
    const ks = [...m.keys()].sort().reverse();
    $("r3-mes-cab").innerHTML = `<tr><th>Mês</th><th class="num">Pré-entrega</th><th class="num">Pós-entrega</th><th class="num">Total</th><th class="num">Ainda em aberto</th><th class="num">Valor NFs de reposição</th></tr>`;
    $("r3-mes-corpo").innerHTML = ks.map((k) => { const x = m.get(k); return `<tr><td>${esc(rotMes(k === SEM ? "" : k))}</td><td class="num">${cel(x.pre, { mes: k, tipo: "pre" })}</td><td class="num">${cel(x.pos, { mes: k, tipo: "pos" })}</td><td class="num"><b>${cel(x.pre + x.pos, { mes: k })}</b></td><td class="num">${cel(x.ab, { mes: k, ab: 1 })}</td><td class="num">${x.v ? brl(x.v) : "–"}</td></tr>`; }).join("") || `<tr><td colspan="6" class="vazio">Nada com esses filtros.</td></tr>`;
  }
  function filas(F) {
    const m = new Map(); F.filter(aberto).forEach((r) => { const k = val(r, "fila"); const x = m.get(k) || { pre: 0, pos: 0, sem: 0 }; x[tp(r)]++; if (!r.nf_promob) x.sem++; m.set(k, x); });
    $("r3-filas").innerHTML = [...m.entries()].sort((a, b) => b[1].pre + b[1].pos - a[1].pre - a[1].pos).map(([k, x]) => `<tr><td>${esc(k)}</td><td class="num">${cel(x.pre, { fila: k, ab: 1, tipo: "pre" })}</td><td class="num">${cel(x.pos, { fila: k, ab: 1, tipo: "pos" })}</td><td class="num"><b>${cel(x.pre + x.pos, { fila: k, ab: 1 })}</b></td><td class="num">${cel(x.sem, { fila: k, ab: 1, semnf: 1 })}</td></tr>`).join("") || `<tr><td colspan="5" class="vazio">Nenhum ticket em aberto.</td></tr>`;
  }

  // descrição dos itens pela planilha de volumes (Base Cadastros, tabela vol_cadastro) — só para mostrar
  const DESC = new Map(), MODELO = new Map();
  async function descricoes() {
    try {
      const cont = new Map(); T.forEach((r) => (r._itens || []).forEach((v) => cont.set(v, (cont.get(v) || 0) + 1)));
      const top = [...cont.entries()].sort((a, b) => b[1] - a[1]).slice(0, 600).map(([v]) => v).filter((v) => !DESC.has(v));
      for (let i = 0; i < top.length; i += 150) { const part = top.slice(i, i + 150);
        const r = await sb().from("vol_cadastro").select("modelo,volume,descricao,produto").in("volume", [...part, ...part.map((v) => v + ".0")]);
        (r.data || []).forEach((c) => { const v = String(c.volume).trim().replace(/\.0$/, ""); if (c.descricao && !DESC.has(v)) DESC.set(v, c.descricao); if (c.modelo && !MODELO.has(v)) MODELO.set(v, c.modelo); }); }
    } catch (_) {}
  }
  let itTodos = false;
  function itens(F) {
    const m = new Map(); let comItem = 0;
    F.forEach((r) => { if ((r._itens || []).length) comItem++; (r._itens || []).forEach((v) => { const x = m.get(v) || { n: 0, pre: 0, pos: 0, av: 0, fa: 0, ex: 0, iv: 0, tr: {} }; x.n++; x[tp(r)]++;
      const mo = norm(r.motivo); if (/AVARIA/.test(mo)) x.av++; else if (/FALTA/.test(mo)) x.fa++; else if (/EXTRAVIO/.test(mo)) x.ex++; else if (/INVERS/.test(mo)) x.iv++;
      const t = val(r, "dim"); x.tr[t] = (x.tr[t] || 0) + 1; m.set(v, x); }); });
    const ord = [...m.entries()].sort((a, b) => b[1].n - a[1].n || pt(a[0], b[0])), LIM = 20;
    $("r3-it-sub").textContent = `Código do volume enviado (coluna volumes_reposição). ${fmt(comItem)} de ${fmt(F.length)} tickets têm item informado. A descrição vem da Planilha de volumes (Base Cadastros)${DESC.size ? "" : ", que ainda não foi enviada ou não tem esses códigos"}. Clique para ver os tickets.`;
    $("r3-it-cab").innerHTML = `<tr><th>Item (volume)</th><th>Descrição</th><th class="num">Tickets</th><th class="num">%</th><th class="num">Pré</th><th class="num">Pós</th><th class="num">Avaria</th><th class="num">Falta vol.</th><th class="num">Extravio</th><th class="num">Inversão</th><th>Transportadora que mais aparece</th></tr>`;
    $("r3-it-corpo").innerHTML = (itTodos ? ord : ord.slice(0, LIM)).map(([v, x]) => { const [tt, tn] = Object.entries(x.tr).sort((a, b) => b[1] - a[1])[0] || ["", 0];
      return `<tr><td>${esc(v)}</td><td>${esc(DESC.get(v) || "–")}${MODELO.get(v) ? ` <small class="r3-mu">${esc(MODELO.get(v))}</small>` : ""}</td><td class="num"><b>${cel(x.n, { item: v })}</b></td><td class="num">${pct(x.n, comItem)}</td><td class="num">${cel(x.pre, { item: v, tipo: "pre" })}</td><td class="num">${cel(x.pos, { item: v, tipo: "pos" })}</td><td class="num">${cel(x.av, { item: v, motre: "AVARIA" })}</td><td class="num">${cel(x.fa, { item: v, motre: "FALTA" })}</td><td class="num">${cel(x.ex, { item: v, motre: "EXTRAVIO" })}</td><td class="num">${cel(x.iv, { item: v, motre: "INVERS" })}</td><td>${tt ? `${esc(nomeC(tt))} <small class="r3-mu">(${cel(tn, { item: v, dim: tt })})</small>` : "–"}</td></tr>`; }).join("") || `<tr><td colspan="11" class="vazio">Nenhum item informado com esses filtros.</td></tr>`;
    if (ord.length > LIM) $("r3-it-corpo").insertAdjacentHTML("beforeend", `<tr class="r3-tp-mais"><td colspan="11"><a href="#" id="r3-it-todos">${itTodos ? "▴ Mostrar só os 20 mais enviados" : `▾ Mostrar todos os ${fmt(ord.length)} itens`}</a></td></tr>`);
  }
  // seleção vinda de um número clicado
  const casaSel = (r, s) => Object.entries(s).every(([k, v]) => k === "item" ? (r._itens || []).includes(v) : k === "motre" ? new RegExp(v).test(norm(r.motivo)) : k === "total" ? /TOTAL/.test(norm(r.tipo_repo)) : k === "ab" ? aberto(r) : k === "semnf" ? !r.nf_promob : k === "tipo" ? (v === "ambos" || tp(r) === v) : k === "dim" ? val(r, "dim") === v : val(r, k) === v);
  const rotSel = (s) => Object.entries(s).filter(([k, v]) => !(k === "tipo" && v === "ambos")).map(([k, v]) => k === "item" ? "item " + v + (DESC.get(v) ? " (" + DESC.get(v) + ")" : "") : k === "motre" ? ({ AVARIA: "avaria", FALTA: "falta de volumes", EXTRAVIO: "extravio", INVERS: "inversão de volumes" }[v] || v) : k === "total" ? "reposição total" : k === "ab" ? "em aberto" : k === "semnf" ? "sem NF emitida" : k === "tipo" ? (v === "pre" ? "pré-entrega" : "pós-entrega") : k === "mes" ? rotMes(v === SEM ? "" : v) : v).join(" · ");
  let listaAtual = [];
  function lista(F) {
    listaAtual = F.slice();
    listaAtual.sort((a, b) => String(b.data_solic || "").localeCompare(String(a.data_solic || "")) || pt(b.ticket, a.ticket));
    $("r3-lista-tit").textContent = `Tickets${cards.size ? " · " + [...cards].map((c) => CARDS.find((x) => x[0] === c)[1]).join(" ou ") : ""} (${fmt(listaAtual.length)})`;
    $("r3-lista-sub").textContent = "Ordenado do mais recente. O número do ticket abre o 360.";
    const ate = pag * 100;
    $("r3-lista").innerHTML = listaAtual.slice(0, ate).map((r) => `<tr><td><a href="https://appv2.360multi.com/tickets/${encodeURIComponent(r.ticket)}" target="_blank" rel="noopener">${esc(r.ticket)}</a></td><td>${brD(r.data_solic)}</td><td>${tp(r) === "pre" ? "Pré" : "Pós"}</td><td>${esc(r.motivo || "")}</td><td>${esc(r.nf_ticket || "")}</td><td>${esc(r.transp_ticket || "")}</td><td>${esc(r.status || "")}</td><td>${esc(r.fila || "")}</td><td>${esc(r.tipo_repo || "")}</td><td>${esc(r.analisado_por || "")}</td><td>${esc((r._nfs || []).join(", "))}</td><td>${esc(r.transp_redesp || r.transp_repo || "")}</td><td class="num">${r._valor ? brl(r._valor) : ""}</td></tr>`).join("") || `<tr><td colspan="13" class="vazio">Nenhum ticket.</td></tr>`;
    $("r3-mais").innerHTML = listaAtual.length > ate ? `Mostrando ${fmt(ate)} de ${fmt(listaAtual.length)}. <a href="#" id="r3-mais-btn">Mostrar mais</a> · o Excel traz todos.` : "";
  }
  const linhaTk = (r) => `<tr><td><a href="https://appv2.360multi.com/tickets/${encodeURIComponent(r.ticket)}" target="_blank" rel="noopener">${esc(r.ticket)}</a></td><td>${brD(r.data_solic)}</td><td>${tp(r) === "pre" ? "Pré" : "Pós"}</td><td>${esc(r.motivo || "")}</td><td>${esc(r.nf_ticket || "")}</td><td>${esc(r.transp_ticket || "")}</td><td>${esc(r.status || "")}</td><td>${esc(r.fila || "")}</td><td>${esc(r.tipo_repo || "")}</td><td>${esc(r.analisado_por || "")}</td><td>${esc((r._nfs || []).join(", "))}</td><td>${esc(r.transp_redesp || r.transp_repo || "")}</td><td class="num">${r._valor ? brl(r._valor) : ""}</td></tr>`;
  let modalL = [], modalNome = "", modalPag = 1, modalNF = null;
  function abrirCasos(L, titulo) {   // janela com os casos de um número clicado (Brenda 11/12: "clicar e me mostrar os casos")
    modalL = L.slice().sort((a, b) => String(b.data_solic || "").localeCompare(String(a.data_solic || "")) || pt(b.ticket, a.ticket)); modalNome = titulo; modalPag = 1; modalNF = null;
    const ab = modalL.filter(aberto).length, sem = modalL.filter((r) => aberto(r) && !r.nf_promob).length, v = modalL.reduce((a, r) => a + r._valor, 0);
    $("r3-modal-tit").textContent = `${titulo} · ${fmt(modalL.length)} tickets`;
    $("r3-modal-sub").textContent = "Segue os filtros da lateral. O número do ticket abre o 360.";
    $("r3-modal-resumo").innerHTML = [["Em aberto", ab, "r3-vm"], ["Sem NF emitida", sem, "r3-vm"], ["Concluídos", modalL.length - ab, ""], ["Pré", modalL.filter((r) => tp(r) === "pre").length, ""], ["Pós", modalL.filter((r) => tp(r) === "pos").length, ""]].map(([r, n, c]) => `<span class="${c}"><small>${r}</small><b>${fmt(n)}</b></span>`).join("") + `<span><small>Valor NFs</small><b>${brl(v)}</b></span>`;
    desenharModal(); $("r3-modal").hidden = false; document.body.classList.add("r3-modal-aberto");
  }
  function desenharModal() { const ate = modalPag * 200; $("r3-modal-corpo").innerHTML = modalL.slice(0, ate).map(linhaTk).join("") || `<tr><td colspan="13" class="vazio">Nenhum ticket.</td></tr>`;
    $("r3-modal-mais").innerHTML = modalL.length > ate ? `Mostrando ${fmt(ate)} de ${fmt(modalL.length)}. <a href="#" id="r3-modal-maisbtn">Mostrar mais</a> · o Excel traz todos.` : ""; }
  const fecharModal = () => { $("r3-modal").hidden = true; document.body.classList.remove("r3-modal-aberto"); };
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("r3-modal").hidden) fecharModal(); });
  const CAB_XL = ["ID Ticket", "ID Any", "ID do pedido", "Data solicitação", "Mês", "Tipo de ticket", "Motivo Reposição", "Nota ticket", "Status do Ticket", "Transportador Nota Ticket", "volumes_reposição", "Fila atual do ticket", "Tipo de reposição", "Reposição Analisada Por", "Transportador definido para envio", "pedido_promob", "NF emitida Promob", "Valor NF Reposição", "Transp. nota reposição (Promob)", "Transp. redespacho nota reposição (Promob)", "Cliente NF emitida", "Em nome de", "Valor CTE"];
  const linhaXL = (r) => [r.ticket, r.id_any, r.pedido, brD(r.data_solic), rotMes(mes(r)), r.tipo, r.motivo, r.nf_ticket, r.status, r.transp_ticket, (r._itens || []).join(", ") || r.volumes, r.fila, r.tipo_repo, r.analisado_por, r.transp_envio, r.pedido_promob, (r._nfs || []).join(", "), r._valor || null, r.transp_repo, r.transp_redesp, [...(r._nfd || new Map()).values()].map((d) => d.cli).filter(Boolean).join(" | "),
    [...(r._nfd || new Map()).values()].map((d) => d.quem === "transp" ? d.transp : d.quem === "cliente" ? "Cliente" : "").filter(Boolean).join(" | "), [...(r._nfd || new Map()).values()].reduce((a, d) => a + d.vcte, 0) || null];
  // Brenda 17/12: exportação com TODAS as colunas da planilha (uma linha por volume, como veio) + série, em nome de quem, CT-e e alerta
  const CAB_FULL = ["ID Ticket", "ID Any", "ID do pedido", "Data solicitação", "Mês", "Motivo Reposição", "Nota ticket", "Status do Ticket", "Transportador Nota Ticket", "Tipo de ticket", "volumes_reposição", "Descrição volume",
    "Fila atual do ticket", "Tipo de reposição", "Reposição Analisada Por", "Transportador definido para envio", "pedido_promob", "NF emitida Promob", "Série NF reposição", "Chave acesso NF Promob", "Cliente NF emitida",
    "Em nome de", "Transportadora (filiais juntas)", "Valor NF Reposição", "Transp. nota reposição (Promob)", "Transp. redespacho nota reposição (Promob)", "Chave CTE", "Valor CTE", "Alerta (transportadora com CT-e)"];
  function abaCompleta(L, nfs) { const tk = new Set(L.map((t) => t.ticket)), porTk = new Map(L.map((t) => [t.ticket, t]));
    return R.filter((r) => tk.has(r.ticket) && (!nfs || nfs.has(r.ticket + "|" + nfKey(r)))).sort((a, b) => String(b.data_solic || "").localeCompare(String(a.data_solic || "")) || pt(b.ticket, a.ticket))
      .map((r) => { const t = porTk.get(r.ticket), d = nfKey(r) && t._nfd ? t._nfd.get(nfKey(r)) : null;
        return [r.ticket, r.id_any, r.pedido, brD(r.data_solic), rotMes(mes(r)), r.motivo, r.nf_ticket, r.status, r.transp_ticket, r.tipo, r.volumes, r.desc_volume, r.fila, r.tipo_repo, r.analisado_por, r.transp_envio, r.pedido_promob,
          r.nf_promob, d ? d.serie : "", r.chave_nf, r.cliente_nf, d ? (d.quem === "transp" ? "Transportadora" : d.quem === "cliente" ? "Cliente" : "") : "", d && d.quem === "transp" ? d.transp : "",
          r.valor != null ? Number(r.valor) : null, r.transp_repo, r.transp_redesp, r.chave_cte, r.valor_cte != null ? Number(r.valor_cte) : null, d && d.quem === "transp" && d.vcte > 0 ? "SIM" : ""]; }); }
  function abaNF(L, nfs) { const out = [];
    L.forEach((t) => (t._nfd || new Map()).forEach((d) => { if (nfs && !nfs.has(t.ticket + "|" + d.k)) return;
      out.push([t.ticket, brD(t.data_solic), rotMes(mes(t)), t.tipo, t.motivo, t.nf_ticket, t.transp_ticket, t.status, t.fila, t.tipo_repo, d.nf, d.serie, d.cli, d.quem === "transp" ? "Transportadora" : d.quem === "cliente" ? "Cliente" : "", d.quem === "transp" ? d.transp : "",
        d.valor || 0, [...d.cte.keys()].filter((k) => k !== "sem chave").join(", "), d.vcte || 0, (d.valor || 0) + (d.vcte || 0), d.quem === "transp" && d.vcte > 0 ? "SIM" : ""]); }));
    return out; }
  const CAB_NF = ["ID Ticket", "Data solicitação", "Mês", "Tipo de ticket", "Motivo", "Nota ticket", "Transportador Nota Ticket", "Status", "Fila atual", "Tipo de reposição", "NF reposição", "Série", "Cliente NF emitida (razão social)", "Em nome de", "Transportadora (filiais juntas)", "Valor NF", "Chave CTE", "Valor CTE", "Total final (NF + CT-e)", "Alerta (transportadora com CT-e)"];
  function excel(L, nome, nfs) {
    if (!window.XLSX) return toast("Excel ainda carregando, tente de novo.", true);
    const wb = XLSX.utils.book_new(), larg = (cab) => cab.map((c) => ({ wch: Math.min(34, Math.max(10, c.length + 2)) }));
    const wd = XLSX.utils.aoa_to_sheet([CAB_FULL, ...abaCompleta(L, nfs)]); wd["!cols"] = larg(CAB_FULL); XLSX.utils.book_append_sheet(wb, wd, "Detalhe (todas as colunas)");
    const nfL = abaNF(L, nfs); if (nfL.length) { const wn = XLSX.utils.aoa_to_sheet([CAB_NF, ...nfL]); wn["!cols"] = larg(CAB_NF); XLSX.utils.book_append_sheet(wb, wn, "Por NF de reposição"); }
    const ws = XLSX.utils.aoa_to_sheet([CAB_XL, ...L.map(linhaXL)]); ws["!cols"] = CAB_XL.map((c) => ({ wch: Math.min(32, Math.max(10, c.length)) }));
    XLSX.utils.book_append_sheet(wb, ws, "Tickets");
    // a dinâmica do jeito que está na tela
    const piv = [...document.querySelectorAll("#r3-piv-cab tr, #r3-piv-corpo tr, #r3-piv-pe tr")].map((tr) => [...tr.children].map((c, i) => (i && /^[\d.–]+$/.test(c.textContent.trim()) ? Number(c.textContent.replace(/\./g, "")) || 0 : c.textContent.trim())));
    if (piv.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[$("r3-piv-sub").textContent], [], ...piv]), "Dinâmica");
    XLSX.writeFile(wb, `${nome}_${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  // ---------- eventos ----------
  box.addEventListener("click", (e) => {
    const ab = e.target.closest("[data-r3abre]");
    if (ab) { e.preventDefault(); e.stopPropagation(); const k = ab.dataset.r3abre, cd = CARDS.find((x) => x[0] === k); abrirCasos(filtrar().filter(cd[3]), cd[1]); return; }
    if (e.target.id === "r3-modal" || e.target.id === "r3-modal-x") { fecharModal(); return; }
    if (e.target.id === "r3-modal-xl") { excel(modalL, "reposicoes_casos", modalNF); return; }
    if (e.target.id === "r3-modal-maisbtn") { e.preventDefault(); modalPag++; desenharModal(); return; }
    const ch = e.target.closest("[data-chipk]"); if (ch) { FS[ch.dataset.chipk].delete(ch.dataset.chipv); pag = 1; desenhar(); return; }
    const sl = e.target.closest("[data-sllimpa]"); if (sl) { e.preventDefault(); FS[sl.dataset.sllimpa].clear(); pag = 1; desenhar(); return; }
    const c = e.target.closest("[data-r3c]");
    if (c) { const k = c.dataset.r3c; if (k === "todos") cards.clear(); else if (cards.has(k)) cards.delete(k); else cards.add(k); pag = 1; desenhar(); return; }
    const ca = e.target.closest("[data-r3cte]"); if (ca) { cteAba = ca.dataset.r3cte; return cteQuadro(porCards(filtrar())); }
    if (e.target.closest("[data-r3cte-todas]")) { cteTodas = !cteTodas; return cteQuadro(porCards(filtrar())); }
    const cn = e.target.closest("[data-r3cten]"); if (cn) { e.preventDefault(); const o = CTE_L.get(cn.dataset.r3cten); if (o) { abrirCasos(o.tks, o.tit); modalNF = o.nfs; } return; }
    if (e.target.closest("[data-r3cte-xl]")) { if (!window.XLSX) return;
      const cab = ["ID Ticket", "Data solicitação", "Tipo de ticket", "Motivo", "Nota ticket", "Transportador Nota Ticket", "NF emitida Promob", "Série", "Cliente NF emitida", "Em nome de (transportadora)", "Chave CTE", "Valor CTE", "Valor NF", "Status", "Fila atual"];
      const L = cteAlertas.map((x) => [x.t.ticket, brD(x.t.data_solic), x.t.tipo, x.t.motivo, x.t.nf_ticket, x.t.transp_ticket, x.d.nf, x.d.serie, x.d.cli, x.d.transp, [...x.d.cte.keys()].join(", "), x.d.vcte, x.d.valor, x.t.status, x.t.fila]);
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([cab, ...L]), "Alertas CT-e"); XLSX.writeFile(wb, `reposicao_alerta_cte_serie${cteAba}_${new Date().toISOString().slice(0, 10)}.xlsx`); return; }
    const s = e.target.closest("[data-r3s]");
    if (s) { e.preventDefault(); const q = JSON.parse(s.dataset.r3s); abrirCasos(porCards(filtrar()).filter((r) => casaSel(r, q)), rotSel(q) || "Todos"); return; }
    if (e.target.id === "r3-tp-todas") { e.preventDefault(); tpTodas = !tpTodas; desenhar(); return; }
    if (e.target.id === "r3-it-todos") { e.preventDefault(); itTodos = !itTodos; desenhar(); return; }
    if (e.target.id === "r3-mais-btn") { e.preventDefault(); pag++; lista(porCards(filtrar())); return; }
    if (e.target.id === "r3-lista-xl") { excel(listaAtual, "reposicoes_lista"); return; }
    if (e.target.id === "r3-excel") { excel(porCards(filtrar()), "reposicoes"); return; }
    if (e.target.id === "r3-limpar") { Object.values(FS).forEach((x) => x.clear()); $("r3-busca").value = ""; cards.clear(); pag = 1; desenhar(); }
  });
  box.addEventListener("change", (e) => {
    if (e.target.dataset && e.target.dataset.slk) { const k = e.target.dataset.slk; if (e.target.checked) FS[k].add(e.target.value); else FS[k].delete(e.target.value); pag = 1; desenhar(); }
  });
  box.addEventListener("toggle", (e) => { const d = e.target.closest && e.target.closest("[data-sl]"); if (d) { if (d.open) abertos.add(d.dataset.sl); else abertos.delete(d.dataset.sl); } }, true);
  box.addEventListener("input", (e) => { const k = e.target.dataset && e.target.dataset.slb; if (!k) return; buscaSl[k] = e.target.value; const q = norm(e.target.value);
    e.target.closest("[data-sl]").querySelectorAll(".r3-op").forEach((l) => (l.hidden = !!q && !norm(l.querySelector(".r3-op-t").textContent).includes(q))); });
  let tBusca = null; $("r3-busca").addEventListener("input", () => { clearTimeout(tBusca); tBusca = setTimeout(() => { pag = 1; desenhar(); }, 250); });

  // ---------- envio da planilha ----------
  const COLS = { ticket: "ID TICKET", id_any: "ID ANY", pedido: "ID DO PEDIDO", data_solic: "DATA SOLICITACAO", motivo: "MOTIVO REPOSICAO", nf_ticket: "NOTA TICKET", status: "STATUS DO TICKET",
    transp_ticket: "TRANSPORTADOR NOTA TICKET", tipo: "TIPO DE TICKET", volumes: "VOLUMES REPOSICAO", fila: "FILA ATUAL DO TICKET", tipo_repo: "TIPO DE REPOSICAO", analisado_por: "REPOSICAO ANALISADA POR",
    transp_envio: "TRANSPORTADOR DEFINIDO PARA ENVIO", pedido_promob: "PEDIDO PROMOB", nf_promob: "NF EMITIDA PROMOB", valor: "VALOR NF REPOSICAO", transp_repo: "TRANSP NOTA REPOSICAO PROMOB", transp_redesp: "TRANSP REDESPACHO NOTA REPOSICAO PROMOB", desc_volume: "DESCRICAO VOLUME",
    chave_nf: "CHAVE ACESSO NF PROMOB", cliente_nf: "CLIENTE NF EMITIDA", chave_cte: "CHAVE CTE", valor_cte: "VALOR CTE" };   // Brenda 17/12: razão social da NF nova + CT-e cobrado (parte 134)   // Brenda 17/12: descrição do volume na própria planilha
  const p2 = (n) => String(n).padStart(2, "0");
  const dataISO = (v) => {
    if (v == null || v === "") return null;
    if (v instanceof Date) return `${v.getFullYear()}-${p2(v.getMonth() + 1)}-${p2(v.getDate())}`;
    if (typeof v === "number") { const d = new Date(Math.round((v - 25569) * 864e5)); return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`; }
    const s = String(v).trim(); let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/); if (m) return `${m[3].length === 2 ? "20" + m[3] : m[3]}-${p2(m[2])}-${p2(m[1])}`; return null;
  };
  const numero = (v) => { if (v == null || v === "") return null; if (typeof v === "number") return v; let s = String(v).trim().replace(/[R$\s]/g, ""); if (/,/.test(s)) s = s.replace(/\./g, "").replace(",", "."); const n = parseFloat(s); return Number.isFinite(n) ? n : null; };
  $("r3-arq").addEventListener("change", async (e) => {
    const arq = e.target.files[0]; e.target.value = ""; if (!arq) return;
    let linhas = [];
    try {
      if (!window.XLSX) throw new Error("O leitor de Excel ainda não carregou. Tente de novo em alguns segundos.");
      const wb = XLSX.read(await arq.arrayBuffer(), { type: "array", cellDates: true, dense: true });
      const nome = wb.SheetNames.find((n) => norm(n) === "REPOSICOES") || wb.SheetNames.find((n) => /REPOSIC/.test(norm(n)));
      if (!nome) throw new Error('Não achei a aba "Reposições" na planilha.');
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[nome], { header: 1, raw: true, defval: null });
      const iCab = rows.findIndex((r) => r && r.some((c) => norm(c) === "ID TICKET"));
      if (iCab < 0) throw new Error('Não achei a coluna "ID Ticket" na aba Reposições.');
      const cab = rows[iCab].map(norm);
      const idx = Object.fromEntries(Object.entries(COLS).map(([k, n]) => [k, cab.findIndex((c) => c === n || c.startsWith(n))]));
      const faltam = ["ticket", "data_solic", "tipo", "status"].filter((k) => idx[k] < 0);
      if (faltam.length) throw new Error("Faltam colunas: " + faltam.map((k) => COLS[k]).join(", "));
      const txt = (r, i) => (i >= 0 && r[i] != null && String(r[i]).trim() !== "" ? String(r[i]).trim().replace(/\.0+$/, "") : null);
      rows.slice(iCab + 1).forEach((r) => { if (!r || !txt(r, idx.ticket)) return; const o = {};
        Object.keys(COLS).forEach((k) => { o[k] = k === "data_solic" ? dataISO(idx[k] >= 0 ? r[idx[k]] : null) : k === "valor" || k === "valor_cte" ? numero(idx[k] >= 0 ? r[idx[k]] : null) : txt(r, idx[k]); });
        if (o.transp_ticket) o.transp_ticket = o.transp_ticket.replace(/\s+/g, " "); linhas.push(o); });
      if (!linhas.length) throw new Error("A aba Reposições está vazia.");
    } catch (err) { toast(err.message, true); return; }
    const nTk = new Set(linhas.map((l) => l.ticket)).size, nPre = new Set(linhas.filter((l) => /PR[EÉ]/i.test(l.tipo || "")).map((l) => l.ticket)).size;
    if (!confirm(`${arq.name}\n\n${fmt(linhas.length)} linhas · ${fmt(nTk)} tickets (${fmt(nPre)} pré-entrega, ${fmt(nTk - nPre)} pós-entrega).\nA planilha nova substitui a anterior.\n\nEnviar?`)) return;
    $("r3-info").textContent = "Enviando…";
    try {
      for (let i = 0; i < linhas.length; i += 1000) {
        const { error } = await sb().rpc("importar_repo360", { linhas: linhas.slice(i, i + 1000), limpar: i === 0, arquivo: arq.name, total: linhas.length });
        if (error) { if (/importar_repo360|function|schema cache/i.test(error.message)) throw new Error("Falta rodar a parte 128 no Supabase (SQL Editor)."); throw error; }
        $("r3-info").textContent = `Enviando… ${fmt(Math.min(i + 1000, linhas.length))} de ${fmt(linhas.length)}`;
      }
    } catch (err) { toast("Erro ao enviar: " + err.message, true); carregou = false; carregar(); return; }
    toast(`Reposição atualizada: ${fmt(nTk)} tickets.`);
    carregou = false; await carregar();
  });

  window.addEventListener("filas-atualizadas", () => { carregou = false; if (!box.hidden) carregar(); });
  new MutationObserver(() => { if (!box.hidden && !carregou) carregar(); }).observe(box, { attributes: true, attributeFilter: ["hidden"] });
  if (!box.hidden && !carregou) setTimeout(carregar, 300);
})();

// Quadros encolhem por inteiro (como zoom) ao arrastar o canto — para caber num print pequeno (Brenda 11/12)
(function () {
  const SEL = "#rp-r360 .r3-main > .cartao, #rp-r360 .rp-duas > .cartao, #rp-r360 #r3-cards, #rp-filas .fo-quadro, #rp-filas #fo-bi";
  const interno = (c) => { const s = getComputedStyle(c); return c.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight); };
  // largura da tabela com as colunas juntas (sem esticar): assim o zoom quase não precisa diminuir as letras
  const natural = (c) => { const tabs = [...c.querySelectorAll("table")]; if (!tabs.length) return interno(c);   // cards: encolhem por igual
    const tinha = c.classList.contains("r3-compacto"), z0 = c.style.getPropertyValue("--r3z");
    c.classList.add("r3-compacto"); c.style.removeProperty("--r3z");
    const w = Math.max(320, ...tabs.map((t) => t.getBoundingClientRect().width));
    if (!tinha) c.classList.remove("r3-compacto"); if (z0) c.style.setProperty("--r3z", z0); return w; };
  function ajusta(c) {
    if (!c.style.width) { c.style.removeProperty("--r3z"); c.classList.remove("r3-encolhido", "r3-compacto"); return; }
    c.classList.add("r3-compacto", "r3-encolhido");
    const z = Math.max(0.35, Math.min(1, interno(c) / (c.__base || natural(c))));
    if (z < 0.999) c.style.setProperty("--r3z", String(z)); else c.style.removeProperty("--r3z");
  }
  document.addEventListener("pointerdown", (e) => {
    const c = e.target.closest && e.target.closest(SEL); if (!c) return;
    if (!c.style.width) c.__base = natural(c);
    if (!c.__ro) { c.__ro = new ResizeObserver(() => ajusta(c)); c.__ro.observe(c); }
  }, true);
  // botões − + ↺ em cada quadro (mais fácil que achar o canto em quadro comprido)
  const liga = (c) => { if (!c.style.width) c.__base = natural(c); if (!c.__ro) { c.__ro = new ResizeObserver(() => ajusta(c)); c.__ro.observe(c); } };
  function garante() { document.querySelectorAll(SEL).forEach((c) => { if (!c.querySelector(":scope > .r3-zoom")) c.insertAdjacentHTML("afterbegin", `<div class="r3-zoom" title="Diminuir ou aumentar o quadro para tirar print"><button type="button" data-rz="-">−</button><button type="button" data-rz="+">+</button><button type="button" data-rz="tela" title="Caber inteiro na tela (para print)">⤢</button><button type="button" data-rz="0" title="Tamanho normal">↺</button></div>`); }); }
  let gt = 0; new MutationObserver(() => { clearTimeout(gt); gt = setTimeout(garante, 150); }).observe(document.body, { childList: true, subtree: true }); setTimeout(garante, 500);
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest(".r3-zoom [data-rz]"); if (!b) return; e.preventDefault(); e.stopPropagation();
    const c = b.closest(SEL); if (!c) return; liga(c);
    if (b.dataset.rz === "0") { c.style.width = ""; ajusta(c); return; }
    const cs = getComputedStyle(c), pad = c.offsetWidth - interno(c) + 0.5;
    if (b.dataset.rz === "tela") {   // encaixa o quadro inteiro na altura da janela (para o print)
      c.style.width = Math.min(c.parentElement.getBoundingClientRect().width, c.__base + pad) + "px"; ajusta(c);
      const h = c.getBoundingClientRect().height, z = Math.min(1, (window.innerHeight - 40) / h);
      if (z < 1) { c.style.width = Math.round(c.__base * z + pad) + "px"; ajusta(c); }
      c.scrollIntoView({ block: "start" }); window.scrollBy(0, -12); return;
    }
    const zAt = parseFloat(c.style.getPropertyValue("--r3z")) || 1;
    const w = Math.min(c.getBoundingClientRect().width, c.__base * zAt + pad), nw = Math.max(220, Math.round(w * (b.dataset.rz === "-" ? 0.85 : 1 / 0.85)));
    const max = c.parentElement.getBoundingClientRect().width; if (nw >= max - 2) { c.style.width = ""; ajusta(c); return; }
    c.style.width = nw + "px"; ajusta(c);
  }, true);
  document.addEventListener("dblclick", (e) => {   // duplo clique no canto volta ao tamanho normal
    const c = e.target.closest && e.target.closest(SEL); if (!c) return;
    const r = c.getBoundingClientRect(); if (e.clientX < r.right - 24 || e.clientY < r.bottom - 24) return;
    c.style.width = ""; c.style.height = ""; ajusta(c);
  });
})();
