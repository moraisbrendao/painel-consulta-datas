// 💸 Débitos pela planilha (Brenda 18/12): ela sobe o relatório de tickets da fila "Análise de débitos" do Multi360
// e a aba mostra, em cards, o que está acontecendo com cada ticket. NENHUM robô atua no 360 aqui (só leitura da planilha).
// Cruza com a planilha de Reposições (repo360) pelo ID Anymarket (e NF original) → NF de reposição em nome de quem, CT-e, fila.
// Planilha guardada na tabela debitos_plan (parte 135) para todos verem; sem a tabela, fica só neste navegador.
(function () {
  const $ = (id) => document.getElementById(id);
  const box = $("db-plan"); if (!box) return;
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => Number(n || 0).toLocaleString("pt-BR");
  const brl = (n) => Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const num = (v) => { if (v == null || v === "") return 0; if (typeof v === "number") return v; const t = String(v).trim(); return Number(/,\d{1,2}$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t) || 0; };
  const norm = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
  const toast = (msg, erro) => { const t = $("toast"); if (!t) return alert(msg); t.textContent = msg; t.classList.toggle("erro", !!erro); t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 6000); };
  const sb = () => { const c = window.__sb; if (!c) throw new Error("Entre no painel de novo (sessão expirada)."); return c; };
  const LS = "painel.debplan";
  const dt = (v) => { if (!v) return ""; if (typeof v === "number") return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 19).replace("T", " "); return String(v).trim(); };
  const br = (s) => s ? s.slice(0, 10).split("-").reverse().join("/") : "";
  const dias = (s) => { const t = Date.parse(String(s || "").slice(0, 10)); return isNaN(t) ? null : Math.floor((Date.now() - t) / 864e5); };
  const une = (n) => (window.__r3une ? window.__r3une(n) : String(n || "").trim());
  const TK = (id) => id ? `<a href="https://appv2.360multi.com/tickets/${encodeURIComponent(id)}" target="_blank" rel="noopener noreferrer">${esc(id)} ↗</a>` : "—";

  let P = null, REPO = null, LIN = [], card = "todos", fTransp = "", busca = "", montado = false;

  // situação de cada ticket de débito (uma só, a soma dos cards bate com o total da planilha)
  const SIT = [
    ["transp", "🚚 NF em nome da transportadora", "verde", "NF de reposição emitida em nome da TP: dá para seguir com a cobrança"],
    ["cliente", "👤 NF em nome do cliente", "vermelho", "a NF de reposição saiu em nome do cliente"],
    ["nfsem", "🧾 NF emitida sem destinatário", "", "tem NF de reposição, mas a planilha de reposições não diz em nome de quem"],
    ["andamento", "⏳ Reposição sem NF ainda", "ambar", "ticket de reposição em aberto e ainda sem NF emitida"],
    ["concsem", "❔ Reposição concluída sem NF", "roxo", "o ticket de reposição fechou, mas não tem NF na planilha de reposições"],
    ["semrep", "🔎 Reposição não achada", "azul", "não achei ticket de reposição para esse pedido na planilha de reposições"],
    ["cancel", "↩ Débito de cancelamento", "roxo", "tickets de débito do tipo Cancelamento"]];
  const SITN = Object.fromEntries(SIT.map((s) => [s[0], s[1]]));
  // Brenda 18/12: os cards da regra antiga (do robô), agora calculados pela planilha. Não somam: um ticket pode estar em mais de um.
  const parcial = (x) => /parcial/i.test(x.tipo_rep || (x.rep && x.rep.tipo_repo) || "");
  const fechou = (x) => x.rep && /conclu|resolvid|encerrad|finaliz/i.test(x.rep.status || "");
  const REGRA = [
    ["r_afazer", "A fazer (entra na regra)", "ambar", "reposição parcial com NF de reposição em nome da TP", (x) => x.sit === "transp" && parcial(x)],
    ["r_pendnf", "Pendente nota de cobrança para atuar", "", "reposição parcial ainda sem NF emitida", (x) => (x.sit === "andamento" || x.sit === "concsem") && parcial(x)],
    ["r_cli", "Reposição parcial em nome do cliente", "vermelho", "a NF de reposição está em nome do cliente, não da transportadora", (x) => x.sit === "cliente" && parcial(x)],
    ["r_fech", "Reposição fechada · débito aberto", "vermelho", "o ticket de reposição já fechou e o débito segue em Análise de débitos", (x) => fechou(x)],
    ["r_semrep", "Débito sem reposição achada", "", "não achei a reposição pelo ID Anymarket / NF", (x) => x.sit === "semrep"],
    ["r_cancel", "Débito de cancelamento", "roxo", "tickets de débito do tipo Cancelamento", (x) => x.sit === "cancel"],
    ["r_fora", "Fora da regra", "azul", "reposição total ou sem tipo (parcial/total)", (x) => x.sit !== "cancel" && x.sit !== "semrep" && !parcial(x)]];
  const REGN = Object.fromEntries(REGRA.map((r) => [r[0], r]));

  function montar() {
    if (montado) return; montado = true;
    box.innerHTML = `
      <section class="filtros-cartao filtros-ger" aria-label="Filtros"><span class="filtros-rot">⛉ Filtros</span>
        <label>Busca<input id="dp-busca" type="search" placeholder="Ticket, NF, pedido ou ID Anymarket"></label>
        <label>Transportadora<select id="dp-transp"><option value="">Todas</option></select></label></section>
      <div class="titulo-pagina com-acoes"><div><h1>Débitos</h1>
        <p class="sub">Suba o relatório de tickets da fila <b>Análise de débitos</b> do Multi360. Cada ticket aparece num card com o que está acontecendo, cruzando com a planilha de <b>Reposições</b> (NF de reposição, em nome de quem saiu, CT-e). Nenhum robô atua no 360 nesta aba.</p>
        <p id="dp-info" class="info-base">Nenhuma planilha ainda.</p></div>
        <div class="acoes-robo"><label class="btn amarelo">⇪ Subir planilha de débitos<input id="dp-arq" type="file" accept=".xlsx,.xls,.csv" hidden></label>
          <button id="dp-xl" class="btn contorno" type="button">⬇ Excel</button></div></div>
      <section class="kpis" id="dp-cards"></section>
      <h3 class="dp-sub">Pela regra do débito <small>(os mesmos cards de antes do robô, calculados pela planilha; um ticket pode aparecer em mais de um)</small></h3>
      <section class="kpis" id="dp-regra"></section>
      <div class="dp-grid">
        <section class="cartao"><h2>Por transportadora</h2><div class="tabela-wrap" style="max-height:420px"><table class="tabela-pedidos" id="dp-tp"></table></div></section>
        <section class="cartao"><h2>Onde está a reposição (fila)</h2><div class="tabela-wrap" style="max-height:420px"><table class="tabela-pedidos" id="dp-fila"></table></div>
          <h2 style="margin-top:14px">Há quanto tempo o débito está na fila</h2><div class="tabela-wrap"><table class="tabela-pedidos" id="dp-idade"></table></div></section></div>
      <section class="cartao"><h2 id="dp-titulo">Tickets</h2><div class="tabela-wrap" style="max-height:640px"><table class="tabela-pedidos" id="dp-lista"></table></div><p id="dp-vazio" class="vazio" hidden>Nada aqui.</p></section>`;
    $("dp-arq").addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) subir(f); });
    $("dp-busca").addEventListener("input", (e) => { busca = e.target.value.trim().toLowerCase(); desenhar(); });
    $("dp-transp").addEventListener("change", (e) => { fTransp = e.target.value; desenhar(); });
    $("dp-xl").addEventListener("click", excel);
    box.addEventListener("click", (e) => {
      const c = e.target.closest("[data-dp]"); if (c) { card = card === c.dataset.dp && card !== "todos" ? "todos" : c.dataset.dp; desenhar(); return; }
      const t = e.target.closest("[data-dp-tp]"); if (t) { fTransp = fTransp === t.dataset.dpTp ? "" : t.dataset.dpTp; $("dp-transp").value = fTransp; desenhar(); $("dp-lista").scrollIntoView({ behavior: "smooth", block: "start" }); return; }
      const f = e.target.closest("[data-dp-fila]"); if (f) { busca = ""; $("dp-busca").value = ""; filaSel = filaSel === f.dataset.dpFila ? "" : f.dataset.dpFila; desenhar(); return; }
      const i = e.target.closest("[data-dp-id]"); if (i) { idSel = idSel === i.dataset.dpId ? "" : i.dataset.dpId; desenhar(); return; }
    });
  }
  let filaSel = "", idSel = "";

  // ---------- leitura da planilha ----------
  async function subir(f) {
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array" });
      let linhas = null;
      for (const nm of wb.SheetNames) { const A = XLSX.utils.sheet_to_json(wb.Sheets[nm], { header: 1, raw: true, defval: null });
        const h = A.findIndex((r) => r && r.some((c) => norm(c) === "ID DO TICKET")); if (h < 0) continue;
        const cab = A[h].map((c) => String(c ?? "").trim()); linhas = A.slice(h + 1).filter((r) => r && r.some((c) => c != null && c !== "")).map((r) => Object.fromEntries(cab.map((c, i) => [c, r[i]]))); break; }
      if (!linhas) return toast("Não achei a coluna \"ID do Ticket\" na planilha.", true);
      const col = (o, ...ns) => { for (const n of ns) { const k = Object.keys(o).find((c) => norm(c) === norm(n)); if (k != null && o[k] != null && o[k] !== "") return o[k]; } return ""; };
      // só o que precisa (sem dados pessoais do cliente)
      const L = linhas.map((o) => ({ tk: String(col(o, "ID do Ticket")).replace(/\.0+$/, ""), tipo: String(col(o, "Tipo")), tipo_rep: String(col(o, "Tipo de Reposição")), motivo: String(col(o, "Motivo")),
        fila: String(col(o, "Fila")), status: String(col(o, "Status")), criado_por: String(col(o, "Criado por")), id_any: String(col(o, "ID Anymarket")).replace(/\.0+$/, ""),
        pedido: String(col(o, "Pedido canal")), canal: String(col(o, "Canal")), criado: dt(col(o, "Criação do ticket")), atualizado: dt(col(o, "Data última atualização do ticket")),
        entrega: dt(col(o, "Data de entrega")), cancel: dt(col(o, "Data do cancelamento")), nf: String(col(o, "Nota fiscal")), nf_num: String(col(o, "Número da nota")).replace(/\.0+$/, ""),
        transp: String(col(o, "Transportador Promob")), redesp: String(col(o, "Transportador redespacho Promob")), transp_tk: String(col(o, "Transportadora do Ticket")),
        st_ip: String(col(o, "Status Intelipost")), frete: num(col(o, "Frete")), valor_prod: num(col(o, "Valor Produtos")), valor_ped: num(col(o, "Valor Pedido")) })).filter((x) => x.tk);
      P = { arquivo: f.name, linhas: L, total: L.length, enviado_em: new Date().toISOString() };
      try { localStorage.setItem(LS, JSON.stringify(P)); } catch (_) {}
      let quem = null; try { quem = (await sb().auth.getUser()).data.user.email; } catch (_) {} P.enviado_por = quem;
      const { error } = await sb().from("debitos_plan").upsert({ id: 1, arquivo: f.name, linhas: L, total: L.length, enviado_em: P.enviado_em, enviado_por: quem });
      if (error) toast(/debitos_plan|does not exist|schema cache/i.test(error.message) ? "Planilha lida (só neste navegador). Para todos verem, rode a parte 135 no Supabase." : "Lida, mas não salvou para todos: " + error.message, true);
      else toast(`Planilha de débitos salva: ${fmt(L.length)} tickets.`);
      await calcular(); desenhar();
    } catch (e) { toast("Não consegui ler a planilha: " + (e.message || e), true); }
  }

  async function carregar() {
    montar();
    try { const { data, error } = await sb().from("debitos_plan").select("*").eq("id", 1).maybeSingle(); if (!error && data) P = data; } catch (_) {}
    if (!P) { try { P = JSON.parse(localStorage.getItem(LS) || "null"); } catch (_) {} }
    if (!P) { $("dp-info").textContent = "Nenhuma planilha ainda. Suba o relatório de tickets da fila Análise de débitos."; desenhar(); return; }
    $("dp-info").textContent = "Carregando a planilha de reposições para cruzar…";
    await calcular(); desenhar();
  }

  async function lerRepo() {
    if (REPO) return REPO; const out = []; let ult = 0;
    for (;;) { const { data, error } = await sb().from("repo360").select("id,ticket,id_any,pedido,data_solic,nf_ticket,status,fila,tipo,tipo_repo,transp_ticket,transp_envio,transp_repo,transp_redesp,nf_promob,cliente_nf,valor,chave_cte,valor_cte").gt("id", ult).order("id").limit(1000);
      if (error) throw error; out.push(...data); if (data.length < 1000) break; ult = data[data.length - 1].id; }
    return (REPO = out);
  }

  async function calcular() {
    let R = []; try { R = await lerRepo(); } catch (e) { toast("Não li a planilha de reposições: " + (e.message || e), true); }
    const porAny = new Map(); R.forEach((r) => { const k = String(r.id_any || "").trim(); if (!k) return; if (!porAny.has(k)) porAny.set(k, []); porAny.get(k).push(r); });
    const nfN = (n) => String(n || "").split(/[-\s/]/)[0].replace(/\D/g, "").replace(/^0+/, "");
    const fech = (s) => /conclu|resolvid|encerrad|cancelad|finaliz/i.test(s || "");
    LIN = (P.linhas || []).map((d) => {
      const x = { ...d, transpU: une(d.redesp && !/n[aã]o informado/i.test(d.redesp) ? d.redesp : d.transp || d.transp_tk) || "—", idade: dias(d.criado) };
      if (/cancel/i.test(d.tipo)) return { ...x, sit: "cancel" };
      let L = porAny.get(d.id_any) || []; const nf0 = nfN(d.nf || d.nf_num);
      const L2 = L.filter((r) => nfN(r.nf_ticket) === nf0); if (L2.length) L = L2;
      if (!L.length) return { ...x, sit: "semrep" };
      // ticket de reposição: o mais recente (aberto ganha de fechado)
      const tks = [...new Set(L.map((r) => r.ticket))].map((t) => L.filter((r) => r.ticket === t));
      tks.sort((a, b) => (fech(a[0].status) - fech(b[0].status)) || String(b[0].data_solic || "").localeCompare(String(a[0].data_solic || "")));
      const T = tks[0], t0 = T[0], nfs = [...new Set(T.map((r) => r.nf_promob).filter(Boolean))];
      const cli = (T.find((r) => r.cliente_nf) || {}).cliente_nf || "", en = cli && window.__r3emNome ? window.__r3emNome(cli, t0) : ["", ""];
      const cte = T.filter((r) => r.chave_cte).length > 0, vCte = [...new Map(T.filter((r) => r.chave_cte).map((r) => [r.chave_cte, num(r.valor_cte)])).values()].reduce((s, v) => s + v, 0);
      const vNf = [...new Map(T.filter((r) => r.nf_promob).map((r) => [r.nf_promob, num(r.valor)])).values()].reduce((s, v) => s + v, 0);
      const rep = { ticket: t0.ticket, status: t0.status, fila: t0.fila, tipo_repo: t0.tipo_repo, data: t0.data_solic, nfs, cli, quem: en[0], nomeTp: en[1], cte, vCte, vNf, outros: tks.length - 1 };
      const sit = nfs.length ? (en[0] === "transp" ? "transp" : en[0] === "cliente" ? "cliente" : "nfsem") : fech(t0.status) ? "concsem" : "andamento";
      return { ...x, rep, sit };
    });
    const tps = [...new Set(LIN.map((x) => x.transpU))].sort((a, b) => a.localeCompare(b));
    $("dp-transp").innerHTML = `<option value="">Todas</option>` + tps.map((t) => `<option${t === fTransp ? " selected" : ""}>${esc(t)}</option>`).join("");
    const quando = P.enviado_em ? new Date(P.enviado_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "";
    $("dp-info").textContent = `Planilha ${P.arquivo || ""} · ${fmt(LIN.length)} tickets · enviada ${quando}${P.enviado_por ? " por " + String(P.enviado_por).split("@")[0] : ""} · cruzada com ${fmt((REPO || []).length)} linhas de Reposições.`;
  }

  const FX = [["ate30", "até 30 dias", (d) => d != null && d <= 30], ["31a90", "31 a 90 dias", (d) => d > 30 && d <= 90], ["91a180", "91 a 180 dias", (d) => d > 90 && d <= 180], ["180", "mais de 180 dias", (d) => d > 180]];
  const filtroBase = () => LIN.filter((x) => (!fTransp || x.transpU === fTransp) && (!busca || [x.tk, x.nf, x.pedido, x.id_any, x.rep && x.rep.ticket, x.rep && x.rep.nfs.join(" ")].some((v) => String(v || "").toLowerCase().includes(busca))));
  function desenhar() {
    montar(); const B = filtroBase();
    const conta = (k) => B.filter((x) => x.sit === k).length, alerta = B.filter((x) => x.sit === "transp" && x.rep.cte);
    const kp = (k, rot, cor, sub, n) => `<button class="kpi ${cor}${card === k ? " ativa" : ""}" data-dp="${k}"><span class="kpi-rot">${rot}</span><b class="kpi-num">${fmt(n)}</b><small>${sub}</small></button>`;
    $("dp-cards").innerHTML = kp("todos", "Fila Análise de débitos", "", "tickets na planilha (= soma dos cards)", B.length)
      + SIT.filter(([k]) => k !== "nfsem" || conta(k)).map(([k, r, c, s]) => kp(k, r, c, s, conta(k))).join("")
      + kp("alerta", "⚠ NF da TP com CT-e emitido", "vermelho", "em nome da transportadora não pode ter CT-e: conferir", alerta.length);
    $("dp-regra").innerHTML = REGRA.map(([k, r, c, s, f]) => kp(k, r, c, s, B.filter(f).length)).join("");
    let F = card === "todos" ? B : card === "alerta" ? alerta : REGN[card] ? B.filter(REGN[card][4]) : B.filter((x) => x.sit === card);
    if (filaSel) F = F.filter((x) => (x.rep ? x.rep.fila || "—" : "—") === filaSel);
    if (idSel) { const f = FX.find((q) => q[0] === idSel); F = F.filter((x) => f[2](x.idade)); }
    // por transportadora
    const G = new Map(); B.forEach((x) => { const g = G.get(x.transpU) || { n: 0, s: {}, v: 0 }; g.n++; g.s[x.sit] = (g.s[x.sit] || 0) + 1; g.v += x.rep ? x.rep.vNf : 0; G.set(x.transpU, g); });
    const CURTO = { transp: "🚚 NF da TP", cliente: "👤 NF cliente", andamento: "⏳ Sem NF", concsem: "❔ Concluída s/ NF", semrep: "🔎 Não achada", cancel: "↩ Cancel." };
    const COLS = ["transp", "cliente", "andamento", "concsem", "semrep", "cancel"];
    $("dp-tp").innerHTML = `<thead><tr><th>Transportadora</th><th>Tickets</th>${COLS.map((k) => `<th title="${esc(SITN[k])}">${esc(CURTO[k])}</th>`).join("")}<th>Valor NFs de reposição</th></tr></thead><tbody>`
      + [...G].sort((a, b) => b[1].n - a[1].n).map(([t, g]) => `<tr${t === fTransp ? ' class="sel"' : ""}><td><a href="#" data-dp-tp="${esc(t)}" onclick="return false">${esc(t)}</a></td><td><b>${fmt(g.n)}</b></td>${COLS.map((k) => `<td>${g.s[k] ? fmt(g.s[k]) : ""}</td>`).join("")}<td>${g.v ? brl(g.v) : ""}</td></tr>`).join("") + "</tbody>";
    const FI = new Map(); B.forEach((x) => { const f = x.rep ? x.rep.fila || "—" : "—"; FI.set(f, (FI.get(f) || 0) + 1); });
    $("dp-fila").innerHTML = `<thead><tr><th>Fila do ticket de reposição</th><th>Débitos</th></tr></thead><tbody>` + [...FI].sort((a, b) => b[1] - a[1]).map(([f, n]) => `<tr${f === filaSel ? ' class="sel"' : ""}><td><a href="#" data-dp-fila="${esc(f)}" onclick="return false">${esc(f === "—" ? "— (sem reposição achada / cancelamento)" : f)}</a></td><td>${fmt(n)}</td></tr>`).join("") + "</tbody>";
    $("dp-idade").innerHTML = `<thead><tr><th>Desde a criação do débito</th><th>Tickets</th></tr></thead><tbody>` + FX.map(([k, r, f]) => `<tr${k === idSel ? ' class="sel"' : ""}><td><a href="#" data-dp-id="${k}" onclick="return false">${r}</a></td><td>${fmt(B.filter((x) => f(x.idade)).length)}</td></tr>`).join("") + "</tbody>";
    const tit = card === "todos" ? "Todos os tickets" : card === "alerta" ? "NF da TP com CT-e emitido" : REGN[card] ? REGN[card][1] : SITN[card];
    $("dp-titulo").textContent = `${tit}${filaSel ? " · fila " + filaSel : ""}${idSel ? " · " + FX.find((q) => q[0] === idSel)[1] : ""} (${fmt(F.length)})`;
    F = [...F].sort((a, b) => (b.idade ?? 0) - (a.idade ?? 0));
    $("dp-lista").innerHTML = `<thead><tr><th>Débito</th><th>Tipo</th><th>O que está acontecendo</th><th>Transportadora</th><th>NF original</th><th>Pedido</th><th>Status Intelipost</th><th>Ticket de reposição</th><th>Fila da reposição</th><th>NF de reposição</th><th>Em nome de</th><th>CT-e</th><th>Na fila há</th></tr></thead><tbody>`
      + F.slice(0, 1500).map((x) => { const r = x.rep;
        return `<tr><td>${TK(x.tk)}</td><td>${esc(/cancel/i.test(x.tipo) ? "Cancelamento" : "Reposição" + (x.tipo_rep ? " · " + x.tipo_rep : ""))}${x.motivo ? `<br><small>${esc(x.motivo)}</small>` : ""}</td>
          <td><b>${esc(SITN[x.sit])}</b>${x.sit === "transp" && r.cte ? `<br><small style="color:#c0392b">⚠ CT-e emitido ${brl(r.vCte)}</small>` : ""}${r && r.outros ? `<br><small>+${r.outros} outro(s) ticket(s) de reposição</small>` : ""}</td>
          <td>${esc(x.transpU)}</td><td>${esc(x.nf)}</td><td>${esc(x.pedido)}<br><small>${esc(x.canal)}</small></td><td>${esc(x.st_ip)}${x.entrega ? `<br><small>entregue ${br(x.entrega)}</small>` : ""}</td>
          <td>${r ? TK(r.ticket) + `<br><small>${esc(r.status || "")}${r.tipo_repo ? " · " + esc(r.tipo_repo) : ""}</small>` : "—"}</td><td>${esc(r ? r.fila || "" : "")}</td>
          <td>${r && r.nfs.length ? esc(r.nfs.join(", ")) + (r.vNf ? `<br><small>${brl(r.vNf)}</small>` : "") : ""}</td><td>${esc(r ? (r.quem === "transp" ? "🚚 " + r.nomeTp : r.quem === "cliente" ? "👤 cliente" : "") : "")}</td>
          <td>${r && r.cte ? brl(r.vCte) : ""}</td><td>${x.idade != null ? fmt(x.idade) + " d" : ""}</td></tr>`; }).join("") + "</tbody>";
    $("dp-vazio").hidden = F.length > 0; listaAtual = F;
  }
  let listaAtual = [];
  function excel() {
    if (!listaAtual.length) return toast("Nada para exportar.", true);
    const L = listaAtual.map((x) => { const r = x.rep || {}; return { "Ticket débito": x.tk, Tipo: x.tipo, "Tipo de reposição": x.tipo_rep, Motivo: x.motivo, "O que está acontecendo": SITN[x.sit].replace(/^\S+\s/, ""),
      "Alerta CT-e": x.sit === "transp" && r.cte ? "CT-e emitido" : "", Transportadora: x.transpU, "NF original": x.nf, "ID Anymarket": x.id_any, Pedido: x.pedido, Canal: x.canal, "Status Intelipost": x.st_ip,
      "Data de entrega": br(x.entrega), "Criação do débito": br(x.criado), "Dias na fila": x.idade, "Ticket de reposição": r.ticket || "", "Status reposição": r.status || "", "Fila reposição": r.fila || "",
      "NF de reposição": (r.nfs || []).join(", "), "Valor NF reposição": r.vNf || "", "Em nome de": r.quem === "transp" ? r.nomeTp : r.quem === "cliente" ? "Cliente" : "", "Razão social NF": r.cli || "",
      "Valor CT-e": r.cte ? r.vCte : "", "Valor pedido": x.valor_ped, Frete: x.frete }; });
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(L), "Débitos"); XLSX.writeFile(wb, `debitos_${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  const pag = $("pagina-debitos");
  new MutationObserver(() => { if (!pag.hidden && window.__sb) carregar(); }).observe(pag, { attributes: true, attributeFilter: ["hidden"] });
  if (!pag.hidden) setTimeout(carregar, 1500);
})();
