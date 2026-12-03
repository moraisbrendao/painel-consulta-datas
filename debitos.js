// Débitos (Brenda 02/12): reposições do 360 e o ticket de débito vinculado.
// Regra da ação automática: reposição criada pelo Portal do Transportador (via "ccp"), PARCIAL, solicitante fora da equipe
// (Leonardo Casagrande, Eduardo Paulino, Gleciane, Brenda de Morais) → no débito: "Será debitado da transportadora?" = SIM + PDF da NF (em nome da transportadora, qualquer série); depois, em Dados de cobrança: valor total + transportadora.
// A lista vem do robô "debitos-lista" (API do 360, só leitura) na tabela debitos (parte 120).
(function () {
  const $ = (id) => document.getElementById(id);
  if (!$("pagina-debitos")) return;
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => Number(n || 0).toLocaleString("pt-BR");
  const dh = (v) => (v ? new Date(v).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "");
  const toast = (msg, erro) => { const t = $("toast"); if (!t) return alert(msg); t.textContent = msg; t.classList.toggle("erro", !!erro); t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 5000); };
  const sb = () => { const c = window.__sb; if (!c) throw new Error("Entre no painel de novo (sessão expirada)."); return c; };
  const EQUIPE = /leonardo[\s._-]+casagrande|eduardo[\s._-]+paulino|gleciane|brenda[\s._-]+(de[\s._-]+)?morais/i;
  const TK = (id) => id < 0 ? "não achada" : id ? `<a href="https://appv2.360multi.com/tickets/${encodeURIComponent(id)}" target="_blank" rel="noopener noreferrer">#${esc(id)} ↗</a>` : "—";
  let L = [], carregado = false, card = "elegivel";
  // 1ª ação (SIM + PDF) feita; "feito" = as duas (SIM e depois Valor + Transportadora)
  const sim1 = (d) => d.acao_status === "sim_feito" || (d.acao_status === "feito" && /^SIM com/.test(d.acao_msg || ""));
  const fim = (d) => d.acao_status === "feito" && !sim1(d);
  // Brenda 02/12: só entra no "A fazer" quem já tem a NF de cobrança anexada (em nome da TP) ou a reposição está em Aguardando entrega / Ajuste Intelipost
  // reposição já fechada no 360 (achada pelo débito aberto em Análise de débitos / Dados de cobrança)
  const repFechada = (d) => /^(solved|closed|resolv|encerr|finaliz|cancel)/i.test(d.status_rep || "");
  const temNF = (d) => !!d.nf_cob || sim1(d) || /aguardando\s+entrega|ajuste\s+intelipost/i.test(d.fila_rep || "");

  // por que entra (ou não) na ação automática
  const regra = (d) => {
    const fora = [];
    if (d.via !== "ccp") fora.push(d.via ? "não foi criada pelo portal" : "sem informação de origem");
    if (!/parcial/i.test(d.tipo_rep || "")) fora.push(d.tipo_rep ? "reposição " + String(d.tipo_rep).toLowerCase() : "sem tipo (parcial/total)");
    if (!d.solicitante) fora.push("sem solicitante"); else if (EQUIPE.test(d.solicitante)) fora.push("solicitante da equipe");
    if (!d.ticket_deb) fora.push("sem ticket de débito"); else if (!fim(d) && !sim1(d) && !/an[aá]lise\s+de\s+d[eé]bitos|dados\s+de\s+cobran/i.test(d.fila_deb || "")) fora.push("débito fora das filas Análise de débitos / Dados de cobrança");
    return fora;
  };
  // Brenda 02/12: os números têm que bater com a fila "Análise de débitos" do 360 → universo = 1 linha por ticket de débito nessa fila
  const FQ_AN = /an[aá]lise\s+de\s+d[eé]bitos/i, FQ_DADOS = /dados\s+de\s+cobran/i;
  const aberto = (d) => d.na_lista && d.ticket_deb && !/^(fechado|solved|closed)/i.test(d.status_deb || "");
  let NA = new Set(), ND = new Set();
  const unicos = (re) => { const m = new Map(); L.filter((d) => aberto(d) && re.test(d.fila_deb || "")).sort((a, b) => (b.ticket_rep > 0) - (a.ticket_rep > 0)).forEach((d) => { if (!m.has(d.ticket_deb)) m.set(d.ticket_deb, d); }); return new Set(m.values()); };
  // Brenda 03/12: débitos de CANCELAMENTO (tipo do ticket de débito) em card próprio
  const cancel = (d) => d.ticket_rep < 0 && /cancelamento/i.test(d.status_rep || "");
  const base = (d) => NA.has(d) && d.ticket_rep > 0 && !repFechada(d);
  const CARDS = {
    elegivel: (d) => base(d) && !regra(d).length && temNF(d),
    pendnf: (d) => base(d) && !regra(d).length && !temNF(d) && !d.nf_cli,
    cliente: (d) => base(d) && /parcial/i.test(d.tipo_rep || "") && !temNF(d) && !!d.nf_cli,   // Brenda 03/12: vale mesmo fora da regra (ex.: solicitante da equipe)
    repfech: (d) => NA.has(d) && d.ticket_rep > 0 && repFechada(d),
    semrep: (d) => NA.has(d) && d.ticket_rep < 0 && !cancel(d),
    cancel: (d) => NA.has(d) && cancel(d),
    // Brenda 03/12: reposição criada dentro do Multi360 (via "360app") = quem pediu foi o SAC → reposição PÓS-entrega
    pos: (d) => base(d) && regra(d).length > 0 && !CARDS.cliente(d) && d.via === "360app",
    fora: (d) => base(d) && regra(d).length > 0 && !CARDS.cliente(d) && d.via !== "360app",
    todas: (d) => NA.has(d),
    dados: (d) => ND.has(d) && d.ticket_rep > 0 && !repFechada(d) && !regra(d).length && !fim(d),
    feito: (d) => fim(d),
    erro: (d) => d.acao_status === "erro" && aberto(d) && (FQ_AN.test(d.fila_deb || "") || FQ_DADOS.test(d.fila_deb || "")),
    semdeb: (d) => d.na_lista && d.ticket_rep > 0 && !d.ticket_deb,
  };
  const passa = (d) => {
    if (!CARDS[card](d)) return false;
    const t = $("db-transp").value; if (t && d.transportadora !== t) return false;
    const b = $("db-busca").value.trim().toLowerCase();
    if (b && ![d.ticket_rep, d.ticket_deb, d.nf, d.transportadora, d.solicitante].some((x) => String(x ?? "").toLowerCase().includes(b))) return false;
    return true;
  };

  async function carregar() {
    $("db-info").textContent = "Carregando…";
    const out = [];
    for (let de = 0; ; de += 1000) {
      const { data, error } = await sb().from("debitos").select("*").order("ticket_rep", { ascending: false }).range(de, de + 999);
      if (error) { $("db-info").innerHTML = /debitos|PGRST205|schema cache/i.test(error.message) ? "Para usar esta aba, rode a <b>parte 120</b> no Supabase." : esc(error.message); return; }
      out.push(...data); if (data.length < 1000) break;
    }
    L = out; carregado = true; NA = unicos(FQ_AN); ND = unicos(FQ_DADOS);
    const ult = L.reduce((m, d) => (d.visto_em > m ? d.visto_em : m), "");
    $("db-info").textContent = L.length ? `${fmt(NA.size)} débitos na fila Análise de débitos e ${fmt(ND.size)} em Dados de cobrança no 360 · lista lida pelo robô em ${dh(ult)} (clique em ↻ Atualizar lista para ler de novo)` : "Ainda sem lista. Clique em ↻ Atualizar lista (o robô lê as reposições no 360; leva uns minutos).";
    const sel = $("db-transp"), atual = sel.value, ts = [...new Set(L.map((d) => d.transportadora).filter(Boolean))].sort();
    sel.innerHTML = `<option value="">Todas</option>` + ts.map((t) => `<option${t === atual ? " selected" : ""}>${esc(t)}</option>`).join("");
    desenhar();
  }
  function desenhar() {
    document.querySelectorAll("#db-cards [data-db]").forEach((b) => { b.querySelector(".kpi-num").textContent = fmt(L.filter(CARDS[b.dataset.db]).length); b.classList.toggle("ativa", b.dataset.db === card); });
    const F = L.filter(passa);
    $("db-titulo").textContent = `${document.querySelector(`#db-cards [data-db="${card}"] .kpi-rot`).textContent} (${fmt(F.length)})`;
    $("db-vazio").hidden = F.length > 0;
    $("db-linhas").innerHTML = F.slice(0, 500).map((d) => { const r = regra(d);
      const st = sim1(d) ? `<span class="chip azul">1ª ação feita (SIM)</span><div class="s">falta Valor + Transportadora</div>` : fim(d) ? `<span class="chip verde">✓ feito ${esc(dh(d.acao_em))}</span>` : d.acao_status === "erro" ? `<span class="chip vermelho" title="${esc(d.acao_msg || "")}">⚠ erro</span><div class="s">${esc((d.acao_msg || "").slice(0, 90))}</div>`
        : d.nf_cli && !temNF(d) ? `<span class="chip vermelho">NF de reposição em nome do cliente</span><div class="s">NF ${esc(d.nf_cli)}</div>` : d.acao_status === "sem_nf" ? `<span class="chip cinza">aguardando NF de cobrança em nome da TP</span><div class="s">${esc((d.acao_msg || "").slice(0, 90))}</div>` : d.acao_status === "teste_ok" ? `<span class="chip azul">teste ok</span>` : d.nf_cli && !temNF(d) ? `<span class="chip vermelho">NF de reposição em nome do cliente</span><div class="s">NF ${esc(d.nf_cli)}</div>` : !r.length && !temNF(d) ? `<span class="chip cinza">pendente nota de cobrança</span>` : !r.length ? `<span class="chip ambar">a fazer: ${/dados\s+de\s+cobran/i.test(d.fila_deb || "") ? "Valor + Transportadora" : "SIM + PDF"}</span>` : `<span class="s">${esc(r.join(" · "))}</span>`;
      return `<tr><td>${TK(d.ticket_rep)}<div class="s">${repFechada(d) ? '<span class="chip vermelho">reposição fechada</span> ' : ""}${esc(d.fila_rep || (d.ticket_rep < 0 ? d.status_rep || "" : ""))}</div></td><td><b>${esc(d.nf || "—")}</b></td><td>${esc(d.transportadora || "—")}</td>
        <td>${d.via === "ccp" ? "Portal" : d.via === "360app" ? 'Multi360 <span class="chip azul">pós</span>' : esc(d.via || "—")}</td><td>${esc(d.tipo_rep || "—")}</td><td>${d.solicitante ? esc(d.solicitante) + (EQUIPE.test(d.solicitante) ? ' <span class="chip cinza">equipe</span>' : "") : "—"}</td>
        <td>${TK(d.ticket_deb)}${d.fila_deb || d.status_deb ? `<div class="s">${esc(d.fila_deb || d.status_deb)}</div>` : ""}</td><td>${st}</td></tr>`; }).join("")
      + (F.length > 500 ? `<tr><td colspan="8" class="s">Mostrando 500 de ${fmt(F.length)}. Use os filtros.</td></tr>` : "");
  }
  $("db-cards").addEventListener("click", (e) => { const b = e.target.closest("[data-db]"); if (!b) return; card = b.dataset.db; desenhar(); });
  $("db-transp").addEventListener("change", desenhar);
  let espera; $("db-busca").addEventListener("input", () => { clearTimeout(espera); espera = setTimeout(desenhar, 200); });
  $("db-atualizar").addEventListener("click", async () => {
    const { error } = await sb().rpc("rodar_robo_debitos", { p_modo: "debitos-lista" });
    if (error) return toast(/rodar_robo_debitos|PGRST202/i.test(error.message) ? "Rode a parte 120 no Supabase." : "Não foi: " + error.message, true);
    toast("Robô chamado. Ele lê os tickets no 360 e a lista atualiza em alguns minutos. Acompanhe pelo aviso no canto da tela.");
    let n = 0; const t = setInterval(async () => { if (++n > 20 || $("pagina-debitos").hidden) return clearInterval(t); await carregar(); }, 60000);
  });
  $("db-executar").addEventListener("click", async () => {
    const n = L.filter((d) => CARDS.elegivel(d) || CARDS.dados(d)).length;
    if (!confirm(`Executar o robô agora?\n\nEle atualiza a lista e age nos débitos que entram na regra (${n} hoje na lista): Análise de débitos → SIM + PDF da NF de cobrança; Dados de cobrança → valor total + transportadora.\nNo máximo 20 por vez.`)) return;
    const { error } = await sb().rpc("rodar_robo_debitos", { p_modo: "debitos-acao" });
    if (error) return toast(/Modo inválido|rodar_robo_debitos|PGRST202/i.test(error.message) ? "Rode a parte 121 no Supabase." : "Não foi: " + error.message, true);
    toast("Robô chamado. Leva uns 5 a 15 minutos; acompanhe pelo aviso no canto da tela. A lista atualiza sozinha.");
    let k = 0; const t = setInterval(async () => { if (++k > 25 || $("pagina-debitos").hidden) return clearInterval(t); await carregar(); }, 60000);
  });
  $("db-xl").addEventListener("click", () => {
    const F = L.filter(passa);
    const ws = XLSX.utils.aoa_to_sheet([["Ticket reposição", "Fila reposição", "NF", "Transportadora", "Criado via", "Tipo", "Solicitante", "Ticket débito", "Fila débito", "Regra", "Ação", "Ação em", "Mensagem"]]
      .concat(F.map((d) => [d.ticket_rep, d.fila_rep, d.nf, d.transportadora, d.via === "ccp" ? "Portal do Transportador" : d.via === "360app" ? "Multi360 (SAC) · reposição pós" : d.via, d.tipo_rep, d.solicitante, d.ticket_deb, d.fila_deb || d.status_deb, regra(d).join(" · ") || "entra na ação automática", d.acao_status, dh(d.acao_em), d.acao_msg])));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Débitos"); XLSX.writeFile(wb, `Debitos ${new Date().toISOString().slice(0, 10)}.xlsx`);
  });
  new MutationObserver(() => { if (!$("pagina-debitos").hidden && window.__sb) carregar(); }).observe($("pagina-debitos"), { attributes: true, attributeFilter: ["hidden"] });
})();
