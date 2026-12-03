// Retornos dos links (Brenda 03/12): tudo o que as transportadoras responderam nos links, em cards de "o que fazer",
// para acompanhar e cobrar. Só leitura: usa link_kpis (respostas + acessos) e a base já carregada no painel.
(function () {
  const $ = (id) => document.getElementById(id);
  if (!$("pagina-retlink")) return;
  const sb = () => window.__sb;
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => Number(n || 0).toLocaleString("pt-BR");
  const br = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "—");
  const dia = (ts) => new Date(ts).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const dd = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5);
  const toast = (m) => { const t = $("toast"); if (!t) return; t.textContent = m; t.classList.remove("erro"); t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 3500); };
  const grupoT = (t) => (/tempo\s*justo|^\s*vm\b|vm transportes/i.test(t || "") ? "VM Transportes / Tempo Justo" : String(t || "—").trim());
  const VOL = /^(avaria|extravio|falta de volumes|invers[aã]o de volumes)$/i, VOL_OBS = /extravi|avari|falta\s+de\s+vol|faltando\s+vol|volume\s+faltante|invers/i;
  const ENTREGA = /cliente ausente|estabelecimento fechado|endere[cç]o n[aã]o localizado|mudou-se|risco|recusa|reagendado|agendada|v[aá]rias tentativas|aguardando retorno da multim/i;

  // cards: [chave, título, explicação, cor, filtro, o que fazer]
  const CARDS = [
    ["vencida", "Promessa vencida", "deu nova data, a data passou e não entregou", "vermelho"],
    ["semdata", "Respondeu sem data", "só motivo/observação, falta a nova data", "ambar"],
    ["remarcou", "Remarcou 2+ vezes", "pedido em aberto que já teve 2 ou mais datas", "vermelho"],
    ["volume", "Volume com problema", "avaria, extravio, falta ou inversão de volume", "roxo"],
    ["entrega", "Problema na entrega", "cliente ausente, endereço, recusa, agendamento… (SAC/ocorrência)", "azul"],
    ["venceHoje", "Nova data hoje/amanhã", "acompanhar: tem que entregar agora", "ambar"],
    ["prazo", "No prazo", "nova data informada e ainda válida", "verde"],
    ["semresp", "Viu e não respondeu", "o pedido apareceu no link e a TP não respondeu", "vermelho"],
    ["cumpriu", "Cumpriu a data", "entregou até a data que deu", "verde"],
    ["atrasou", "Entregou depois da data", "entregou, mas depois da data que deu", "vermelho"],
    ["todos", "Todos os retornos", "última resposta de cada pedido no período", ""],
  ];
  let dados = null, L = [], card = "vencida", carregando = false;

  function acao(r, hoje) {
    const n = r.datas > 1 ? ` (${r.datas}ª data)` : "";
    if (r.fechado) return r.sit === "atrasou" ? `Entregou ${br(r.data_entrega)}, depois da data ${br(r.nova_data)}` : r.sit === "cumpriu" ? "✓ Cumpriu a data" : r.cancelado ? "Cancelado" : "Entregue";
    if (r.tipo === "semresp") return `Cobrar retorno: viu o pedido no link ${r.dias_visto === 0 ? "hoje" : "há " + r.dias_visto + " dia(s)"} e não respondeu`;
    if (r.vol) return `Volume: ${r.motivo || "ver observação"} → conferir com a TP e abrir reposição/falta se for o caso`;
    if (!r.nova_data) return `Cobrar a data: respondeu só "${r.motivo || "observação"}" ${r.dias_resp === 0 ? "hoje" : "há " + r.dias_resp + " dia(s)"}`;
    if (r.nova_data < hoje) return `Cobrar: a data ${br(r.nova_data)} venceu há ${dd(r.nova_data, hoje)} dia(s) e não entregou${n}`;
    if (r.ent) return `SAC/ocorrência: ${r.motivo} → falar com o cliente`;
    if (r.nova_data <= r.amanha) return `Acompanhar: entrega ${r.nova_data === hoje ? "hoje" : "amanhã"}${n}`;
    return `Em dia: nova data ${br(r.nova_data)}${n}`;
  }
  function montar() {
    const hoje = dados.hoje, am = (() => { const d = new Date(hoje + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); })();
    const porPed = new Map();
    for (const r of dados.respostas) { if (!porPed.has(r.pedido)) porPed.set(r.pedido, []); porPed.get(r.pedido).push(r); }
    const out = [];
    for (const [p, a] of porPed) {
      const u = a[a.length - 1], datasL = [...new Set(a.map((x) => x.nova_data).filter(Boolean))];
      const r = { ...u, transp: grupoT(u.transportadora || u.nome), datas: datasL.length, hist: datasL, respostas: a.length, amanha: am, dias_resp: dd(dia(u.em), hoje) };
      // a última data válida pode ter vindo antes de uma resposta "só motivo": guarda a última data dada
      r.ult_data = datasL.length ? datasL[datasL.length - 1] : null;
      r.fechado = !!(u.entregue || u.cancelado);
      r.vol = VOL.test(u.motivo || "") || VOL_OBS.test(u.obs || "");
      r.ent = ENTREGA.test(u.motivo || "");
      r.sit = u.cancelado ? "cancelado" : u.entregue ? (u.data_entrega && r.ult_data ? (u.data_entrega <= r.ult_data ? "cumpriu" : "atrasou") : "entregue") : "aberto";
      if (!u.na_base && !r.fechado) r.sit = "fora";
      out.push(r);
    }
    // viu no link e não respondeu (só pedidos ainda em aberto na base)
    const resp = new Set(porPed.keys()), visto = new Map();
    for (const ac of dados.acessos) for (const p of ac.pedidos || []) if (!resp.has(p)) visto.set(p, { nome: ac.nome, em: ac.em, primeiro: visto.has(p) ? visto.get(p).primeiro : ac.em });
    const B = new Map(((window.__basePainel && window.__basePainel(false)) || []).map((b) => [b.pedido, b]));
    for (const [p, v] of visto) {
      const b = B.get(p); if (!b || b.entregue_ip || /entreg|cancel/i.test(b.status_intelipost || "")) continue;
      out.push({ pedido: p, nf: b.nf, transportadora: b.transportadora, transp: grupoT(b.transportadora || v.nome), cidade: b.cidade, uf: b.uf, prometido: b.prev_original || b.prev_atual,
        micro: b.micro_status, tipo: "semresp", em: v.em, dias_visto: dd(dia(v.em), hoje), datas: 0, hist: [], sit: "aberto", amanha: am });
    }
    out.forEach((r) => (r.acao = acao(r, hoje)));
    return out;
  }
  const F = {
    vencida: (r) => r.sit === "aberto" && r.tipo !== "semresp" && r.nova_data && r.nova_data < dados.hoje,
    semdata: (r) => r.sit === "aberto" && r.tipo !== "semresp" && !r.nova_data,
    remarcou: (r) => r.sit === "aberto" && r.datas >= 2,
    volume: (r) => r.sit === "aberto" && r.vol,
    entrega: (r) => r.sit === "aberto" && r.ent,
    venceHoje: (r) => r.sit === "aberto" && r.nova_data && r.nova_data >= dados.hoje && r.nova_data <= r.amanha,
    prazo: (r) => r.sit === "aberto" && r.nova_data && r.nova_data >= dados.hoje,
    semresp: (r) => r.tipo === "semresp",
    cumpriu: (r) => r.sit === "cumpriu",
    atrasou: (r) => r.sit === "atrasou",
    todos: (r) => r.tipo !== "semresp",
  };
  const filtrados = () => {
    const t = $("rl-transp").value, m = $("rl-motivo").value, q = $("rl-busca").value.trim().toUpperCase();
    return L.filter((r) => (!t || r.transp === t) && (!m || (r.motivo || "") === m) && (!q || [r.nf, r.pedido, r.transp, r.obs, r.cidade].some((v) => String(v || "").toUpperCase().includes(q))));
  };
  function desenhar() {
    if (!dados) return;
    const V = filtrados();
    $("rl-cards").innerHTML = CARDS.map(([k, t, ex, cor]) => `<button class="kpi ${cor}${card === k ? " ativa" : ""}" data-rl="${k}" type="button"><span class="kpi-rot">${t}</span><b class="kpi-num">${fmt(V.filter(F[k]).length)}</b><small>${ex}</small></button>`).join("");
    const C = CARDS.find((c) => c[0] === card), lin = V.filter(F[card]).sort((a, b) => String(b.em).localeCompare(String(a.em)));
    $("rl-titulo").textContent = `${C[1]} · ${fmt(lin.length)} pedido(s)`;
    $("rl-linhas").innerHTML = lin.slice(0, 800).map((r) => {
      const atr = r.prometido ? dd(String(r.prometido).slice(0, 10), dados.hoje) : null;
      const hist = r.hist.length > 1 ? `<div class="s">datas: ${r.hist.map(br).join(" → ")}</div>` : "";
      return `<tr><td><b>${esc(r.transp)}</b></td>
        <td><b class="num">NF ${esc(r.nf || "—")}</b><div class="s">${esc(r.pedido)}</div></td>
        <td>${esc([r.cidade, r.uf].filter(Boolean).join(" / ") || "—")}</td>
        <td>${br(r.prometido)}${atr > 0 && r.sit === "aberto" ? `<div class="s rl-verm">${atr} d de atraso</div>` : ""}</td>
        <td>${r.nova_data ? `<b>${br(r.nova_data)}</b>` : r.tipo === "semresp" ? "—" : '<span class="rl-verm">sem data</span>'}${r.datas > 1 ? ` <span class="rl-chip">${r.datas} datas</span>` : ""}${hist}</td>
        <td>${r.tipo === "semresp" ? '<span class="s">nenhuma resposta</span>' : `<b>${esc(r.motivo || "—")}</b>${r.sku ? `<div class="s">SKU ${esc(r.sku)}</div>` : ""}${r.obs ? `<div class="rl-obs">${esc(r.obs)}</div>` : ""}`}</td>
        <td>${r.tipo === "semresp" ? `viu ${br(dia(r.em))}` : `${br(dia(r.em))} ${new Date(r.em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`}${r.respostas > 1 ? `<div class="s">${r.respostas} respostas</div>` : ""}</td>
        <td class="rl-acao ${/^Cobrar/.test(r.acao) ? "rl-verm" : /^Volume|^SAC/.test(r.acao) ? "rl-roxo" : /Cumpriu|Em dia/.test(r.acao) ? "rl-verde" : ""}">${esc(r.acao)}</td></tr>`;
    }).join("");
    $("rl-vazio").hidden = lin.length > 0;
    if (lin.length > 800) $("rl-linhas").insertAdjacentHTML("beforeend", `<tr><td colspan="8" class="s">Mostrando 800 de ${fmt(lin.length)}. Use os filtros ou o Excel para ver todos.</td></tr>`);
    // quadro por transportadora
    const porT = new Map(); V.forEach((r) => { if (!porT.has(r.transp)) porT.set(r.transp, []); porT.get(r.transp).push(r); });
    const COLS = ["vencida", "semdata", "remarcou", "volume", "entrega", "semresp", "prazo", "cumpriu", "atrasou"];
    $("rl-tp").innerHTML = [...porT.entries()].map(([t, a]) => ({ t, a, n: Object.fromEntries(COLS.map((k) => [k, a.filter(F[k]).length])) }))
      .sort((x, y) => (y.n.vencida + y.n.semdata + y.n.semresp) - (x.n.vencida + x.n.semdata + x.n.semresp))
      .map(({ t, n }) => { const pc = n.cumpriu + n.atrasou ? Math.round((100 * n.cumpriu) / (n.cumpriu + n.atrasou)) + "%" : "—";
        return `<tr><td><b>${esc(t)}</b></td>${COLS.map((k) => `<td class="num">${n[k] ? `<a data-rlt="${esc(t)}" data-rlk="${k}">${fmt(n[k])}</a>` : "0"}</td>`).join("")}<td class="num">${pc}</td>
          <td class="rl-btns"><button class="btn contorno mini" type="button" data-rlmsg="${esc(t)}" title="Copia a cobrança com a quantidade de pedidos de promessa vencida, sem data e sem resposta">⧉ Mensagem</button>
            <button class="btn contorno mini" type="button" data-rlrota="${esc(t)}" title="Copia a mensagem perguntando quantas notas saem em rota hoje">📦 Rota de hoje</button></td></tr>`; }).join("");
  }
  function mensagem(t) {   // Brenda 03/12: só as quantidades, sem listar as notas (elas veem as notas no link)
    const V = L.filter((r) => r.transp === t), n = (k) => V.filter(F[k]).length, pl = (q) => `${q} pedido${q === 1 ? "" : "s"}`;
    const linhas = [[n("vencida"), "com a data que vocês passaram já vencida"], [n("semdata"), "respondidos sem nova data"], [n("semresp"), "ainda sem resposta no link"]].filter(([q]) => q).map(([q, t2]) => `• *${pl(q)}* ${t2}`);
    if (!linhas.length) return null;
    return `Olá, time ${t}! Tudo bem?\nPrecisamos da ajuda de vocês com pedidos da Multimóveis. Por favor, atualizem no link de retornos com a nova data de entrega:\n\n${linhas.join("\n")}\n\nObrigada!`;
  }
  async function carregar() {
    if (carregando || !sb()) return; carregando = true;
    $("rl-info").textContent = "Carregando os retornos…";
    try {
      const r = await sb().rpc("link_kpis", { p_dias: +$("rl-dias").value });
      if (r.error) throw new Error(r.error.message);
      dados = r.data;
      try { const de = new Date(Date.now() - (+$("rl-dias").value) * 864e5).toISOString();   // acessos de quem está logado no painel não contam
        const i = await sb().from("link_acessos").select("nome,em").eq("interno", true).gte("em", de).limit(5000);
        if (!i.error) { const S = new Set((i.data || []).map((a) => a.nome + "|" + Date.parse(a.em))); dados.acessos = dados.acessos.filter((a) => !S.has(a.nome + "|" + Date.parse(a.em))); } } catch (_) {}
      L = montar();
      const ts = [...new Set(L.map((r) => r.transp))].sort((a, b) => a.localeCompare(b, "pt-BR")), selT = $("rl-transp").value;
      $("rl-transp").innerHTML = '<option value="">Todas</option>' + ts.map((t) => `<option${t === selT ? " selected" : ""}>${esc(t)}</option>`).join("");
      const ms = [...new Set(L.map((r) => r.motivo).filter(Boolean))].sort(), selM = $("rl-motivo").value;
      $("rl-motivo").innerHTML = '<option value="">Todos</option>' + ms.map((m) => `<option${m === selM ? " selected" : ""}>${esc(m)}</option>`).join("");
      $("rl-info").textContent = `${fmt(dados.respostas.length)} respostas de ${fmt(L.filter((r) => r.tipo !== "semresp").length)} pedidos nos últimos ${$("rl-dias").value} dias · atualizado às ${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}${(window.__basePainel && window.__basePainel(false) || []).length ? "" : " · carregue a base para ver “Viu e não respondeu”"}`;
      desenhar();
    } catch (e) { $("rl-info").textContent = "Não consegui carregar: " + e.message; }
    finally { carregando = false; }
  }
  function excel() {
    if (!window.XLSX || !dados) return;
    const lin = filtrados().filter(F[card]);
    const ws = XLSX.utils.json_to_sheet(lin.map((r) => ({ Transportadora: r.transp, NF: r.nf, Pedido: r.pedido, Cidade: r.cidade, UF: r.uf, Prometido: br(r.prometido), "Nova data": r.nova_data ? br(r.nova_data) : "",
      "Datas já dadas": r.hist.map(br).join(" → "), Motivo: r.motivo || "", SKU: r.sku || "", Observação: r.obs || "", "Respondido em": r.tipo === "semresp" ? "" : new Date(r.em).toLocaleString("pt-BR"), "O que fazer": r.acao })));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Retornos"); XLSX.writeFile(wb, `retornos-links-${card}-${dados.hoje}.xlsx`);
  }
  document.addEventListener("click", async (e) => {
    const c = e.target.closest("[data-rl]"); if (c) { card = c.dataset.rl; return desenhar(); }
    const t = e.target.closest("[data-rlt]"); if (t) { $("rl-transp").value = t.dataset.rlt; card = t.dataset.rlk; desenhar(); $("rl-titulo").scrollIntoView({ behavior: "smooth" }); return; }
    const m = e.target.closest("[data-rlmsg]"); if (m) { const txt = mensagem(m.dataset.rlmsg); if (!txt) return toast("Nada para cobrar dessa transportadora agora."); try { await navigator.clipboard.writeText(txt); toast("Mensagem copiada: cole no WhatsApp ou e-mail."); } catch (_) { window.prompt("Copie a mensagem:", txt); } return; }
    const ro = e.target.closest("[data-rlrota]"); if (ro) { const txt = window.__msgRota(ro.dataset.rlrota); try { await navigator.clipboard.writeText(txt); toast("Mensagem da rota de hoje copiada."); } catch (_) { window.prompt("Copie a mensagem:", txt); } return; }
    if (e.target.closest("#rl-atualizar")) return carregar();
    if (e.target.closest("#rl-xl")) return excel();
  });
  // Brenda 03/12: pedir às TPs quantas notas saem em rota amanhã (e os números)
  window.__msgRota = (t) => { const hoje = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10).split("-").reverse().slice(0, 2).join("/");   // Brenda 03/12: rota de HOJE
    return `Olá, time ${t}! Tudo bem? 😊\nPara a gente se programar aqui na Multimóveis, vocês conseguem nos informar *quantas notas nossas saem em rota hoje (${hoje})*?\nSe possível, mandem também o *número das notas* (pode ser em lista ou planilha). Assim a gente já avisa os clientes e acompanha as entregas junto com vocês.\nObrigada! 🙏`; };
  // fica dentro do Preventivo (Brenda 03/12): botão ao lado de "🔗 Links" e "← Voltar ao Preventivo"
  $("btn-pv-retlink") && $("btn-pv-retlink").addEventListener("click", () => { const b = document.querySelector('.menu-item[data-pagina="retlink"]'); if (b) b.click(); const p = document.querySelector('.menu-item[data-pagina="preventivo"]'); if (p) p.classList.add("ativo"); });
  $("rl-voltar").addEventListener("click", () => { const p = document.querySelector('.menu-item[data-pagina="preventivo"]'); if (p) p.click(); });
  ["rl-transp", "rl-motivo"].forEach((id) => $(id).addEventListener("change", desenhar));
  $("rl-busca").addEventListener("input", desenhar);
  $("rl-dias").addEventListener("change", carregar);
  new MutationObserver(() => { if (!$("pagina-retlink").hidden && window.__sb) carregar(); }).observe($("pagina-retlink"), { attributes: true, attributeFilter: ["hidden"] });
  setInterval(() => { if (!$("pagina-retlink").hidden) carregar(); }, 5 * 60000);
})();
