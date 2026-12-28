// Reclame Aqui (Brenda 01/12): casos da planilha do Google, sem dados pessoais do cliente.
// O painel acha sozinho a nova NF (troca de notas, saída da expedição, ticket do 360, detalhamento), a última previsão e a situação da entrega.
(function () {
  const $ = (id) => document.getElementById(id);
  if (!$("pagina-reclame")) return;
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
  const nfK = (v) => String(v ?? "").trim().replace(/\s+/g, "").split("-").map((t) => t.replace(/\.0+$/, "").replace(/^0+(?=\d)/, "")).join("-");
  const fmt = (n) => Number(n || 0).toLocaleString("pt-BR");
  const br = (d) => { const m = String(d || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ""; };
  const hojeISO = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
  const toast = (msg, erro) => { const t = $("toast"); if (!t) return alert(msg); t.textContent = msg; t.classList.toggle("erro", !!erro); t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), erro ? 7000 : 3500); };
  const sb = () => { const c = window.__sb; if (!c) throw new Error("Entre no painel de novo (sessão expirada)."); return c; };
  const tudo = async (tab, cols, ordem) => { const out = []; for (let de = 0; ; de += 1000) { const { data, error } = await sb().from(tab).select(cols).order(ordem).range(de, de + 999); if (error) throw error; out.push(...data); if (data.length < 1000) break; } return out; };
  const emPartes = async (tab, cols, campo, vals) => { const out = [], L = [...new Set(vals.filter(Boolean))]; for (let i = 0; i < L.length; i += 150) { const { data, error } = await sb().from(tab).select(cols).in(campo, L.slice(i, i + 150)); if (error) throw error; out.push(...(data || [])); } return out; };
  const talvez = (p) => p.catch(() => []);   // tabela que o perfil não lê (ex.: SAC) não derruba a página

  let R = [], X = new Map(), carregado = false, carregando = false, card = "abertos", ordem = { k: "data", dir: -1 };
  try { const o = JSON.parse(localStorage.getItem("painel.ra.ordem") || "null"); if (o && o.k) ordem = o; } catch (_) {}

  // ---------- leitura da planilha (xlsx ou colado) ----------
  const tkDe = (v) => { const s = String(v ?? ""); const m = s.match(/tickets?\/(\d+)/i) || s.match(/^\s*#?(\d{3,})\s*$/); return m ? m[1] : null; };
  const dataDe = (v) => {
    if (v == null || v === "") return null;
    if (typeof v === "number" && v > 20000 && v < 80000) { const d = new Date(Math.round((v - 25569) * 864e5)); return d.toISOString().slice(0, 10); }
    const s = String(v).trim(); let m = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
    if (m) { const a = m[3] ? (m[3].length === 2 ? "20" + m[3] : m[3]) : String(new Date().getFullYear()); return `${a}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`; }
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[0] : null;
  };
  const COLS = [["data_start", /^DATA START|^DATA$/], ["ticket", /^TICKET/], ["nfo", /^NFO|^NF ORIGINAL|^NOTA ORIGINAL/], ["id_ra", /^ID RA|^ID$/], ["motivo", /^MOTIVO/], ["pedido", /^PEDIDO/],
    ["verificar", /^VERIFICAR|^RESPONSAVEL/], ["nova_nf", /^NOVA NF|^NF NOVA/], ["prev_entrega", /^PREV/], ["observacao", /^OBSERVA/], ["transportadora", /^TRANSPORTADORA/], ["canal", /^CANAL/], ["nota", /^NOTA$/], ["voltaria", /^VOLTARIA/]];
  function lerLinhas(rows, links) {
    const out = new Map(); let cab = null;
    rows.forEach((r, i) => {
      if (!r || !r.some((c) => c != null && String(c).trim() !== "")) return;
      const n = r.map(norm);
      if (n.some((c) => /^ID RA$/.test(c))) { cab = {}; COLS.forEach(([k, re]) => { const j = n.findIndex((c) => re.test(c)); if (j >= 0) cab[k] = j; }); return; }
      if (!cab || cab.id_ra == null) return;
      const v = (k) => (cab[k] == null ? null : r[cab[k]]), t = (k) => { const x = v(k); return x == null || String(x).trim() === "" ? null : String(x).trim().replace(/\.0+$/, ""); };
      const id = t("id_ra"); if (!id) return;
      const o = { id_ra: id, data_start: dataDe(v("data_start")), ticket: tkDe((links && cab.ticket != null && links[i] && links[i][cab.ticket]) || v("ticket")), nfo: t("nfo") ? nfK(t("nfo")) : null,
        motivo: t("motivo"), pedido: t("pedido"), verificar: t("verificar"), nova_nf: t("nova_nf") && /\d/.test(t("nova_nf")) ? nfK(t("nova_nf")) : null,
        prev_entrega: dataDe(v("prev_entrega")), observacao: t("observacao"), transportadora: t("transportadora"), canal: t("canal"), nota: t("nota"), voltaria: t("voltaria") };
      Object.keys(o).forEach((k) => { if (o[k] == null || o[k] === "") delete o[k]; });
      out.set(id, { ...(out.get(id) || {}), ...o });
    });
    return [...out.values()];
  }
  async function importar(linhas, origem, sincroniza) {
    if (!linhas.length) return toast('Não achei nenhum caso. A planilha precisa do cabeçalho com "ID RA".', true);
    if (!confirm(`${origem}\n\n${fmt(linhas.length)} casos do Reclame Aqui.\nCasos que já existem são atualizados (campos vazios não apagam o que já está no painel).\nNome, CPF, telefone e e-mail não são enviados.\n\nImportar?`)) return;
    // agrupa pelas colunas preenchidas: assim o que veio vazio na planilha não apaga o que já está no painel
    const grupos = new Map(); linhas.forEach((l) => { const k = Object.keys(l).sort().join(","); grupos.set(k, (grupos.get(k) || []).concat(l)); });
    for (const G of grupos.values()) for (let i = 0; i < G.length; i += 500) {
      const { error } = await sb().from("reclame_aqui").upsert(G.slice(i, i + 500), { onConflict: "id_ra" });
      if (error) return toast(/reclame_aqui|relation|schema cache/i.test(error.message || "") ? "Rode a parte 117 no Supabase antes (SQL Editor)." : "Erro ao importar: " + error.message, true);
    }
    // Brenda 01/12: a aba ATUAR é a lista viva: caso que saiu dela vai para Finalizados (não apaga, fica o histórico)
    let saiu = 0;
    if (sincroniza) {
      const ids = new Set(linhas.map((l) => l.id_ra)), atuais = await tudo("reclame_aqui", "id_ra,finalizado", "id_ra").catch(() => []);
      const fora = atuais.filter((r) => !ids.has(r.id_ra) && !r.finalizado).map((r) => r.id_ra);
      for (let i = 0; i < fora.length; i += 200) { const { error } = await sb().from("reclame_aqui").update({ finalizado: true }).in("id_ra", fora.slice(i, i + 200)); if (error) { toast("Erro ao finalizar os que saíram da aba ATUAR: " + error.message, true); break; } saiu += Math.min(200, fora.length - i); }
    }
    window.dispatchEvent(new Event("ra-importado"));
    toast(`${fmt(linhas.length)} casos importados${saiu ? ` · ${fmt(saiu)} que não estão mais na aba ATUAR foram para Finalizados` : ""}.`); carregado = false; carregar();
  }
  $("ra-arq").addEventListener("change", async (e) => {
    const arq = e.target.files[0]; e.target.value = ""; if (!arq) return;
    try {
      const wb = XLSX.read(await arq.arrayBuffer(), { type: "array" }); let L = [];
      // Brenda 01/12: só a aba ATUAR (se o arquivo tiver essa aba)
      const atuar = wb.SheetNames.filter((n) => norm(n) === "ATUAR");
      for (const n of atuar.length ? atuar : wb.SheetNames) {
        const ws = wb.Sheets[n], rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null }), rg = ws["!ref"] ? XLSX.utils.decode_range(ws["!ref"]) : null;
        const links = rows.map((r, i) => r.map((_, j) => { const c = rg && ws[XLSX.utils.encode_cell({ r: rg.s.r + i, c: rg.s.c + j })]; return c && c.l ? c.l.Target : null; }));
        L = L.concat(lerLinhas(rows, links));
      }
      importar(L, arq.name, atuar.length > 0);
    } catch (err) { toast("Não consegui ler a planilha: " + (err.message || err), true); }
  });
  // Brenda 28/12: a aba Reclame Aqui está oculta; a importação fica na aba Links das transportadoras
  window.__raArquivo = () => $("ra-arq").click();
  window.__raColar = (txt) => importar(lerLinhas(txt.replace(/\r/g, "").split("\n").map((l) => l.split("\t"))), "Linhas coladas");
  $("ra-colar-btn").addEventListener("click", () => { $("ra-colar").hidden = !$("ra-colar").hidden; if (!$("ra-colar").hidden) $("ra-colar-txt").focus(); });
  $("ra-colar-fechar").addEventListener("click", () => { $("ra-colar").hidden = true; });
  $("ra-colar-ok").addEventListener("click", () => {
    const txt = $("ra-colar-txt").value; if (!txt.trim()) return;
    const rows = txt.replace(/\r/g, "").split("\n").map((l) => l.split("\t"));
    importar(lerLinhas(rows), "Linhas coladas").then(() => { $("ra-colar-txt").value = ""; $("ra-colar").hidden = true; });
  });
  $("ra-novo-btn").addEventListener("click", () => { $("ra-novo").hidden = !$("ra-novo").hidden; if (!$("ra-n-data").value) $("ra-n-data").value = hojeISO(); });
  $("ra-n-fechar").addEventListener("click", () => { $("ra-novo").hidden = true; });
  $("ra-n-ok").addEventListener("click", async () => {
    const id = $("ra-n-id").value.trim(); if (!id) return toast("Informe o ID RA.", true);
    const o = { id_ra: id, nfo: $("ra-n-nf").value.trim() ? nfK($("ra-n-nf").value) : null, ticket: tkDe($("ra-n-tk").value), motivo: $("ra-n-mot").value.trim() || null, verificar: $("ra-n-resp").value.trim() || null, data_start: $("ra-n-data").value || null };
    const { error } = await sb().from("reclame_aqui").upsert(o, { onConflict: "id_ra" });
    if (error) return toast(/reclame_aqui|relation|schema cache/i.test(error.message || "") ? "Rode a parte 117 no Supabase antes (SQL Editor)." : "Erro: " + error.message, true);
    ["ra-n-id", "ra-n-nf", "ra-n-tk", "ra-n-mot"].forEach((k) => ($(k).value = "")); $("ra-novo").hidden = true; toast("Caso salvo."); carregado = false; carregar();
  });

  // ---------- cruzamento com base, tickets, trocas e rastreio ----------
  async function carregar() {
    if (carregando) return; carregando = true; $("ra-info").textContent = "Carregando os casos…";
    try {
      R = await tudo("reclame_aqui", "*", "id_ra");
      const tks = R.map((r) => r.ticket).filter(Boolean), tkN = tks.map(Number).filter(Number.isFinite);
      const nfs = R.flatMap((r) => [r.nfo, r.nova_nf]).filter(Boolean);
      const [t360, troca, saida, det] = await Promise.all([
        talvez(emPartes("tk360", "ticket_id,tipo,fila,status,nf,at,reposicao", "ticket_id", tkN)),
        talvez(emPartes("troca_notas", "ticket,nf_nova,serie,nova_data,concluido_em", "ticket", tks)),
        talvez(emPartes("tk_saida", "ticket,nf_nova,data_saida", "ticket", tks)),
        talvez(emPartes("detalhe_nf", "nf,repo_nf,repo_ticket,repo_fila,ocorr_status", "nf", nfs.map(nfK)))]);
      const mT = new Map(t360.map((x) => [String(x.ticket_id), x])), mTr = new Map(troca.map((x) => [String(x.ticket), x])), mS = new Map(saida.map((x) => [String(x.ticket), x])), mD = new Map(det.map((x) => [nfK(x.nf), x]));
      // nova NF de cada caso
      const nova = new Map();
      R.forEach((r) => {
        const tk = r.ticket ? String(r.ticket) : "", tr = mTr.get(tk), s = mS.get(tk), t = mT.get(tk), d = r.nfo ? mD.get(r.nfo) : null;
        const cands = [[r.nova_nf, "digitada"], [tr && tr.nf_nova ? (String(tr.nf_nova).includes("-") || !tr.serie ? tr.nf_nova : `${tr.nf_nova}-${tr.serie}`) : null, "troca de notas"],
          [s && s.nf_nova, "saída da expedição"], [t && t.at && t.at.nota_at, "ticket AT"], [d && d.repo_nf, "detalhamento"]];
        const c = cands.find(([v]) => v && /\d/.test(v)); nova.set(r.id_ra, c ? { nf: nfK(c[0]), fonte: c[1] } : null);
      });
      const todasNF = [...new Set([...nfs, ...[...nova.values()].filter(Boolean).map((x) => x.nf)].map(nfK))];
      const variantes = todasNF.flatMap((n) => { const [a, b] = n.split("-"); return b ? [n, `${a}-0${b}`, `${a}-00${b}`] : [n]; });
      const B = await talvez(emPartes("base_pedidos", "pedido,nf,status_intelipost,micro_status,transportadora,canal,prev_original,prev_atual,data_entrega,data_expedicao,link_rastreio,ultima_atualizacao", "nf", variantes));
      const mB = new Map(B.map((b) => [nfK(b.nf), b])), peds = B.map((b) => b.pedido);
      const [trat, ssw, conf] = await Promise.all([talvez(emPartes("tratativas", "pedido,nova_data,observacao", "pedido", peds)), talvez(emPartes("previsao_ssw", "pedido,previsao,situacao", "pedido", peds)),
        talvez(emPartes("conferencia_ssw", "pedido,nf,situacao,data_entrega,data_evento,ultimo_evento,consultado_em", "nf", variantes))]);
      const mTt = new Map(trat.map((x) => [x.pedido, x])), mSw = new Map(ssw.map((x) => [x.pedido, x]));
      // Brenda 28/12: conferência SSW (rastreio da transportadora) da NF original e da nova NF
      const mC = new Map(); conf.forEach((c) => { const k = nfK(c.nf); if (!mC.has(k) || c.situacao === "entregue") mC.set(k, c); });
      X = new Map();
      const hj = hojeISO();
      R.forEach((r) => {
        const tk = r.ticket ? String(r.ticket) : "", t = mT.get(tk), tr = mTr.get(tk), s = mS.get(tk), d = r.nfo ? mD.get(r.nfo) : null, nv = nova.get(r.id_ra);
        const bO = r.nfo ? mB.get(r.nfo) : null, bN = nv ? mB.get(nv.nf) : null, b = bN || bO;
        const precisaNF = /\bAT\b|VOLUME|REPOSI|AVARIA|ASSIST|TROCA/.test(norm(r.motivo)) || /REPOSI|ASSIST/.test(norm(t && t.tipo)) || !!(d && d.repo_ticket);
        const st = norm(b && b.status_intelipost), ms = norm(b && b.micro_status);
        const pedB = b && b.pedido, tt = pedB ? mTt.get(pedB) : null, sw = pedB ? mSw.get(pedB) : null;
        // previsão: digitada > nova data do E-loggia > nova data da troca > a maior entre SSW e Intelipost atual > prometida
        const cand = [[r.prev_entrega, "digitada"], [tt && tt.nova_data, "E-loggia"], [tr && tr.nova_data, "troca de notas"]].find(([v]) => v);
        let prev = cand ? { d: String(cand[0]).slice(0, 10), f: cand[1] } : null;
        if (!prev) { const o = [[sw && sw.previsao, "SSW"], [b && b.prev_atual, "Intelipost"]].filter(([v]) => v).sort((a, z) => String(z[0]).localeCompare(String(a[0]))); prev = o[0] ? { d: String(o[0][0]).slice(0, 10), f: o[0][1] } : b && b.prev_original ? { d: b.prev_original, f: "prometido" } : null; }
        let sit, det = "";
        const cN = nv ? mC.get(nv.nf) : null, cO = r.nfo ? mC.get(r.nfo) : null;
        const rast = cN && cN.situacao === "entregue" ? { c: cN, qual: "nova NF " + nv.nf } : cO && cO.situacao === "entregue" && !precisaNF ? { c: cO, qual: "NF original " + r.nfo } : null;
        if (r.finalizado) sit = "finalizado";
        else if (rast) { sit = "entregue"; det = `Entregue no rastreio (SSW) · ${rast.qual}${rast.c.data_entrega || rast.c.data_evento ? " em " + br(rast.c.data_entrega || rast.c.data_evento) : ""}`; }
        else if (/^ENTREGUE/.test(st) && (!precisaNF || bN)) { sit = "entregue"; det = b.data_entrega ? "em " + br(b.data_entrega) : ""; }
        else if (/^CANCELAD/.test(st) && !nv) { sit = "cancelado"; }
        else if (precisaNF && !nv) { sit = "semnf"; det = t && t.fila ? "fila " + t.fila : d && d.repo_fila ? "fila " + d.repo_fila : ""; }
        else if (nv && !bN && !(s && s.data_saida)) { sit = "expedicao"; det = "NF " + nv.nf + " ainda sem saída"; }
        else if (!b) { sit = "naobase"; }
        else if (/AGUARDANDO COLETA|COLETA|PRE.?LISTA|CRIADO|FALHA AO CRIAR/.test(ms) || /DESPACHADO|PRE.?LISTA|FALHA AO CRIAR/.test(st)) { sit = "coleta"; det = b.micro_status || b.status_intelipost || ""; }
        else if (prev && prev.d < hj) { sit = "atrasado"; det = b.micro_status || ""; }
        else { sit = "transito"; det = b.micro_status || ""; }
        X.set(r.id_ra, { b, nv, prev, sit, det, fila: t && t.fila, tkStatus: t && t.status, transp: (b && b.transportadora) || r.transportadora || "", canal: (b && b.canal) || r.canal || "", ped: pedB || r.pedido || "" });
      });
      carregado = true;
      $("ra-info").textContent = R.length ? `${fmt(R.length)} casos · atualizado agora (${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })})` : "Nenhum caso ainda. Suba a planilha do Google em Excel ou cole as linhas.";
      montarFiltros(); desenhar();
    } catch (err) {
      $("ra-info").textContent = /reclame_aqui|relation|schema cache/i.test(err.message || "") ? "Falta rodar a parte 117 no Supabase (SQL Editor)." : "Não consegui carregar: " + (err.message || err);
    } finally { carregando = false; }
  }

  // ---------- tela ----------
  const SIT = { semnf: ["Aguardando nova NF", "roxo"], expedicao: ["Aguardando expedição", "ambar"], coleta: ["Aguardando coleta", "ambar"], transito: ["Em trânsito", "azul"], atrasado: ["Atrasado", "vermelho"],
    entregue: ["Entregue", "verde"], cancelado: ["Cancelado", "cinza"], naobase: ["NF não está na base", "cinza"], finalizado: ["Finalizado", "cinza"] };
  const ORD_SIT = { atrasado: 1, semnf: 2, expedicao: 3, coleta: 4, naobase: 5, transito: 6, entregue: 7, cancelado: 8, finalizado: 9 };
  function montarFiltros() {
    const opts = (id, vals, todos) => { const v = $(id).value; $(id).innerHTML = `<option value="">${todos}</option>` + [...new Set(vals.filter(Boolean))].sort().map((x) => `<option${x === v ? " selected" : ""}>${esc(x)}</option>`).join(""); };
    opts("ra-resp", R.map((r) => r.verificar), "Todos"); opts("ra-mot", R.map((r) => r.motivo), "Todos"); opts("ra-transp", R.map((r) => X.get(r.id_ra).transp), "Todas");
    $("ra-mot-lista").innerHTML = [...new Set(R.map((r) => r.motivo).filter(Boolean))].map((x) => `<option value="${esc(x)}">`).join("");
    $("ra-resp-lista").innerHTML = [...new Set(R.map((r) => r.verificar).filter(Boolean))].map((x) => `<option value="${esc(x)}">`).join("");
  }
  const passa = (r, semMot) => {
    const x = X.get(r.id_ra), q = norm($("ra-busca").value);
    if ($("ra-resp").value && r.verificar !== $("ra-resp").value) return false;
    if (!semMot && $("ra-mot").value && r.motivo !== $("ra-mot").value) return false;
    if ($("ra-transp").value && x.transp !== $("ra-transp").value) return false;
    if (q && ![r.id_ra, r.nfo, r.ticket, r.pedido, x.ped, x.nv && x.nv.nf].some((v) => norm(v).includes(q))) return false;
    return true;
  };
  // Brenda 28/12 ("muito confusa"): 5 grupos em vez de 8 cards
  const GRUPO = { multi: ["semnf", "expedicao", "naobase", "cancelado"], tp: ["coleta", "transito"] };
  const noCard = (r, k) => { const s = X.get(r.id_ra).sit; return k === "abertos" ? s !== "finalizado" : k === "finalizado" ? s === "finalizado" : GRUPO[k] ? GRUPO[k].includes(s) : s === k; };
  const chaveOrd = { tk: (r) => r.ticket || "", ped: (r) => X.get(r.id_ra).ped || "", data: (r) => r.data_start || "", id: (r) => r.id_ra, nf: (r) => r.nfo || "", mot: (r) => norm(r.motivo), resp: (r) => norm(r.verificar), transp: (r) => norm(X.get(r.id_ra).transp),
    nova: (r) => (X.get(r.id_ra).nv || {}).nf || "", prev: (r) => (X.get(r.id_ra).prev || {}).d || "9", sit: (r) => ORD_SIT[X.get(r.id_ra).sit] || 9 };
  function desenhar() {
    const F = R.filter((r) => passa(r));
    document.querySelectorAll("#ra-cards [data-ra]").forEach((b) => { b.querySelector(".kpi-num").textContent = fmt(F.filter((r) => noCard(r, b.dataset.ra)).length); b.classList.toggle("ativo", b.dataset.ra === card); });
    const ab = R.filter((r) => X.get(r.id_ra).sit === "atrasado").length; $("menu-ra").hidden = !ab; $("menu-ra").textContent = ab;
    const L = F.filter((r) => noCard(r, card)).sort((a, z) => { const f = chaveOrd[ordem.k] || chaveOrd.data, va = f(a), vz = f(z); return (va < vz ? -1 : va > vz ? 1 : 0) * ordem.dir; });
    document.querySelectorAll(".ra-tabela th[data-o]").forEach((th) => { th.classList.toggle("ord", th.dataset.o === ordem.k); th.dataset.dir = th.dataset.o === ordem.k ? (ordem.dir > 0 ? "▲" : "▼") : ""; });
    // Brenda 28/12: resumo por motivo (atraso, cancelamento, coleta…) do card atual; clicar filtra
    { const semMot = R.filter((r) => passa(r, true)).filter((r) => noCard(r, card)), C = new Map(); semMot.forEach((r) => { const m = r.motivo || "(sem motivo)"; C.set(m, (C.get(m) || 0) + 1); });
      const sel = $("ra-mot").value;
      $("ra-motivos").innerHTML = C.size ? `<span class="sub">Por motivo:</span> ` + [...C].sort((a, b) => b[1] - a[1]).map(([m, n]) => `<button type="button" class="chip-mot${sel === m ? " ativo" : ""}" data-mot="${esc(m === "(sem motivo)" ? "" : m)}">${esc(m)} <b>${fmt(n)}</b></button>`).join("")
        + (sel ? ` <button type="button" class="chip-mot limpar" data-mot="">✕ todos os motivos</button>` : "") : ""; }
    { const nf = fmt(F.filter((r) => noCard(r, "finalizado")).length);   // Brenda 28/12: igual à planilha, sem cards; só alterna abertos × finalizados
      document.querySelector(".ra-fins").innerHTML = card === "finalizado" ? `<a href="#" data-ra="abertos">← Voltar aos casos em aberto</a>` : `<a href="#" data-ra="finalizado">Ver casos finalizados (<span id="ra-nfin">${nf}</span>)</a>`; }
    $("ra-tit").textContent = `${card === "finalizado" ? "Finalizados" : document.querySelector(`#ra-cards [data-ra="${card}"] .kpi-rot`).textContent} (${fmt(L.length)})`;
    $("ra-vazio").hidden = L.length > 0;
    $("ra-linhas").innerHTML = L.map((r) => {
      const x = X.get(r.id_ra), [nome, cor] = SIT[x.sit] || ["—", "cinza"], b = x.b;
      const nfRast = (x.nv && x.nv.nf) || r.nfo || "";
      return `<tr data-id="${esc(r.id_ra)}">
        <td>${br(r.data_start)}</td>
        <td>${r.ticket ? `<a href="https://appv2.360multi.com/tickets/${encodeURIComponent(r.ticket)}" target="_blank" rel="noopener noreferrer">${esc(r.ticket)}</a>` : ""}</td>
        <td>${esc(r.nfo || "")}</td>
        <td><b>${esc(r.id_ra)}</b></td>
        <td>${esc(r.motivo || "")}</td>
        <td>${esc(x.ped || "")}</td>
        <td><input class="ra-in" data-campo="verificar" value="${esc(r.verificar || "")}" list="ra-resp-lista" placeholder="quem cuida"></td>
        <td>${x.nv ? esc(x.nv.nf) : ""}</td>
        <td>${x.prev ? br(x.prev.d) : ""}</td>
        <td class="col-obs"><input class="ra-in" data-campo="observacao" value="${esc(r.observacao || "")}" placeholder="O que foi feito…" maxlength="1000"><div class="s ra-quem">${r.atualizado_por ? esc(r.atualizado_por.split("@")[0]) + " · " + new Date(r.atualizado_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : ""}</div></td>
        <td>${esc(x.transp)}</td>
        <td class="ra-rast">${x.sit === "entregue" ? `<span class="chip verde">✅ Entregue</span><div class="s">${esc(x.det || "")}</div>` : x.sit === "finalizado" ? '<span class="chip">Finalizado</span>' : `<span class="chip ${cor}">${nome}</span>${x.det ? `<div class="s">${esc(x.det)}</div>` : ""}`}</td>
        <td class="col-rast">${nfRast ? `<button class="btn mini contorno" data-rast="${esc(nfRast)}" data-transp="${esc(x.transp)}" data-pedido="${esc(x.ped)}">Rastreio</button>` : ""}${b && /^https?:\/\//i.test(b.link_rastreio || "") ? `<a class="btn mini contorno" href="${esc(b.link_rastreio)}" target="_blank" rel="noopener noreferrer">Intelipost</a>` : ""}
          <button class="btn mini ${r.finalizado ? "contorno" : "verde"}" data-fim="${r.finalizado ? "0" : "1"}" title="${r.finalizado ? "Reabrir o caso" : "Marcar o caso como finalizado"}">${r.finalizado ? "↺ Reabrir" : "✓ Finalizar"}</button></td>
      </tr>`;
    }).join("");
  }
  async function salvar(id, campo, valor) {
    const r = R.find((x) => x.id_ra === id); if (!r) return;
    const { data, error } = await sb().from("reclame_aqui").update({ [campo]: valor }).eq("id_ra", id).select().single();
    if (error) return toast("Não salvou: " + error.message, true);
    Object.assign(r, data); return data;
  }
  $("ra-linhas").addEventListener("change", async (e) => {
    const inp = e.target.closest(".ra-in"); if (!inp) return;
    const tr = inp.closest("tr"), d = await salvar(tr.dataset.id, inp.dataset.campo, inp.value.trim() || null);
    if (d && tr.querySelector(".ra-quem")) tr.querySelector(".ra-quem").innerHTML = `<span class="salvo">✓ salvo</span> ${esc((d.atualizado_por || "").split("@")[0])}`;
  });
  $("ra-linhas").addEventListener("click", async (e) => {
    const rb = e.target.closest("[data-rast]"); if (rb) { if (window.__abrirSSW) window.__abrirSSW(rb.dataset.rast, rb.dataset.transp, rb.dataset.pedido); return; }
    const fb = e.target.closest("[data-fim]"); if (!fb) return;
    const id = fb.closest("tr").dataset.id; if (await salvar(id, "finalizado", fb.dataset.fim === "1")) { carregado = false; carregar(); }
  });
  $("ra-cards").addEventListener("click", (e) => { const b = e.target.closest("[data-ra]"); if (!b) return; card = b.dataset.ra; desenhar(); });
  $("ra-motivos").addEventListener("click", (e) => { const b = e.target.closest("[data-mot]"); if (!b) return; const m = b.dataset.mot;
    $("ra-mot").value = b.classList.contains("ativo") ? "" : m; desenhar(); });
  document.querySelector(".ra-fins").addEventListener("click", (e) => { const b = e.target.closest("[data-ra]"); if (!b) return; e.preventDefault(); card = b.dataset.ra; desenhar(); });
  document.querySelector(".ra-tabela thead").addEventListener("click", (e) => {
    const th = e.target.closest("th[data-o]"); if (!th || e.target.closest(".col-alca")) return;
    ordem = ordem.k === th.dataset.o ? { k: ordem.k, dir: -ordem.dir } : { k: th.dataset.o, dir: 1 };
    try { localStorage.setItem("painel.ra.ordem", JSON.stringify(ordem)); } catch (_) {}
    desenhar();
  });
  let espera; $("ra-busca").addEventListener("input", () => { clearTimeout(espera); espera = setTimeout(desenhar, 200); });
  ["ra-resp", "ra-mot", "ra-transp"].forEach((id) => $(id).addEventListener("change", desenhar));
  $("ra-xl").addEventListener("click", () => {
    const L = R.filter((r) => passa(r)).filter((r) => noCard(r, card));
    const linhas = [["Data", "ID RA", "Ticket", "Fila do ticket", "NF original", "Pedido", "Motivo", "Responsável", "Transportadora", "Canal", "Nova NF", "Fonte da nova NF", "Previsão", "Fonte da previsão", "Situação", "Detalhe", "Observação", "Nota", "Voltaria"]]
      .concat(L.map((r) => { const x = X.get(r.id_ra); return [br(r.data_start), r.id_ra, r.ticket || "", x.fila || "", r.nfo || "", x.ped, r.motivo || "", r.verificar || "", x.transp, x.canal, x.nv ? x.nv.nf : "", x.nv ? x.nv.fonte : "", x.prev ? br(x.prev.d) : "", x.prev ? x.prev.f : "", (SIT[x.sit] || ["—"])[0], x.det, r.observacao || "", r.nota || "", r.voltaria || ""]; }));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(linhas), "Reclame Aqui");
    XLSX.writeFile(wb, `Reclame Aqui ${hojeISO().split("-").reverse().join("-")}.xlsx`);
  });
  document.querySelector(".menu-lateral").addEventListener("click", (e) => { const b = e.target.closest(".menu-item"); if (b && b.dataset.pagina === "reclame") carregar(); });
  // reabrir o painel já nesta página
  new MutationObserver(() => { if (!$("pagina-reclame").hidden && !carregado && window.__sb) carregar(); }).observe($("pagina-reclame"), { attributes: true, attributeFilter: ["hidden"] });
})();
