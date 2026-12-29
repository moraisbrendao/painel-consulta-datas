// Preventivo › 📅 Sugestão de nova data (Brenda 28/12): pela etapa (micro status), datas de criação/faturamento/expedição × prometido
// e o prazo da transportadora em DIAS ÚTEIS (sem sáb/dom e feriados nacionais), sugere a nova data de entrega de cada pedido em aberto.
// Ocorrência em andamento: os dias úteis desde a abertura da ocorrência não contam no prazo da transportadora (prazo "pausado").
// Drop em "Despachado" há mais de 20 dias úteis = crítico: localizar com a transportadora (mensagem pronta com produto, fornecedor e volumes).
(function () {
  const $ = (id) => document.getElementById(id);
  if (!$("pagina-sugdata")) return;
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
  const fmt = (n) => Number(n || 0).toLocaleString("pt-BR");
  const br = (d) => { const m = String(d || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ""; };
  const hojeISO = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
  const toast = (msg, erro) => { const t = $("toast"); if (!t) return alert(msg); t.textContent = msg; t.classList.toggle("erro", !!erro); t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), erro ? 6000 : 3500); };
  const copiar = (t) => (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast("Mensagem copiada."), () => prompt("Copie a mensagem:", t));
  const chNF = (v) => String(v ?? "").trim().split("-").map((x) => x.trim().replace(/\.0+$/, "").replace(/^0+(?=\d)/, "")).join("-");
  const transpK = (n) => { const b = (window.__nomeTranspBase ? window.__nomeTranspBase(n) : n) || n || "(sem transportadora)"; return /TEMPO JUSTO|^VM\b|VM TRANSPORTES/.test(norm(b)) ? "VM / Tempo Justo" : b; };

  // ---------- dias úteis ----------
  let FER = new Set();
  const D = (iso) => new Date(String(iso).slice(0, 10) + "T12:00:00Z"), iso = (d) => d.toISOString().slice(0, 10);
  const util = (d) => { const w = d.getUTCDay(); return w !== 0 && w !== 6 && !FER.has(iso(d)); };
  // índice acumulado de dias úteis (2024–2028): du e soma viram contas diretas (antes era dia a dia por pedido → lento)
  const T0 = Date.UTC(2024, 0, 1) / 864e5, NDIAS = 365 * 5;
  let ACU = null, UTEIS = null;
  const montarIdx = () => { ACU = new Int32Array(NDIAS + 1); UTEIS = []; let n = 0;
    for (let k = 0; k <= NDIAS; k++) { const d = new Date((T0 + k) * 864e5); if (util(d)) { n++; UTEIS.push(k); } ACU[k] = n; } };
  const kDe = (a) => Math.round(D(a).getTime() / 864e5 - 0.5) - T0;
  const du = (a, b) => { if (!a || !b) return null; if (!ACU) montarIdx(); const x = kDe(a), y = kDe(b); if (x < 0 || y < 0 || x > NDIAS || y > NDIAS) return Math.round((y - x) * 5 / 7); return ACU[y] - ACU[x]; };
  const soma = (a, n) => { if (!ACU) montarIdx(); const x = kDe(a); if (x < 0 || x > NDIAS) return iso(new Date(D(a).getTime() + Math.ceil(n * 7 / 5) * 864e5)); const alvo = ACU[x] + n;
    let lo = 0, hi = UTEIS.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (ACU[UTEIS[m]] < alvo) lo = m + 1; else hi = m; } return iso(new Date((T0 + UTEIS[lo]) * 864e5 + 12 * 3600e3)); };

  // Brenda 28/12: matriz = séries do CNPJ 0001 (4, 6, 7, 31, 94) → 5 dias CORRIDOS para expedir; filial → 6 dias úteis
  const SERIES_MATRIZ = new Set([4, 6, 7, 31, 94]);
  const ehMatriz = (nf) => SERIES_MATRIZ.has(parseInt(String(nf || "").split("-")[1], 10));
  const somaCorr = (a, n) => iso(new Date(D(a).getTime() + n * 864e5));
  // Brenda 28/12: saiu para entrega no interior (cidade que não é capital) → até 7 dias úteis
  const CAPITAIS = { AC: "RIO BRANCO", AL: "MACEIO", AP: "MACAPA", AM: "MANAUS", BA: "SALVADOR", CE: "FORTALEZA", DF: "BRASILIA", ES: "VITORIA", GO: "GOIANIA", MA: "SAO LUIS", MT: "CUIABA", MS: "CAMPO GRANDE", MG: "BELO HORIZONTE",
    PA: "BELEM", PB: "JOAO PESSOA", PR: "CURITIBA", PE: "RECIFE", PI: "TERESINA", RJ: "RIO DE JANEIRO", RN: "NATAL", RS: "PORTO ALEGRE", RO: "PORTO VELHO", RR: "BOA VISTA", SC: "FLORIANOPOLIS", SP: "SAO PAULO", SE: "ARACAJU", TO: "PALMAS" };
  const ehInterior = (p) => { const uf = norm(p.uf), c = norm(p.cidade); return !!(uf && c && CAPITAIS[uf] && CAPITAIS[uf] !== c); };
  // ---------- etapa pelo micro status ----------
  const ETAPAS = [
    ["exp", "Faturado, aguardando expedição", 2], ["col", "Aguardando coleta / despachado", 1], ["tr", "Em trânsito", 0],
    ["ins", "Insucesso na entrega", 3], ["ag", "Agendamento", 3], ["rota", "Saiu para entrega", 1]];
  const etapaDe = (p) => {
    const m = norm(p.micro_status), s = norm(p.status_intelipost);
    if (/SAIU PARA ENTREGA|EM ROTA|ROTA DE ENTREGA/.test(m)) return "rota";
    if (/AUSENTE|ENDERECO|MUDOU|RECUS|FECHADO|AGUARDANDO INSTRU|TENTATIVA|INSUCESSO|NAO LOCALIZ/.test(m)) return "ins";
    if (/AGENDA/.test(m)) return "ag";
    if (!p.data_expedicao || /FATURAD|SEPARA|AGUARDANDO EXPEDI|SEM EXPEDI/.test(m)) return "exp";
    if (/^(DESPACHADO|FALHA AO CRIAR|CRIADO|PRE.?LISTA)/.test(s) || /AGUARDANDO COLETA|PRE.?LISTA|EMISSAO DO CT|CRIADO/.test(m)) return "col";
    return "tr";
  };

  let L = [], card = "todos", carregado = false, carregando = false, OC = new Map(), DS = new Map(), extrasEm = 0, calcEm = 0;
  async function carregar(forcar) {
    if (carregando) return;
    if (!forcar && carregado && Date.now() - calcEm < 300000) return desenhar();
    carregando = true; $("sug-info").textContent = "Calculando…";
    try {
      const B = (window.__basePainel ? window.__basePainel(!carregado) : []) || [];
      if (!B.length) { $("sug-info").textContent = "Aguardando a base do painel terminar de carregar… (a lista aparece sozinha)"; esperaBase(); return; }
      const t0 = performance.now(); calcular(B); console.log("sugestão: cálculo em", Math.round(performance.now() - t0), "ms,", B.length, "pedidos");
      if (Date.now() - extrasEm > 300000) { extrasEm = Date.now(); $("sug-info").textContent += " · lendo ocorrências e desmembrados…"; carregarExtras().then(() => { calcular(B); }).catch(() => {}); }
    } catch (e) { $("sug-info").textContent = "Não consegui calcular: " + (e.message || e); }
    finally { carregando = false; }
  }
  let esperando = false;
  function esperaBase() { if (esperando) return; esperando = true; let n = 0;
    const t = setInterval(() => { n++; const B = window.__basePainel ? window.__basePainel(false) : []; if ((B && B.length) || n > 200 || $("pagina-sugdata").hidden) { clearInterval(t); esperando = false; if (B && B.length && !$("pagina-sugdata").hidden) carregar(true); } }, 1500); }
  async function carregarExtras() {
      const sb = window.__sb;
      if (window.__sb) { const out = new Set(); let ok = true; try { for (let de = 0; ; de += 1000) { const r = await window.__sb.from("link_respostas").select("pedido").order("id").range(de, de + 999); if (r.error || !r.data) { ok = false; break; } r.data.forEach((x) => out.add(x.pedido)); if (r.data.length < 1000) break; } } catch (_) { ok = false; }
        if (ok) LR = out; }
      if (window.__scEtapaDe) SCE = await window.__scEtapaDe().catch(() => null);
      if (sb) {
        const [fr, oc, ds] = await Promise.all([
          sb.from("feriados").select("data,uf").limit(2000).then((r) => r.data || [], () => []),
          (async () => { const out = []; for (let de = 0; ; de += 1000) { const r = await sb.from("ocorrencias_tk").select("nf,status,criado_em,motivo").ilike("status", "%andamento%").range(de, de + 999); if (r.error || !r.data) break; out.push(...r.data); if (r.data.length < 1000) break; } return out; })().catch(() => []),
          (async () => { const out = []; for (let de = 0; ; de += 1000) { const r = await sb.from("drop_desmembrados").select("nf,descricao,qtde,item").range(de, de + 999); if (r.error || !r.data) break; out.push(...r.data); if (r.data.length < 1000) break; } return out; })().catch(() => [])]);
        FER = new Set(fr.filter((x) => !x.uf).map((x) => String(x.data).slice(0, 10)));
        OC = new Map(); oc.forEach((o) => { const k = chNF(o.nf), c = o.criado_em ? String(o.criado_em).slice(0, 10) : null; const a = OC.get(k); if (!a || (c && (!a.desde || c < a.desde))) OC.set(k, { desde: c, motivo: o.motivo || "" }); });
        DS = new Map(); ds.forEach((d) => { if (!d.nf) return; const k = chNF(d.nf), a = DS.get(k) || { prod: [], vol: 0 }; if (d.descricao && !a.prod.includes(d.descricao)) a.prod.push(d.descricao); a.vol += Number(d.qtde) || 0; DS.set(k, a); });
        ACU = null;   // feriados chegaram: refaz o índice de dias úteis
      }
  }
  const RECESSO = ["2026-12-30", "2027-01-04"];   // Brenda 29/12
  let LR = null;   // Brenda 29/12: só pedidos SEM nenhum retorno da transportadora pelo link (link_respostas)
  let SCE = null;   // etapa do Scallia por pedido (app.js); Brenda 29/12: drop em Transferência no Scallia não é crítico
  function calcular(B) {
      const h = hojeISO(), FIM = /^(ENTREGUE|CANCELAD|DEVOLVID|EXTRAVI|SINISTR)/;
      // Brenda 28/12: Despachado / Falha ao criar / Pré-lista só contam no dropshipping (nas outras origens ficam de fora)
      const SEM_TP = /^(DESPACHADO|FALHA AO CRIAR|PRE.?LISTA)/;
      L = B.filter((p) => !(LR && LR.has(p.pedido)) && !p.entregue_ip && !FIM.test(norm(p.status_intelipost)) && (norm(p.origem).includes("DROP") || !SEM_TP.test(norm(p.status_intelipost)))).map((p) => {
        const x = p.extra || {}, et = etapaDe(p), prom = p.prev_original || p.prev_atual || null;
        const fat = x.faturamento ? String(x.faturamento).slice(0, 10) : null, exp = p.data_expedicao ? String(p.data_expedicao).slice(0, 10) : null, cri = p.data_criacao ? String(p.data_criacao).slice(0, 10) : null;
        const prazoInf = Number(x.prazo_transp) > 0 ? Number(x.prazo_transp) : null;
        const prazoT = prazoInf || (prom && (exp || fat || cri) ? Math.max(1, du(exp || fat || cri, prom)) : 5);
        const oc = OC.get(chNF(p.nf)) || null, pausa = oc && oc.desde ? Math.max(0, du(oc.desde, h)) : 0;
        const usados = exp ? Math.max(0, du(exp, h) - pausa) : 0;
        let faltam, como;
        let base0 = h;
        if (et === "exp") { if (ehMatriz(p.nf)) { base0 = somaCorr(h, 5); faltam = prazoT; como = `matriz: 5 dias corridos para expedir + ${prazoT} d.u. da transportadora`; }
          else { faltam = 6 + prazoT; como = `filial: 6 d.u. para expedir + ${prazoT} d.u. da transportadora`; } }
        else if (et === "col") { faltam = 1 + prazoT; como = `1 d.u. para coletar + ${prazoT} d.u. da transportadora`; }
        else if (et === "tr") { const r = prazoT - usados; faltam = r > 0 ? r : 2; como = r > 0 ? `prazo ${prazoT} d.u. − ${usados} já usados${pausa ? ` (sem os ${pausa} d.u. da ocorrência)` : ""}` : `prazo da transportadora já estourado (${usados} de ${prazoT} d.u.): +2 d.u.`; }
        else if (et === "ins") { faltam = 3; como = "insucesso: 3 d.u. para nova tentativa"; }
        else if (et === "ag") { faltam = 3; como = "agendamento: 3 d.u."; }
        else if (ehInterior(p)) { faltam = 7; como = "saiu para entrega no interior: até 7 d.u."; }
        else { faltam = 1; como = "saiu para entrega (capital): 1 d.u."; }
        let sug = soma(base0, Math.max(1, faltam));
        // Brenda 29/12: sugestão que cai entre 30/12 e 04/01 (fim de ano) vai para o 1º dia útil depois de 04/01
        if (sug >= RECESSO[0] && sug <= RECESSO[1]) { sug = soma(RECESSO[1], 1); como += " · caiu no fim de ano (30/12 a 04/01): passei para depois de 04/01"; }
        const dif = prom ? du(prom, sug) : null;
        const drop = norm(p.origem).includes("DROP"), desp = /^DESPACHADO/.test(norm(p.status_intelipost)), desde = exp || fat || cri, duDesp = desp && desde ? du(desde, h) : 0;
        const ds = DS.get(chNF(p.nf)) || null;
        const scTransf = drop && desp && duDesp > 20 && SCE ? /^TRANSFER/.test(norm(SCE(p) || "")) : false;
        return { p, pedido: p.pedido, nf: p.nf, transp: transpK(p.transportadora), uf: p.uf || "", cidade: p.cidade || "", micro: p.micro_status || p.status_intelipost || "", et,
          cri, fat, exp, prom, prazoT, prazoInf: !!prazoInf, usados, pausa, oc, faltam, como, sug, dif, atrasado: !!(prom && prom < h), nova: (p._t && p._t.nova_data) || null,
          crit: drop && desp && duDesp > 20 && !scTransf, scTransf, duDesp, desde, forn: x.fornecedor || "", sku: x.sku || "", prod: ds ? ds.prod.join(" + ") : "", vol: ds && ds.vol ? ds.vol : null, promob: x.promob || "" };
      });
      carregado = true;
      const opts = (id, vals, t) => { const v = $(id).value; $(id).innerHTML = `<option value="">${t}</option>` + [...new Set(vals.filter(Boolean))].sort((a, z) => a.localeCompare(z)).map((x) => `<option${x === v ? " selected" : ""}>${esc(x)}</option>`).join(""); };
      opts("sug-transp", L.map((x) => x.transp), "Todas");
      calcEm = Date.now();
      $("sug-info").innerHTML = `${fmt(L.length)} pedidos em aberto ${LR ? "<b>sem nenhum retorno da transportadora pelo link</b>" : "(ainda conferindo os retornos do link…)"} · calculado às ${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })} em dias úteis (sem sábado, domingo e feriados nacionais).`;
      desenhar();
  }

  const CARDS = [
    ["todos", "Todos em aberto", () => true, ""],
    ["vai", "⚠ Sugestão depois do prometido", (x) => !x.atrasado && x.dif > 0, "laranja"],
    ["atr", "🔴 Já atrasados", (x) => x.atrasado, "vermelho"],
    ["oc", "⏸ Com ocorrência em andamento", (x) => !!x.oc, "roxo"],
    ["crit", "🚨 Drop despachado +20 dias úteis", (x) => x.crit, "vermelho critico"]];
  const passa = (x) => { const q = norm($("sug-busca").value), t = $("sug-transp").value, e = $("sug-etapa").value;
    if (t && x.transp !== t) return false; if (e && x.et !== e) return false;
    if (q && ![x.nf, x.pedido, x.promob].some((v) => norm(v).includes(q))) return false; return true; };
  const lista = () => { const f = (CARDS.find((c) => c[0] === card) || CARDS[0])[2]; return L.filter(passa).filter(f).sort((a, b) => card === "crit" ? b.duDesp - a.duDesp : (b.dif ?? -99) - (a.dif ?? -99)); };
  const etNome = (k) => (ETAPAS.find((e) => e[0] === k) || [, k])[1];

  // Brenda 28/12: já prevenir o "essa NF não está conosco" (pedir conferência física, romaneio e confirmação por escrito)
  const CHECK = `Mesmo que a NF não apareça no sistema de vocês, pedimos que verifiquem:\n1. Fisicamente no piso/armazém (carga parada sem documentação, sem CT-e ou com etiqueta danificada), procurando pela NF e pelo produto;\n2. Nos romaneios/manifestos de coleta dos últimos dias;\n\n`;
  const prodTxt = (x) => x.prod || (x.sku ? "SKU " + x.sku : "não informado na base");
  function msgCrit(x) {   // Brenda 28/12: sem data de despacho e SEM fornecedor (não vai para a transportadora); tom de pedido de ajuda
    return `Olá, equipe ${x.transp}! 😊\n\nPrecisamos da sua ajuda para localizar este pedido, que está sem movimentação há bastante tempo:\n\n`
      + `• NF: ${x.nf || "—"}\n• Pedido: ${x.promob || x.pedido}\n• Produto: ${prodTxt(x)}${x.vol ? `\n• Volumes: ${x.vol}` : ""}\n• Destino: ${[x.cidade, x.uf].filter(Boolean).join(" / ") || "—"}\n\n`
      + `${CHECK}Vocês conseguem nos retornar hoje com a localização e a previsão de entrega? Obrigado! 🙏`;
  }

  function desenhar() {
    if (!carregado) return;
    const F = L.filter(passa);
    $("sug-cards").innerHTML = CARDS.map(([k, nome, f, cls]) => `<button class="kpi ${cls}${card === k ? " ativa" : ""}" data-sug="${k}"><span class="kpi-rot">${nome}</span><b class="kpi-num">${fmt(F.filter(f).length)}</b></button>`).join("");
    const V = lista(), crit = card === "crit";
    $("sug-tit").textContent = `${(CARDS.find((c) => c[0] === card) || CARDS[0])[1]} (${fmt(V.length)})`;
    $("sug-crit-aviso").hidden = !crit;
    { const nT = L.filter((x) => x.scTransf).length, el = $("sug-crit-scallia"); if (el) el.textContent = nT ? ` Fora desta lista: ${nT} pedido${nT > 1 ? "s" : ""} em Transferência no Scallia.` : SCE ? "" : " (avisos do Scallia ainda carregando…)"; }
    $("sug-tps").hidden = !crit;
    if (crit) { const G = gruposCrit();
      $("sug-tps").innerHTML = `<h3>📣 Cobrança em massa por transportadora</h3><div class="tabela-wrap"><table class="tabela-pedidos sug-tps-tab"><thead><tr><th>Transportadora</th><th class="num">Pedidos</th><th class="num">Mais antigo (d.u.)</th><th>Cobrar</th></tr></thead><tbody>`
        + G.map(([t, X]) => `<tr><td><b>${esc(t)}</b></td><td class="num">${fmt(X.length)}</td><td class="num">${Math.max(...X.map((x) => x.duDesp))}</td>
          <td><button class="btn mini" data-tp-msg="${esc(t)}">⧉ Mensagem</button> <button class="btn mini contorno" data-tp-xl="${esc(t)}">⬇ Planilha</button></td></tr>`).join("")
        + `</tbody><tfoot><tr><td><b>Total</b></td><td class="num"><b>${fmt(G.reduce((a, [, X]) => a + X.length, 0))}</b></td><td></td><td><button class="btn mini contorno" data-tp-xl-todos="1">⬇ Planilha com todas</button></td></tr></tfoot></table></div>
        <h3>Pedidos</h3>`; }
    $("sug-head").innerHTML = crit
      ? `<tr><th>NF / pedido</th><th>Transportadora</th><th>Despachado desde</th><th class="num">Dias úteis</th><th>Produto</th><th>Fornecedor</th><th class="num">Volumes</th><th>Destino</th><th></th></tr>`
      : `<tr><th>NF / pedido</th><th>Transportadora</th><th>Etapa (micro status)</th><th>Criação</th><th>Faturamento</th><th>Expedição</th><th>Prometido</th><th class="num" title="Prazo da transportadora em dias úteis (Intelipost; sem ele, expedição → prometido)">Prazo TP</th><th>Como calculei</th><th>Nova data sugerida</th><th class="num" title="Dias úteis da sugestão em relação ao prometido">vs prometido</th></tr>`;
    const MAX = 500;
    $("sug-linhas").innerHTML = V.slice(0, MAX).map((x) => crit
      ? `<tr><td><b>${esc(x.nf)}</b><div class="s">${esc(x.promob || x.pedido)}</div></td><td>${esc(x.transp)}</td><td>${br(x.desde)}</td><td class="num"><b>${x.duDesp}</b></td>
          <td>${esc(x.prod || (x.sku ? "SKU " + x.sku : "—"))}</td><td>${esc(x.forn || "—")}</td><td class="num">${x.vol || "—"}</td><td>${esc([x.cidade, x.uf].filter(Boolean).join(" / "))}</td>
          <td><button class="btn mini" data-sug-msg="${esc(x.pedido)}" title="Copiar a mensagem para a transportadora">⧉ Mensagem</button></td></tr>`
      : `<tr${x.oc ? ' class="sug-oc"' : ""}><td><b>${esc(x.nf)}</b><div class="s">${esc(x.pedido)}</div></td><td>${esc(x.transp)}</td><td>${esc(etNome(x.et))}<div class="s">${esc(x.micro)}</div></td>
          <td>${br(x.cri)}</td><td>${br(x.fat)}</td><td>${br(x.exp)}</td><td>${br(x.prom)}${x.nova ? `<div class="s">nova data ${br(x.nova)}</div>` : ""}</td><td class="num">${x.prazoT}${x.prazoInf ? "" : '<div class="s">estimado</div>'}</td>
          <td class="s">${esc(x.como)}${x.oc ? `<div class="sug-pausa">⏸ ocorrência em andamento${x.oc.desde ? " desde " + br(x.oc.desde) : ""}${x.oc.motivo ? " · " + esc(x.oc.motivo) : ""}: ${x.pausa} d.u. não contados</div>` : ""}</td>
          <td><b>${br(x.sug)}</b></td><td class="num ${x.dif > 0 ? "ruim" : ""}">${x.dif == null ? "—" : (x.dif > 0 ? "+" : "") + x.dif}</td></tr>`).join("")
      || `<tr><td colspan="11" class="vazio">Nenhum pedido aqui.</td></tr>`;
    $("sug-mais").textContent = V.length > MAX ? `Mostrando ${MAX} de ${fmt(V.length)}. Use os filtros ou baixe o Excel para ver todos.` : "";
  }

  $("sug-cards").addEventListener("click", (e) => { const b = e.target.closest("[data-sug]"); if (!b) return; card = b.dataset.sug; desenhar(); });
  ["sug-transp", "sug-etapa"].forEach((id) => $(id).addEventListener("change", desenhar));
  let esp; $("sug-busca").addEventListener("input", () => { clearTimeout(esp); esp = setTimeout(desenhar, 200); });
  $("sug-linhas").addEventListener("click", (e) => { const b = e.target.closest("[data-sug-msg]"); if (!b) return; const x = L.find((y) => y.pedido === b.dataset.sugMsg); if (x) copiar(msgCrit(x)); });
  const msgTp = (t, X) => `Olá, equipe ${t}! 😊\n\nPrecisamos da sua ajuda para localizar ${X.length === 1 ? "este pedido, que está" : `estes ${X.length} pedidos, que estão`} sem movimentação há bastante tempo:\n\n`
    + X.map((x) => `• NF ${x.nf} · pedido ${x.promob || x.pedido} · produto: ${prodTxt(x)}${x.vol ? ` · volumes: ${x.vol}` : ""} · destino: ${[x.cidade, x.uf].filter(Boolean).join("/")}`).join("\n")
    + `\n\n${CHECK.replace("a NF não apareça", X.length === 1 ? "a NF não apareça" : "as NFs não apareçam").replace("Se a carga realmente", X.length === 1 ? "Se a carga realmente" : "Se alguma carga realmente").replace("procurando pela NF e pelo produto", X.length === 1 ? "procurando pela NF e pelo produto" : "procurando pelas NFs e pelos produtos").replace("o pedido consta como despachado", X.length === 1 ? "o pedido consta como despachado" : "os pedidos constam como despachados")}Vocês conseguem nos retornar hoje com a localização e a previsão de entrega de cada um? ${X.length > 5 ? "Segue também a planilha com a lista. " : ""}Obrigado! 🙏`;
  const gruposCrit = () => { const G = new Map(); lista().filter((x) => x.crit).forEach((x) => G.set(x.transp, (G.get(x.transp) || []).concat(x))); return [...G].sort((a, b) => b[1].length - a[1].length); };
  const xlCrit = (X, nome) => {
    const rows = [["NF", "Pedido", "Produto", "Volumes", "Cidade", "UF", "Dias úteis em Despachado"]].concat(X.map((x) => [x.nf, x.promob || x.pedido, prodTxt(x), x.vol || "", x.cidade, x.uf, x.duDesp]));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Localizar pedidos");
    XLSX.writeFile(wb, `Localizar pedidos ${nome} ${hojeISO().split("-").reverse().join("-")}.xlsx`.replace(/[\\/:*?"<>|]/g, "-"));
  };
  $("sug-msg-tp").addEventListener("click", () => { const G = gruposCrit(); if (!G.length) return toast("Nenhum pedido crítico com esses filtros.", true); copiar(G.map(([t, X]) => msgTp(t, X)).join("\n\n――――――――――\n\n")); });
  // Brenda 28/12: cobrança em massa, uma linha por transportadora (mensagem + planilha só dela)
  $("sug-tps").addEventListener("click", (e) => {
    const m = e.target.closest("[data-tp-msg]"), x = e.target.closest("[data-tp-xl]"), G = gruposCrit();
    if (m) { const g = G.find(([t]) => t === m.dataset.tpMsg); if (g) copiar(msgTp(g[0], g[1])); }
    if (x) { const g = G.find(([t]) => t === x.dataset.tpXl); if (g) xlCrit(g[1], g[0]); }
    if (e.target.closest("[data-tp-xl-todos]")) xlCrit(G.flatMap(([t, X]) => X), "todas as transportadoras");
  });
  $("sug-ret").addEventListener("click", () => {   // Brenda 29/12: subir as sugestões em massa pelo Enviar retornos do Preventivo
      const V = lista().filter((x) => x.sug); if (!V.length) return alert("Nenhum pedido com sugestão nesta lista.");
      const D = (s) => { const [a, m, d] = s.split("-").map(Number); return new Date(a, m - 1, d); };
      const aoa = [["Pedido Intelipost", "NF", "Transportadora", "Nova Data", "Observação"]].concat(V.map((x) => [x.pedido, x.nf, x.transp, D(x.sug), ""]));
      const ws = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true }); for (let r = 1; r < aoa.length; r++) { const c = ws["D" + (r + 1)]; if (c) c.z = "dd/mm/yyyy"; }
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Retornos"); XLSX.writeFile(wb, `retornos_sugestao_${V.length}_pedidos.xlsx`);
      alert(`${V.length} pedidos na planilha, com a nova data sugerida.\n\nConfira, apague as linhas que não quiser e suba em Preventivo › Enviar retornos. A observação fica em branco: a que já existe não é apagada.`);
    });
    $("sug-xl").addEventListener("click", () => {
    const V = lista();
    const rows = [["NF", "Pedido", "Pedido Promob", "Transportadora", "Etapa", "Micro status", "Criação", "Faturamento", "Expedição", "Prometido", "Nova data (E-loggia)", "Prazo TP (d.u.)", "D.u. usados", "Ocorrência em andamento desde", "D.u. não contados (ocorrência)", "Como calculei", "Nova data sugerida", "vs prometido (d.u.)", "Drop despachado +20 d.u.", "Despachado desde", "Produto", "Fornecedor", "Volumes", "Cidade", "UF"]]
      .concat(V.map((x) => [x.nf, x.pedido, x.promob, x.transp, etNome(x.et), x.micro, br(x.cri), br(x.fat), br(x.exp), br(x.prom), br(x.nova), x.prazoT, x.usados, x.oc ? br(x.oc.desde) : "", x.pausa || "", x.como, br(x.sug), x.dif ?? "", x.crit ? "SIM" : "", x.crit ? br(x.desde) : "", x.prod || (x.sku ? "SKU " + x.sku : ""), x.forn, x.vol || "", x.cidade, x.uf]));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), "Sugestão de data");
    XLSX.writeFile(wb, `Sugestao de nova data ${hojeISO().split("-").reverse().join("-")}.xlsx`);
  });
  // botão no Preventivo / voltar
  $("btn-pv-sug").addEventListener("click", () => { const b = document.querySelector('.menu-item[data-pagina="sugdata"]'); if (b) b.click(); });
  $("sug-voltar").addEventListener("click", () => { const p = document.querySelector('.menu-item[data-pagina="preventivo"]'); if (p) p.click(); });
  new MutationObserver(() => { if (!$("pagina-sugdata").hidden && !carregando) carregar(); }).observe($("pagina-sugdata"), { attributes: true, attributeFilter: ["hidden"] });
  window.__sugTeste = { du, soma, etapaDe, setFer: (s) => (FER = s) };
})();
