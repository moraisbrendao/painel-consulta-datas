// 🧾 CT-e por mais de uma transportadora (Brenda 21/12, pedido do chefe): junta as auditorias de CT-e (fechamento do Paul, aba Fretes)
// de todos os meses, cruza com as cartas de correção (aba "SÓ MKT") e mostra as notas com CT-e emitido por mais de uma transportadora,
// a transportadora errada e o frete cobrado indevidamente (para cobrar via nota de serviço). Resumo por transportadora e por nota.
// Arquivos guardados por mês na tabela cte_auditoria (parte 137) só com o necessário (sem nome de cliente); decisões em cte_decisao.
(function () {
  const $ = (id) => document.getElementById(id);
  const pag = $("pagina-ctedup"); if (!pag) return;
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => Number(n || 0).toLocaleString("pt-BR");
  const brl = (n) => Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const norm = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
  const toast = (msg, erro) => { const t = $("toast"); if (!t) return alert(msg); t.textContent = msg; t.classList.toggle("erro", !!erro); t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 7000); };
  const sb = () => { const c = window.__sb; if (!c) throw new Error("Entre no painel de novo (sessão expirada)."); return c; };
  const num = (v) => { if (v == null || v === "") return 0; if (typeof v === "number") return v; const t = String(v).trim(); return Number(/,\d{1,2}$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t) || 0; };
  const dataISO = (v) => { if (v == null || v === "") return ""; if (typeof v === "number") return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10);
    const s = String(v).trim(), m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : s.slice(0, 10); };
  const br = (s) => { const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(s || ""); };
  const nfKey = (n, s) => `${String(n ?? "").replace(/\.0+$/, "").replace(/\D/g, "").replace(/^0+/, "")}-${String(s ?? "").replace(/\.0+$/, "").replace(/\D/g, "").replace(/^0+(?=\d)/, "")}`;
  // mesma transportadora com nomes diferentes (G.I. TRANSPORTES × G.I. TRANSPORTES LTDA, TRANSVIDAL × TRANSPORTES TRANSVIDAL LTDA…)
  const PAL = /^(TRANSPORTES?|TRANSPORTADORA|TRANSPS|LOGISTICA|LOGISTICAS|LOG|LTDA|EIRELI|ME|SA|CARGAS|EXPRESS|INTEGRADA|RODOVIARIOS?|E|DE|DO|DA|DOS)$/;
  const UNE = [[/TEMPO JUSTO|^VM\b/, "VM"], [/VIA CARGAS|TRANSIGA/, "TRANSIGA"], [/^J ?S\b|TRANS ?SUA/, "TRANS SUA"], [/^G ?I\b/, "GI"], [/FARRAPOS/, "FARRAPOS"], [/DOMINALOG/, "DOMINALOG"], [/MAGALU|MAGAZINE/, "MAGALU"]];
  const chaveTp = (n) => { const t = norm(n); const u = UNE.find(([re]) => re.test(t)); if (u) return u[1]; const w = t.split(" ").filter((p) => p && !PAL.test(p)); return w[0] || t; };
  const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

  // Brenda 21/12: filas do pedido nos tickets do detalhamento (tickets_abertos): destaque para Barrar entrega, Devolução de valor, NFD e Reversa
  const FILAS_ALVO = [[/barr/i, "⛔ Barrar entrega"], [/devolu[cç][aã]o\s+de\s+valor|reembols/i, "💰 Devolução de valor"], [/\bnfd\b|nota\s+fiscal\s+de\s+devolu/i, "🧾 NFD"], [/revers/i, "↩ Reversa"]];
  let FILAS = new Map(), filasPedidas = new Set();
  const alvosDe = (nf) => { const L = FILAS.get(nf) || []; return FILAS_ALVO.filter(([re]) => L.some((x) => re.test(x.fila) || re.test(x.tipo))).map(([, r]) => r); };
  async function lerFilas(nfs) {
    const falta = nfs.filter((n) => !filasPedidas.has(n)); if (!falta.length) return; falta.forEach((n) => filasPedidas.add(n));
    for (let i = 0; i < falta.length; i += 200) { const lote = falta.slice(i, i + 200);
      let { data, error } = await sb().from("tickets_abertos").select("nf,fila,tipo,id_ticket,filas").in("nf", lote);
      if (error) ({ data } = await sb().from("tickets_abertos").select("nf,fila,tipo,id_ticket").in("nf", lote));
      (data || []).forEach((t) => { const L = String(t.filas || "").split("\n").filter(Boolean).map((l) => { const p = l.split("\t");
          return { id: (p[0] || "").trim(), fila: p.slice(1).filter((q) => !/^[§¤]/.test(q)).join(" ").trim(), tipo: (p.find((q) => q.startsWith("§")) || "").slice(1) }; });
        FILAS.set(t.nf, (FILAS.get(t.nf) || []).concat(L.length ? L : [{ id: String(t.id_ticket || ""), fila: t.fila || "", tipo: t.tipo || "" }])); }); }
    desenhar();
  }
  const CC_IGNORA = new Set(["GI"]);   // Brenda 21/12: carta de correção para a G.I. TRANSPORTES não vale (ignorar)
  let ARQ = new Map(), DEC = new Map(), NOTAS = [], MESMA = [], montado = false, carregado = false, card = "indevido", fTp = "", busca = "", ano = new Date().getFullYear(), lista = [];

  // ---------- leitura ----------
  function lerAuditoria(buf) {
    const wb = XLSX.read(buf, { type: "array", sheets: ["Fretes"] });
    const ws = wb.Sheets.Fretes; if (!ws) throw new Error('Não achei a aba "Fretes" na planilha de auditoria.');
    const A = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
    const hi = A.findIndex((r) => r && r.some((c) => norm(c) === "CHAVE NFE")); if (hi < 0) throw new Error('Não achei o cabeçalho (coluna "Chave NFe") na aba Fretes.');
    const H = A[hi].map(norm), c = (n) => H.indexOf(n);
    const C = { cte: c("NUMERO"), emissao: c("DATA DE EMISSAO"), emit: c("EMITENTE"), uf: c("UF CTE"), valor: c("VALOR CTE"), nota: c("NOTA"), serie: H.lastIndexOf("SERIE"), redesp: c("REDESPACHO") };
    for (const [k, v] of Object.entries(C)) if (v < 0 && k !== "redesp" && k !== "uf") throw new Error(`Falta a coluna ${k} na aba Fretes.`);
    const E = [], Ei = new Map(), N = {}; let n = 0;
    for (let r = hi + 1; r < A.length; r++) { const x = A[r]; if (!x || x[C.nota] == null || x[C.emit] == null) continue;
      const em = String(x[C.emit]).trim(); if (!Ei.has(em)) { Ei.set(em, E.length); E.push(em); }
      const k = nfKey(x[C.nota], x[C.serie]); (N[k] = N[k] || []).push([Ei.get(em), Math.round(num(x[C.valor]) * 100) / 100, dataISO(x[C.emissao]), String(x[C.cte] ?? "").replace(/\.0+$/, ""), /^S/i.test(String(x[C.redesp] ?? "")) ? 1 : 0, String(x[C.uf] ?? "")]); n++; }
    return { E, N, total: n };
  }
  function lerCartas(buf) {
    const wb = XLSX.read(buf, { type: "array" });
    const nm = wb.SheetNames.find((s) => /MKT/.test(norm(s))) || wb.SheetNames.find((s) => { const A = XLSX.utils.sheet_to_json(wb.Sheets[s], { header: 1, raw: false, defval: null, sheetRows: 3 }); return A.some((r) => r && r.some((c) => norm(c) === "CORRECAO")); });
    if (!nm) throw new Error('Não achei a aba "SÓ MKT" (nem uma aba com a coluna CORRECAO).');
    const A = XLSX.utils.sheet_to_json(wb.Sheets[nm], { header: 1, raw: false, defval: null });
    const hi = A.findIndex((r) => r && r.some((c) => norm(c) === "CORRECAO")); const H = A[hi].map(norm), c = (n) => H.indexOf(n);
    const C = { nota: c("NRO NOTA"), serie: c("SERIE"), data: c("DATA EVENTO"), hora: c("HORA EVENTO"), corr: c("CORRECAO") };
    const M = {}; let n = 0;
    for (let r = hi + 1; r < A.length; r++) { const x = A[r]; if (!x || !x[C.nota]) continue;
      const txt = String(x[C.corr] || ""), m = txt.match(/raz[aã]o\s+social\s*(?:transportadora)?\s*:?\s*(.*?)\s*(?:CNPJ|$)/i); if (!m || !m[1].trim()) continue;   // só correção de transportadora
      const k = nfKey(x[C.nota], x[C.serie]), quando = dataISO(x[C.data]) + " " + String(x[C.hora] || "");
      if (!M[k] || M[k][0] < quando) M[k] = [quando, m[1].trim()]; n++; }
    return { aba: nm, M, total: n };
  }

  // ---------- telas ----------
  function montar() {
    if (montado) return; montado = true;
    pag.innerHTML = `
      <section class="filtros-cartao filtros-ger" aria-label="Filtros"><span class="filtros-rot">⛉ Filtros</span>
        <label>Busca<input id="cd-busca" type="search" placeholder="NF, nº do CT-e ou transportadora"></label>
        <label>Transportadora<select id="cd-tp"><option value="">Todas</option></select></label></section>
      <div class="titulo-pagina com-acoes"><div><h1>CT-e por mais de uma transportadora</h1>
        <p class="sub">Junta as auditorias de CT-e (aba <b>Fretes</b>) de todos os meses e cruza com as <b>cartas de correção</b>. Mostra as notas com CT-e de mais de uma transportadora, qual é a errada e o frete cobrado indevidamente, para cobrar via nota de serviço.</p>
        <p id="cd-info" class="info-base">Carregando…</p></div>
        <div class="acoes-robo"><button id="cd-xl" class="btn amarelo" type="button">⬇ Excel (resumo + notas)</button></div></div>
      <section class="cartao"><h2>Arquivos por mês</h2><p class="sub">Em cada mês, suba a <b>auditoria de CT-e</b> (fechamento do Paul) e o <b>arquivo de cartas de correção</b>. Subir de novo troca o arquivo daquele mês.</p>
        <div class="tabela-wrap"><table class="tabela-pedidos" id="cd-meses"></table></div></section>
      <section class="kpis" id="cd-cards"></section>
      <div class="dp-grid">
        <section class="cartao"><h2 id="cd-res-tit">Resumo por transportadora errada</h2><p class="sub" id="cd-res-sub">Só notas com a transportadora errada definida (pela carta de correção ou por você).</p><div class="tabela-wrap" style="max-height:440px"><table class="tabela-pedidos" id="cd-resumo"></table></div></section>
        <section class="cartao"><h2>Como cada nota foi classificada</h2><div class="cd-regras" id="cd-regras"></div></section></div>
      <section class="cartao"><div class="cartao-topo" style="display:flex;justify-content:space-between;align-items:center;gap:10px"><h2 id="cd-titulo">Notas</h2><button id="cd-xl-lista" class="btn contorno" type="button">⬇ Baixar esta lista</button></div><div class="tabela-wrap" style="max-height:680px"><table class="tabela-pedidos" id="cd-lista"></table></div><p id="cd-vazio" class="vazio" hidden>Nada aqui.</p></section>`;
    $("cd-busca").addEventListener("input", (e) => { busca = e.target.value.trim().toLowerCase(); desenhar(); });
    $("cd-tp").addEventListener("change", (e) => { fTp = e.target.value; desenhar(); });
    $("cd-xl").addEventListener("click", excel);
    $("cd-xl-lista").addEventListener("click", excelLista);
    pag.addEventListener("change", async (e) => {
      const up = e.target.closest("[data-cd-up]"); if (up) { const f = up.files[0]; up.value = ""; if (f) subir(f, up.dataset.cdUp, up.dataset.cdTipo); return; }
      const d = e.target.closest("[data-cd-dec]"); if (d) { decidir(d.dataset.cdDec, d.value); return; }
    });
    pag.addEventListener("click", (e) => {
      const c = e.target.closest("[data-cd]"); if (c) { card = c.dataset.cd; desenhar(); if (e.target.closest("[data-cd-xl]")) excelLista(); return; }   // ⬇ do canto baixa o Excel do card (Brenda 21/12)
      const t = e.target.closest("[data-cd-tpsel]"); if (t) { fTp = fTp === t.dataset.cdTpsel ? "" : t.dataset.cdTpsel; $("cd-tp").value = fTp; desenhar(); $("cd-lista").scrollIntoView({ behavior: "smooth", block: "start" }); return; }
      const a = e.target.closest("[data-cd-apagar]"); if (a) { apagar(a.dataset.cdApagar, a.dataset.cdTipo); return; }
    });
  }

  async function subir(f, mes, tipo) {
    toast(`Lendo ${f.name}…`);
    try {
      const buf = await f.arrayBuffer(), r = tipo === "aud" ? lerAuditoria(buf) : lerCartas(buf);
      if (!r.total) return toast(tipo === "aud" ? "Não achei CT-e na aba Fretes." : "Não achei correções de transportadora no arquivo.", true);
      let quem = null; try { quem = (await sb().auth.getUser()).data.user.email; } catch (_) {}
      const row = { mes, tipo, arquivo: f.name, dados: tipo === "aud" ? { E: r.E, N: r.N } : { M: r.M, aba: r.aba }, total: r.total, enviado_por: quem, enviado_em: new Date().toISOString() };
      const { error } = await sb().from("cte_auditoria").upsert(row, { onConflict: "mes,tipo" });
      if (error) return toast(/cte_auditoria|does not exist|schema cache/i.test(error.message) ? "Falta rodar a parte 137 no Supabase." : "Não salvou: " + error.message, true);
      ARQ.set(mes + "|" + tipo, row); calcular(); desenhar();
      toast(`${MESES[+mes.slice(5) - 1]}: ${tipo === "aud" ? fmt(r.total) + " CT-e da aba Fretes" : fmt(r.total) + " cartas de correção de transportadora"} salvos.`);
    } catch (e) { toast("Não consegui ler: " + (e.message || e), true); }
  }
  async function apagar(mes, tipo) {
    if (!confirm(`Tirar o arquivo de ${tipo === "aud" ? "auditoria" : "cartas de correção"} de ${MESES[+mes.slice(5) - 1]}?`)) return;
    const { error } = await sb().from("cte_auditoria").delete().eq("mes", mes).eq("tipo", tipo); if (error) return toast(error.message, true);
    ARQ.delete(mes + "|" + tipo); calcular(); desenhar();
  }
  async function decidir(nf, v) {
    let quem = null; try { quem = (await sb().auth.getUser()).data.user.email; } catch (_) {}
    const { error } = v ? await sb().from("cte_decisao").upsert({ nf, errada: v, por: quem, em: new Date().toISOString() }, { onConflict: "nf" }) : await sb().from("cte_decisao").delete().eq("nf", nf);
    if (error) return toast(error.message, true);
    if (v) DEC.set(nf, { nf, errada: v, por: quem }); else DEC.delete(nf); calcular(); desenhar(); toast("Salvo.");
  }

  // Brenda 21/12: ler tudo de uma vez estourava o tempo do Supabase e a aba ficava zerada → lê a lista e depois um arquivo por vez (com nova tentativa)
  async function carregar() {
    montar(); $("cd-info").textContent = "Lendo os arquivos guardados…";
    let falhou = [];
    try {
      const { data: lst, error } = await sb().from("cte_auditoria").select("mes,tipo,arquivo,total,enviado_por,enviado_em"); if (error) throw error;
      ARQ = new Map(); let feitos = 0;
      const um = async (r) => { for (let t = 0; t < 3; t++) { const { data, error: e } = await sb().from("cte_auditoria").select("dados").eq("mes", r.mes).eq("tipo", r.tipo).limit(1);
          if (!e && data && data[0]) { ARQ.set(r.mes + "|" + r.tipo, { ...r, dados: data[0].dados }); break; } if (t === 2) falhou.push(r.mes + " " + (r.tipo === "aud" ? "auditoria" : "cartas")); await new Promise((ok) => setTimeout(ok, 1500)); }
        feitos++; $("cd-info").textContent = `Lendo os arquivos guardados… ${feitos} de ${lst.length}`; };
      const fila = [...(lst || [])]; await Promise.all(Array.from({ length: 3 }, async () => { while (fila.length) await um(fila.shift()); }));
      const d2 = await sb().from("cte_decisao").select("*"); DEC = new Map((d2.data || []).map((r) => [r.nf, r]));
    } catch (e) { ARQ = new Map(); falhou = [/cte_auditoria|does not exist|schema cache/i.test(e.message || "") ? "Falta rodar a parte 137 no Supabase." : "Não consegui ler: " + (e.message || e)]; }
    carregado = true; calcular(); desenhar();
    if (falhou.length) { $("cd-info").textContent = "⚠ Não consegui ler: " + falhou.join(", ") + ". Atualize a página (Ctrl+F5) para tentar de novo. " + $("cd-info").textContent; toast("Alguns arquivos não carregaram: " + falhou.join(", "), true); }
  }

  // ---------- cruzamento ----------
  function calcular() {
    const P = new Map(), CC = new Map();
    [...ARQ.values()].filter((a) => a.tipo === "aud").forEach((a) => { const E = a.dados.E || [];
      Object.entries(a.dados.N || {}).forEach(([k, L]) => { const arr = P.get(k) || []; L.forEach(([ei, v, d, cte, rd, uf]) => ignoraCte(E[ei], v) || arr.push({ tp: E[ei], k: chaveTp(E[ei]), v, d, cte, rd, uf, mes: a.mes })); P.set(k, arr); }); });
    [...ARQ.values()].filter((a) => a.tipo === "cc").forEach((a) => Object.entries(a.dados.M || {}).forEach(([k, [q, t]]) => { if (CC_IGNORA.has(chaveTp(t))) return; const o = CC.get(k); if (!o || o.q < q) CC.set(k, { q, t }); }));
    NOTAS = []; MESMA = [];
    P.forEach((L, nf) => {
      const tps = [...new Set(L.map((x) => x.k))];
      if (tps.length < 2) { if (L.length > 1 && new Set(L.map((x) => x.cte)).size > 1) MESMA.push({ nf, L, tp: L[0].tp, extra: L.slice(1).reduce((s, x) => s + x.v, 0) }); return; }
      const cc = CC.get(nf) || null, ccK = cc ? chaveTp(cc.t) : "", dec = DEC.get(nf);
      const nomes = Object.fromEntries(tps.map((k) => [k, L.find((x) => x.k === k).tp]));
      let sit, erradas = [], certa = "";
      if (dec) { sit = "decidido"; erradas = dec.errada === "nenhuma" ? [] : dec.errada.split("|"); certa = tps.filter((k) => !erradas.includes(k)).map((k) => nomes[k]).join(", "); }
      else if (cc && tps.includes(ccK)) { sit = "cc"; certa = nomes[ccK]; erradas = tps.filter((k) => k !== ccK); }
      else if (cc) sit = "cc_fora";
      else if (L.every((x) => x.rd)) sit = "redesp";
      else sit = "conferir";
      const valor = L.filter((x) => erradas.includes(x.k)).reduce((s, x) => s + x.v, 0);
      NOTAS.push({ nf, L: L.sort((a, b) => a.d.localeCompare(b.d)), tps, nomes, cc, sit, erradas, certa, valor, redesp: L.some((x) => x.rd), dias: diasEntre(L), mes: L.map((x) => x.mes).sort()[0] });
    });
    const T = [...new Set(NOTAS.flatMap((n) => n.tps.map((k) => n.nomes[k])).concat(MESMA.map((m) => m.tp)))].sort();
    if ($("cd-tp")) $("cd-tp").innerHTML = `<option value="">Todas</option>` + T.map((t) => `<option${t === fTp ? " selected" : ""}>${esc(t)}</option>`).join("");
    const nAud = [...ARQ.values()].filter((a) => a.tipo === "aud"), nCte = nAud.reduce((s, a) => s + (a.total || 0), 0);
    if ($("cd-info")) $("cd-info").textContent = nAud.length ? `${nAud.length} mês(es) de auditoria · ${fmt(nCte)} CT-e · ${fmt(P.size)} notas · ${fmt([...ARQ.values()].filter((a) => a.tipo === "cc").length)} arquivo(s) de cartas de correção.` : "Suba a auditoria de CT-e de pelo menos um mês.";
  }
  const SIT = { mesmodia: ["📅 TPs diferentes no mesmo dia", "vermelho", "CT-e de transportadoras diferentes emitidos no mesmo dia, sem redespacho: cara de cobrança duplicada (não é reentrega)"], multi: ["📑 Notas com 2+ CT-e", "", "toda nota com mais de um CT-e emitido (de uma ou de várias TPs)"], indevido: ["💸 TP errada definida", "vermelho", "frete cobrado indevidamente: entra no resumo para cobrar"], conferir: ["🔎 Conferir (sem carta)", "ambar", "redespacho NÃO e sem carta de correção: escolha a TP errada"],
    cc_fora: ["✉ Carta aponta outra TP", "roxo", "a carta de correção indica uma transportadora que não emitiu CT-e"], redesp: ["🔁 Redespacho", "azul", "todos os CT-e marcados como redespacho: provável 1ª perna + entrega"],
    todos: ["Notas com 2+ transportadoras", "", "todas as notas com CT-e de mais de uma TP"], mesma: ["♊ Mesma TP, 2+ CT-e", "", "mesma transportadora emitiu mais de um CT-e para a nota (só informação)"] };
  const temErr = (n) => n.erradas.length > 0;
  // Brenda 21/12: CT-e da Rajlog com valor abaixo de R$ 1,00 são desconsiderados
  const ignoraCte = (tp, v) => /rajlog/i.test(String(tp || "")) && +v < 1;
  // Brenda 21/12: CT-e de TPs diferentes emitidos no MESMO dia (sem redespacho) = cara de cobrança duplicada, não de reentrega
  function diasEntre(L) { const ds = L.map((x) => String(x.d || "").slice(0, 10)).filter(Boolean).sort(); return ds.length < 2 ? null : Math.round((Date.parse(ds[ds.length - 1]) - Date.parse(ds[0])) / 864e5); }
  const mesmoDia = (n) => n.sit !== "redesp" && n.dias === 0;
  const seloDia = (n) => n.dias == null ? "" : mesmoDia(n) ? '<span class="chip vermelho">📅 mesmo dia</span>' : `<small>${n.dias} dia(s) entre o 1º e o último CT-e</small>`;
  function desenhar() {
    montar();
    // quadro de meses
    const linhaArq = (mes, tipo) => { const a = ARQ.get(mes + "|" + tipo), rot = tipo === "aud" ? "Auditoria" : "Carta de correção";
      return `<td>${a ? `✓ <b>${esc(a.arquivo)}</b><br><small>${fmt(a.total)} ${tipo === "aud" ? "CT-e" : "correções"} · ${a.enviado_em ? new Date(a.enviado_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : ""}</small>` : '<small style="color:#98a2b3">—</small>'}</td>
        <td style="white-space:nowrap"><label class="btn ${a ? "contorno" : "amarelo"} mini">⇪ ${a ? "Trocar" : rot}<input type="file" accept=".xlsx,.xls,.xlsm" data-cd-up="${mes}" data-cd-tipo="${tipo}" hidden></label>${a ? ` <button class="btn contorno mini" type="button" data-cd-apagar="${mes}" data-cd-tipo="${tipo}" title="Tirar">🗑</button>` : ""}</td>`; };
    const mAte = ano === new Date().getFullYear() ? new Date().getMonth() + 1 : 12;
    $("cd-meses").innerHTML = `<thead><tr><th>Mês</th><th>Auditoria de CT-e (aba Fretes)</th><th></th><th>Cartas de correção (aba SÓ MKT)</th><th></th></tr></thead><tbody>`
      + Array.from({ length: mAte }, (_, i) => `${ano}-${String(i + 1).padStart(2, "0")}`).map((m) => `<tr><td><b>${MESES[+m.slice(5) - 1]}</b>/${ano}</td>${linhaArq(m, "aud")}${linhaArq(m, "cc")}</tr>`).join("") + "</tbody>";
    const ok = (n) => (!fTp || n.tps.some((k) => n.nomes[k] === fTp)) && (!busca || [n.nf, ...n.L.map((x) => x.cte + " " + x.tp)].join(" ").toLowerCase().includes(busca));
    const B = NOTAS.filter(ok), BM = MESMA.filter((m) => (!fTp || m.tp === fTp) && (!busca || [m.nf, m.tp, ...m.L.map((x) => x.cte)].join(" ").toLowerCase().includes(busca)));
    // Brenda 21/12: um card com todas as notas que têm mais de 1 CT-e (2+ TPs ou mesma TP)
    const BX = [...B.map((n) => ({ nf: n.nf, L: n.L, ntp: n.tps.length, sit: n.sit, valor: n.valor, mes: n.mes })), ...BM.map((m) => ({ nf: m.nf, L: m.L, ntp: 1, sit: "mesma", valor: 0, mes: m.L.map((x) => x.mes).sort()[0] }))]
      .map((x) => ({ ...x, total: x.L.reduce((s, y) => s + y.v, 0) }));
    const grupo = { indevido: B.filter(temErr), conferir: B.filter((n) => n.sit === "conferir"), cc_fora: B.filter((n) => n.sit === "cc_fora"), redesp: B.filter((n) => n.sit === "redesp"), todos: B, mesmodia: B.filter(mesmoDia) };
    const kp = (k, n, extra) => `<button class="kpi ${SIT[k][1]}${card === k ? " ativa" : ""}" data-cd="${k}"><span class="kpi-rot">${SIT[k][0]}</span><b class="kpi-num">${fmt(n)}</b><small>${extra || SIT[k][2]}</small><i data-cd-xl title="Baixar o Excel deste card">⬇</i></button>`;
    $("cd-cards").innerHTML = kp("multi", BX.length, `${fmt(BX.reduce((s, x) => s + x.L.length, 0))} CT-e · ${brl(BX.reduce((s, x) => s + x.total, 0))}`) + kp("indevido", grupo.indevido.length, `${brl(grupo.indevido.reduce((s, n) => s + n.valor, 0))} cobrados indevidamente`) + kp("mesmodia", grupo.mesmodia.length, `${brl(grupo.mesmodia.reduce((s, n) => s + n.L.reduce((t, x) => t + x.v, 0), 0))} em CT-e · não é reentrega`) + kp("conferir", grupo.conferir.length) + kp("cc_fora", grupo.cc_fora.length)
      + kp("redesp", grupo.redesp.length) + kp("todos", B.length) + kp("mesma", BM.length, `${brl(BM.reduce((s, m) => s + m.extra, 0))} nos CT-e a mais (só informação)`);
    // resumo por transportadora: acompanha o card clicado (Brenda 21/12); clicar na TP filtra a lista
    const okb = (n) => !busca || [n.nf, ...n.L.map((x) => x.cte + " " + x.tp)].join(" ").toLowerCase().includes(busca);
    const NA = NOTAS.filter(okb), MA = MESMA.filter(okb);
    const R = new Map(), soma = (nome, nf, L) => { const r = R.get(nome) || { notas: new Set(), ctes: 0, v: 0 }; r.notas.add(nf); r.ctes += L.length; r.v += L.reduce((s, x) => s + x.v, 0); R.set(nome, r); };
    const porEmit = (lst) => lst.forEach((n) => { const G = new Map(); n.L.forEach((x) => G.set(x.k, (G.get(x.k) || []).concat([x]))); G.forEach((L, k) => soma(n.nomes ? n.nomes[k] : n.tp, n.nf, L)); });
    let rt, rs, rc;
    if (card === "indevido") { NA.filter(temErr).forEach((n) => n.erradas.forEach((k) => soma(n.nomes[k], n.nf, n.L.filter((x) => x.k === k)))); rt = "Resumo por transportadora errada"; rs = "Só notas com a transportadora errada definida (pela carta de correção ou por você)."; rc = "Frete indevido"; }
    else if (card === "mesma") { porEmit(MA); rt = "Resumo por transportadora · " + SIT.mesma[0]; rs = "Transportadoras que emitiram mais de um CT-e para a mesma nota."; rc = "Valor dos CT-e"; }
    else { porEmit(card === "multi" ? NA.concat(MA) : card === "todos" ? NA : card === "mesmodia" ? NA.filter(mesmoDia) : NA.filter((n) => n.sit === card)); rt = "Resumo por transportadora · " + SIT[card][0].replace(/^\S+\s/, ""); rs = "Transportadoras que emitiram CT-e para as notas deste card (uma nota aparece em cada TP que emitiu CT-e)."; rc = "Valor dos CT-e"; }
    $("cd-res-tit").textContent = rt; $("cd-res-sub").textContent = rs;
    const RT = [...R].sort((a, b) => b[1].v - a[1].v);
    $("cd-resumo").innerHTML = `<thead><tr><th>Transportadora${card === "indevido" ? " errada" : ""}</th><th>Notas</th><th>CT-e</th><th>${rc}</th></tr></thead><tbody>`
      + (RT.map(([t, r]) => `<tr${t === fTp ? ' class="sel"' : ""}><td><a href="#" data-cd-tpsel="${esc(t)}" onclick="return false">${esc(t)}</a></td><td>${fmt(r.notas.size)}</td><td>${fmt(r.ctes)}</td><td><b>${brl(r.v)}</b></td></tr>`).join("")
        + (RT.length ? `<tr><td><b>Total</b></td><td><b>${fmt(RT.reduce((s, [, r]) => s + r.notas.size, 0))}</b></td><td><b>${fmt(RT.reduce((s, [, r]) => s + r.ctes, 0))}</b></td><td><b>${brl(RT.reduce((s, [, r]) => s + r.v, 0))}</b></td></tr>` : `<tr><td colspan="4" class="vazio">${card === "indevido" ? "Nenhuma nota com transportadora errada definida ainda." : "Nada neste card."}</td></tr>`)) + "</tbody>";
    $("cd-regras").innerHTML = `<ul>
      <li><b>💸 TP errada definida:</b> a nota tem carta de correção apontando uma das transportadoras que emitiram CT-e: essa é a certa, as outras são as erradas e o valor dos CT-e delas é o frete indevido. Você também pode escolher a TP errada à mão na lista.</li>
      <li><b>🔎 Conferir:</b> CT-e de 2+ transportadoras, sem carta de correção e com algum CT-e sem redespacho. Escolha a TP errada (ou "Nenhuma") na coluna da lista.</li>
      <li><b>✉ Carta aponta outra TP:</b> a carta de correção indica uma transportadora que não tem CT-e nessa nota.</li>
      <li><b>🔁 Redespacho:</b> todos os CT-e estão marcados "Redespacho = SIM" na auditoria (normalmente 1ª perna + entrega). Não entram na cobrança, a não ser que você marque.</li>
      <li>Cartas de correção para a <b>G.I. Transportes</b> são ignoradas.</li>
      <li>CT-e da <b>Rajlog</b> com valor abaixo de R$ 1,00 são desconsiderados.</li>
      <li><b>📅 TPs diferentes no mesmo dia:</b> CT-e de transportadoras diferentes emitidos na mesma data e sem redespacho. Reentrega sai dias depois, então isso tem cara de cobrança duplicada (a nota continua também no card da sua situação).</li>
      <li>Mesma transportadora com nomes diferentes conta como uma só (ex.: Tempo Justo = VM, Via Cargas = Transiga).</li></ul>`;
    // lista
    if (card === "multi") {
      const F = [...BX].sort((a, b) => b.L.length - a.L.length || b.total - a.total || a.nf.localeCompare(b.nf)); lista = F;
      lerFilas(F.map((n) => n.nf)).catch(() => {});
      const NX = { decidido: "TP errada definida por você", cc: "TP errada pela carta", cc_fora: "carta aponta outra TP", redesp: "redespacho", conferir: "conferir", mesma: "mesma TP" };
      $("cd-titulo").textContent = `${SIT.multi[0]}${fTp ? " · " + fTp : ""} (${fmt(F.length)})`;
      $("cd-lista").innerHTML = `<thead><tr><th>NF</th><th>Qtd CT-e</th><th>Transportadoras</th><th>CT-e emitidos</th><th>Valor total dos CT-e</th><th>Filas do pedido (tickets)</th></tr></thead><tbody>`
        + F.slice(0, 1500).map((n) => `<tr><td><b>${esc(n.nf)}</b><br><small>${esc(MESES[+String(n.mes || "").slice(5) - 1] || "")}</small></td><td><b>${n.L.length}</b></td>
          <td>${n.ntp === 1 ? "1 (mesma TP)" : n.ntp}<br><small>${esc(NX[n.sit] || "")}</small></td>
          <td>${n.L.map((x) => `<div><b>${esc(x.tp)}</b> · CT-e ${esc(x.cte)} · ${brl(x.v)} · ${br(x.d)}${x.uf ? " · " + esc(x.uf) : ""}${x.rd ? " · redesp." : ""}</div>`).join("")}</td>
          <td>${brl(n.total)}</td>
          <td>${alvosDe(n.nf).map((a) => `<span class="chip vermelho cd-fila">${esc(a)}</span>`).join(" ")}${(FILAS.get(n.nf) || []).map((x) => `<div><small>${esc(x.fila || "(sem fila)")}${x.tipo ? " · " + esc(x.tipo) : ""}${x.id ? ` · <a href="https://appv2.360multi.com/tickets/${encodeURIComponent(x.id)}" target="_blank" rel="noopener noreferrer">#${esc(x.id)}</a>` : ""}</small></div>`).join("") || (filasPedidas.has(n.nf) ? '<small style="color:#98a2b3">sem ticket aberto</small>' : '<small style="color:#98a2b3">…</small>')}</td></tr>`).join("") + "</tbody>";
      $("cd-vazio").hidden = F.length > 0; return;
    }
    if (card === "mesma") {
      $("cd-titulo").textContent = `${SIT.mesma[0]} (${fmt(BM.length)})`;
      $("cd-lista").innerHTML = `<thead><tr><th>NF</th><th>Transportadora</th><th>CT-e</th><th>Valor dos CT-e a mais</th></tr></thead><tbody>`
        + BM.slice(0, 1500).map((m) => `<tr><td><b>${esc(m.nf)}</b></td><td>${esc(m.tp)}</td><td>${m.L.map((x) => `${esc(x.cte)} · ${brl(x.v)} · ${br(x.d)}`).join("<br>")}</td><td>${brl(m.extra)}</td></tr>`).join("") + "</tbody>";
      $("cd-vazio").hidden = BM.length > 0; lista = BM; return;
    }
    const F = [...grupo[card]].sort((a, b) => b.valor - a.valor || a.nf.localeCompare(b.nf)); lista = F;
    lerFilas(NOTAS.map((n) => n.nf)).catch(() => {});
    $("cd-titulo").textContent = `${SIT[card][0]}${fTp ? " · " + fTp : ""} (${fmt(F.length)})`;
    const NS = { decidido: "definida por você", cc: "pela carta de correção", cc_fora: "carta aponta outra TP", redesp: "redespacho", conferir: "conferir" };
    $("cd-lista").innerHTML = `<thead><tr><th>NF</th><th>CT-e emitidos</th><th>Datas dos CT-e</th><th>Redespacho</th><th>Carta de correção</th><th>TP certa</th><th>TP errada</th><th>Frete indevido</th><th>Filas do pedido (tickets)</th></tr></thead><tbody>`
      + F.slice(0, 1500).map((n) => { const d = DEC.get(n.nf);
        return `<tr><td><b>${esc(n.nf)}</b><br><small>${esc(MESES[+n.mes.slice(5) - 1] || "")}</small></td>
          <td>${n.L.map((x) => `<div class="${n.erradas.includes(x.k) ? "cd-err" : ""}"><b>${esc(x.tp)}</b> · CT-e ${esc(x.cte)} · ${brl(x.v)} · ${br(x.d)}${x.uf ? " · " + esc(x.uf) : ""}</div>`).join("")}</td>
          <td>${seloDia(n)}</td>
          <td>${n.L.every((x) => x.rd) ? "SIM" : n.redesp ? "em parte" : "NÃO"}</td>
          <td>${n.cc ? `${esc(n.cc.t)}<br><small>${esc(br(n.cc.q))}</small>` : '<small style="color:#98a2b3">—</small>'}</td>
          <td>${esc(n.certa)}<br><small>${esc(NS[n.sit] || "")}</small></td>
          <td><select data-cd-dec="${esc(n.nf)}"><option value="">${n.sit === "cc" ? "pela carta: " + esc(n.erradas.map((k) => n.nomes[k]).join(", ")) : "— escolher —"}</option>
            ${n.tps.map((k) => `<option value="${esc(k)}"${d && d.errada === k ? " selected" : ""}>${esc(n.nomes[k])}</option>`).join("")}<option value="nenhuma"${d && d.errada === "nenhuma" ? " selected" : ""}>Nenhuma (está certo)</option></select></td>
          <td>${n.valor ? `<b style="color:#b42318">${brl(n.valor)}</b>` : ""}</td>
          <td>${alvosDe(n.nf).map((a) => `<span class="chip vermelho cd-fila">${esc(a)}</span>`).join(" ")}${(FILAS.get(n.nf) || []).map((x) => `<div><small>${esc(x.fila || "(sem fila)")}${x.tipo ? " · " + esc(x.tipo) : ""}${x.id ? ` · <a href="https://appv2.360multi.com/tickets/${encodeURIComponent(x.id)}" target="_blank" rel="noopener noreferrer">#${esc(x.id)}</a>` : ""}</small></div>`).join("") || (filasPedidas.has(n.nf) ? '<small style="color:#98a2b3">sem ticket aberto</small>' : '<small style="color:#98a2b3">…</small>')}</td></tr>`; }).join("") + "</tbody>";
    $("cd-vazio").hidden = F.length > 0;
  }

  // Brenda 21/12: baixar a lista que está na tela (card + filtros)
  function excelLista() {
    if (!lista.length) return toast("Nada nesta lista para baixar.", true);
    const SN = { decidido: "TP errada definida (manual)", cc: "TP errada definida (carta de correção)", cc_fora: "Carta aponta outra TP", redesp: "Redespacho", conferir: "Conferir" };
    const SX = { ...SN, mesma: "Mesma TP" };
    const L = card === "multi"
      ? lista.flatMap((n) => n.L.map((x) => ({ NF: n.nf, "Qtd CT-e da nota": n.L.length, "Qtd transportadoras": n.ntp, Situação: SX[n.sit] || "", Transportadora: x.tp, "Nº CT-e": x.cte, "Emissão CT-e": br(x.d), "UF CT-e": x.uf, "Valor CT-e (R$)": x.v, Redespacho: x.rd ? "SIM" : "NÃO",
          "Valor total dos CT-e da nota (R$)": Math.round(n.total * 100) / 100, "Barrar / Devolução de valor / NFD / Reversa": alvosDe(n.nf).map((a) => a.replace(/^\S+\s/, "")).join(" | "), "Filas do pedido": (FILAS.get(n.nf) || []).map((y) => y.fila + (y.tipo ? " (" + y.tipo + ")" : "")).join(" | ") })))
      : card === "mesma"
      ? lista.flatMap((m) => m.L.map((x) => ({ NF: m.nf, Transportadora: x.tp, "Nº CT-e": x.cte, "Emissão CT-e": br(x.d), "UF CT-e": x.uf, "Valor CT-e (R$)": x.v })))
      : lista.flatMap((n) => n.L.map((x, i) => ({ NF: n.nf, Situação: SN[n.sit], "Dias entre os CT-e": n.dias, "Mesmo dia (cara de duplicada)": mesmoDia(n) ? "SIM" : "", Transportadora: x.tp, "Nº CT-e": x.cte, "Emissão CT-e": br(x.d), "UF CT-e": x.uf, "Valor CT-e (R$)": x.v, Redespacho: x.rd ? "SIM" : "NÃO",
          "Carta de correção": n.cc ? n.cc.t : "", "Data da carta": n.cc ? br(n.cc.q) : "", "TP certa": n.certa, "É a TP errada": n.erradas.includes(x.k) ? "SIM" : "", "Frete indevido deste CT-e (R$)": n.erradas.includes(x.k) ? x.v : 0, "1ª linha da nota (contar notas)": i === 0 ? 1 : 0,
          "Barrar / Devolução de valor / NFD / Reversa": alvosDe(n.nf).map((a) => a.replace(/^\S+\s/, "")).join(" | "), "Filas do pedido": (FILAS.get(n.nf) || []).map((x) => x.fila + (x.tipo ? " (" + x.tipo + ")" : "")).join(" | ") })));
    const wb = XLSX.utils.book_new();
    // Brenda 21/12: a aba Resumo bate com o card (notas e frete indevido); a Lista tem 1 linha por CT-e
    if (card !== "mesma" && card !== "multi") XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Card", SIT[card] ? SIT[card][0] : card], ["Notas", lista.length], ["CT-e (linhas da aba Lista)", L.length],
      ["Frete indevido (R$)", Math.round(lista.reduce((s, n) => s + n.valor, 0) * 100) / 100], [], ["A aba Lista tem uma linha por CT-e. Para somar o frete indevido use a coluna \"Frete indevido deste CT-e\"; para contar notas some a coluna \"1ª linha da nota\"."]]), "Resumo");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(L), "Lista");
    XLSX.writeFile(wb, `cte_${(SIT[card] ? SIT[card][0] : card).replace(/[^\wÀ-ú]+/g, "_").replace(/^_|_$/g, "").slice(0, 40)}_${new Date().toISOString().slice(0, 10)}.xlsx`);
  }
  function excel() {
    if (!NOTAS.length) return toast("Suba a auditoria de pelo menos um mês.", true);
    const R = new Map(); NOTAS.filter(temErr).forEach((n) => n.erradas.forEach((k) => { const nome = n.nomes[k], r = R.get(nome) || { notas: new Set(), ctes: 0, v: 0 }; const L = n.L.filter((x) => x.k === k); r.notas.add(n.nf); r.ctes += L.length; r.v += L.reduce((s, x) => s + x.v, 0); R.set(nome, r); }));
    const res = [...R].sort((a, b) => b[1].v - a[1].v).map(([t, r]) => ({ "Transportadora errada": t, Notas: r.notas.size, "CT-e": r.ctes, "Frete indevido (R$)": Math.round(r.v * 100) / 100 }));
    const SN = { decidido: "TP errada definida (manual)", cc: "TP errada definida (carta de correção)", cc_fora: "Carta aponta outra TP", redesp: "Redespacho", conferir: "Conferir" };
    const notas = [], ctes = [];
    NOTAS.forEach((n) => { notas.push({ NF: n.nf, Situação: SN[n.sit], "Dias entre os CT-e": n.dias, "Mesmo dia (cara de duplicada)": mesmoDia(n) ? "SIM" : "", "Transportadoras": n.tps.map((k) => n.nomes[k]).join(" | "), Redespacho: n.L.every((x) => x.rd) ? "SIM" : n.redesp ? "em parte" : "NÃO",
        "Carta de correção": n.cc ? n.cc.t : "", "Data da carta": n.cc ? br(n.cc.q) : "", "TP certa": n.certa, "TP errada": n.erradas.map((k) => n.nomes[k]).join(" | "), "Frete indevido (R$)": Math.round(n.valor * 100) / 100,
        "Barrar / Devolução de valor / NFD / Reversa": alvosDe(n.nf).map((a) => a.replace(/^\S+\s/, "")).join(" | "), "Filas do pedido": (FILAS.get(n.nf) || []).map((x) => x.fila + (x.tipo ? " (" + x.tipo + ")" : "")).join(" | ") });
      n.L.forEach((x) => ctes.push({ NF: n.nf, Transportadora: x.tp, "Nº CT-e": x.cte, "Emissão CT-e": br(x.d), "UF CT-e": x.uf, "Valor CT-e (R$)": x.v, Redespacho: x.rd ? "SIM" : "NÃO", "É a TP errada": n.erradas.includes(x.k) ? "SIM" : "", Situação: SN[n.sit] })); });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(res.length ? res : [{ "Transportadora errada": "(nenhuma definida ainda)" }]), "Resumo por TP");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(notas), "Por nota");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(ctes), "CT-e das notas");
    if (MESMA.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(MESMA.flatMap((m) => m.L.map((x) => ({ NF: m.nf, Transportadora: x.tp, "Nº CT-e": x.cte, "Emissão CT-e": br(x.d), "Valor CT-e (R$)": x.v })))), "Mesma TP 2+ CT-e");
    XLSX.writeFile(wb, `cte_mais_de_uma_tp_${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  new MutationObserver(() => { if (!pag.hidden && window.__sb) carregar(); }).observe(pag, { attributes: true, attributeFilter: ["hidden"] });
  if (!pag.hidden) setTimeout(carregar, 1500);
})();
