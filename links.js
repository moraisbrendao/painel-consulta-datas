// Preventivo · Links das transportadoras (Brenda 26/11): um link fixo por transportadora (retorno.html#t=TOKEN), sem login,
// onde ela vê só os pedidos dela sem retorno e informa a nova data + motivo. A resposta cai direto nas tratativas (fonte 'link').
// O token só aparece uma vez, na hora de gerar; o banco guarda só o hash (parte 82).
(function () {
  const $ = (id) => document.getElementById(id);
  if (!$("lk-box")) return;
  const sb = () => window.__sb;
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => Number(n || 0).toLocaleString("pt-BR");
  const quando = (ts) => (ts ? new Date(ts).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", " às") : "—");
  const hojeISO = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const amanha = () => { const d = new Date(hojeISO() + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
  const toast = (msg, erro) => { const t = $("toast"); if (!t) return; t.textContent = msg; t.classList.toggle("erro", !!erro); t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), erro ? 6000 : 3500); };
  // VM Transportes e Tempo Justo são a mesma (regra da Brenda): um link só para as duas
  const grupo = (t) => (/tempo\s*justo|^\s*vm\b|vm transportes/i.test(t || "") ? "VM Transportes / Tempo Justo" : (t || "").trim());
  let links = [], ok = true, novo = null;
  const transpTopo = () => new Set((window.__transpSel ? window.__transpSel() : []).map(grupo));
  const passaT = (nome) => { const S = transpTopo(); return !S.size || S.has(nome); };

  const base = () => (window.__basePainel ? window.__basePainel(false) : []) || [];
  // Brenda 14/12: tirar do link/Onde agir tudo que já foi entregue ou cancelado: além do status da base, confere o "Enviar Intelipost" mais recente
  // (intelipost_fechados), a Conferência SSW (entregue) e o micro status
  const FIM_RX = /^(entregue|cancelad)|entrega realizada|cancelad|devolvid/i;
  let fimSet = new Set(), fimEm = 0, fimN = 0;
  const fim = (p) => !!p && (p.entregue_ip || fimSet.has(p.pedido) || FIM_RX.test(String(p.status_intelipost || "")) || FIM_RX.test(String(p.micro_status || "")));
  async function carregarFim(peds) { if (!sb() || (Date.now() - fimEm < 300000 && peds.length === fimN)) return; fimEm = Date.now(); fimN = peds.length;
    const novo = new Set();
    try { for (let i = 0; i < peds.length; i += 300) { const parte = peds.slice(i, i + 300);
        const [f, c] = await Promise.all([sb().from("intelipost_fechados").select("pedido").in("pedido", parte), sb().from("conferencia_ssw").select("pedido").eq("situacao", "entregue").in("pedido", parte)]);
        (f.data || []).forEach((r) => novo.add(r.pedido)); (c.data || []).forEach((r) => novo.add(r.pedido)); }
      const mudou = novo.size !== fimSet.size || [...novo].some((p) => !fimSet.has(p)); fimSet = novo;
      if (mudou) { lkaAss = ""; try { desenharAgir(); } catch (_) {} try { window.dispatchEvent(new Event("links:fim")); } catch (_) {} } } catch (_) {} }
  // mesma regra da função link_pendentes: já expedido, sem nova data válida, atrasado / vence até amanhã / nova data vencida
  function pendentes(nomes) {
    const S = new Set(nomes), h = hojeISO(), am = amanha();
    return base().filter((p) => {
      if (!S.has(p.transportadora) || fim(p) || !p.data_expedicao) return false;
      const t = p._t || {}, nova = t.nova_data || null, prom = p.prev_original || p.prev_atual || null;
      if (nova && nova >= h) return false;
      return (prom && prom <= am) || /^vencido/i.test(p.range_atrasos || "") || (nova && nova < h);
    }).length;
  }

  async function carregar() {
    const r = await sb().from("transp_links").select("id,nome,transportadoras,ativo,criado_por,criado_em,ultimo_acesso,acessos,ultima_resposta,respostas").order("nome");
    if (r.error) { ok = false; links = []; } else { ok = true; links = r.data || []; }
    desenhar();
    carregarKpi();
  }

  // quadro dos links minimizável (Brenda 27/11); lembra a escolha neste navegador
  const MIN_K = "painel.lkMin";
  const minimizado = () => { try { return localStorage.getItem(MIN_K) !== "0"; } catch (e) { return true; } };
  function aplicaMin() { const m = minimizado(); $("lk-tab").hidden = m; $("lk-min").textContent = m ? "▸ Mostrar links" : "▾ Minimizar"; }
  function desenhar() {
    aplicaMin();
    if (!ok) { $("lk-info").textContent = "Para usar os links, rode a parte 82 no Supabase."; $("lk-linhas").innerHTML = ""; return; }
    const ativos = links.filter((l) => l.ativo);
    $("lk-info").textContent = ativos.length ? `${fmt(ativos.length)} link(s) ativo(s). A transportadora abre o link, vê só os pedidos dela sem retorno e informa a nova data e o motivo; a resposta cai na hora aqui no Preventivo.`
      : "Nenhum link ainda. Escolha a transportadora e clique em Gerar link.";
    // transportadoras da base (agrupando VM/Tempo Justo)
    const g = new Map(); base().forEach((p) => { if (!p.transportadora) return; const k = grupo(p.transportadora); if (!g.has(k)) g.set(k, new Set()); g.get(k).add(p.transportadora); });
    const sel = $("lk-transp"), atual = sel.value;
    sel.innerHTML = `<option value="">Escolha a transportadora…</option>` + [...g.keys()].sort((a, b) => a.localeCompare(b, "pt-BR")).map((k) => `<option value="${esc(k)}">${esc(k)}</option>`).join("");
    sel.value = atual; lkGrupos = g;
    $("lk-linhas").innerHTML = ativos.filter((l) => passaT(l.nome)).map((l) => `<tr>
        <td><b>${esc(l.nome)}</b>${l.transportadoras.length > 1 ? `<div class="s">${esc(l.transportadoras.join(" · "))}</div>` : ""}</td>
        <td class="num">${fmt(pendentes(l.transportadoras))}</td>
        <td>${quando(l.ultimo_acesso)}<div class="s">${fmt(l.acessos)} acesso(s)</div></td>
        <td>${quando(l.ultima_resposta)}<div class="s">${fmt(l.respostas)} pedido(s) respondido(s)</div></td>
        <td class="s">${quando(l.criado_em)}${l.criado_por ? "<br>" + esc(String(l.criado_por).split("@")[0]) : ""}</td>
        <td><button class="btn mini contorno" data-lk-novo="${esc(l.nome)}" title="Gera outro link e desativa este (use se o link vazou ou se perdeu)">↻ Novo link</button>
            <button class="btn mini contorno" data-lk-off="${l.id}" title="O link para de funcionar">Desativar</button></td></tr>`).join("")
      || `<tr><td colspan="6" class="vazio">Nenhum link ativo.</td></tr>`;
    $("lk-novo").hidden = !novo;
    if (novo) {
      $("lk-novo-nome").textContent = novo.nome; $("lk-url").value = novo.url;
      $("lk-msg").value = `Olá, equipe ${novo.nome}! Este é o link fixo da Multimóveis para informar a nova data de entrega dos nossos pedidos em atraso:\n${novo.url}\n\nÉ só abrir (não precisa de login), colocar a nova data e escolher o motivo (salva sozinho). A lista se atualiza sozinha todo dia e mostra só os pedidos que ainda estão sem data. Obrigado!`;
    }
  }
  let lkGrupos = new Map();

  async function gerar(nomeGrupo) {
    const nomes = [...(lkGrupos.get(nomeGrupo) || [])];
    if (!nomes.length) return toast("Escolha a transportadora.", true);
    const b = new Uint8Array(24); crypto.getRandomValues(b);
    const token = btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))].map((x) => x.toString(16).padStart(2, "0")).join("");
    const antigos = links.filter((l) => l.ativo && l.nome === nomeGrupo).map((l) => l.id);
    if (antigos.length) { const r0 = await sb().from("transp_links").update({ ativo: false }).in("id", antigos); if (r0.error) return toast("Não consegui desativar o link antigo: " + r0.error.message, true); }
    const r = await sb().from("transp_links").insert({ nome: nomeGrupo, transportadoras: nomes, token_hash: hash });
    if (r.error) return toast("Não consegui gerar o link: " + r.error.message, true);
    const url = new URL("retorno.html", location.href.split("#")[0]).href + "#t=" + token;
    novo = { nome: nomeGrupo, url };
    toast(antigos.length ? "Link novo gerado (o antigo parou de funcionar)." : "Link gerado.");
    await carregar();
  }

  const copiar = (txt) => (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => toast("Copiado."), () => toast("Selecione e copie com Ctrl+C.", true));
  $("lk-gerar").addEventListener("click", () => gerar($("lk-transp").value));
  // parte 139 (Brenda 28/12): registro de quem informou "já foi entregue" (transportadora pelo link ou Logística pelo 🙈)
  $("lk-ocultos-xl").addEventListener("click", async () => {
    const { data, error } = await sb().from("link_ocultos").select("*").order("em", { ascending: false }).limit(5000);
    if (error) return toast(/link_ocultos|does not exist|schema cache|column/i.test(error.message || "") ? "Rode as partes 138 e 139 no Supabase primeiro." : "Não consegui: " + error.message, true);
    if (!data.length) return toast("Nenhuma NF tirada do link ainda.");
    const dh = (v) => (v ? new Date(v).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "");
    const aoa = [["NF", "Pedido", "Transportadora", "Quem informou", "Origem", "Data da entrega informada", "Informado em", "Motivo"]]
      .concat(data.map((r) => [r.nf, r.pedido || "", r.transportadora || "", r.informante || r.por || "", r.origem === "transportadora" ? "Transportadora (link)" : "Logística (painel)",
        r.data_entrega ? r.data_entrega.split("-").reverse().join("/") : "", dh(r.em), r.motivo || ""]));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), "Entregues informados");
    XLSX.writeFile(wb, `link_entregues_informados_${new Date().toISOString().slice(0, 10)}.xlsx`);
  });
  // parte 138 (Brenda 28/12): tirar NFs do link à mão (ex.: já entregues). Para voltar, digite a NF de novo com "voltar" na frente.
  // parte 142 (Brenda 29/12): canais que as transportadoras devem priorizar ao máximo (card ⭐ e aviso no link, pedidos no topo)
  $("lk-prio").addEventListener("click", async () => {
    const r = await sb().from("link_canais_prio").select("canal").order("criado_em");
    if (r.error) return alert(/relation|does not exist|schema cache/i.test(r.error.message) ? "Rode a parte 142 do SQL no Supabase primeiro." : "Não consegui ler: " + r.error.message);
    const atual = (r.data || []).map((x) => x.canal);
    const txt = prompt("Canais que as transportadoras devem PRIORIZAR AO MÁXIMO no link (separe por vírgula; deixe vazio para tirar a prioridade).\nBasta parte do nome: \"Madeira\" pega MadeiraMadeira.", atual.join(", "));
    if (txt === null) return;
    const novos = [...new Set(txt.split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean))];
    const sai = atual.filter((c) => !novos.includes(c)), entra = novos.filter((c) => !atual.includes(c));
    if (sai.length) { const d = await sb().from("link_canais_prio").delete().in("canal", sai); if (d.error) return alert("Não consegui salvar: " + d.error.message); }
    if (entra.length) { const i = await sb().from("link_canais_prio").insert(entra.map((canal) => ({ canal }))); if (i.error) return alert("Não consegui salvar: " + i.error.message); }
    $("lk-prio").textContent = `⭐ Canais prioritários${novos.length ? " (" + novos.length + ")" : ""}`;
    alert(novos.length ? `Pronto! No link, os pedidos de ${novos.join(", ")} aparecem primeiro, com aviso e card ⭐.` : "Pronto! Nenhum canal com prioridade no link.");
  });
  $("lk-ocultar").addEventListener("click", async () => {
    const t = prompt("NF(s) para TIRAR do link (NF-série, várias separadas por espaço ou vírgula).\nPara VOLTAR uma NF ao link, escreva: voltar 12345-34", "");
    if (!t || !t.trim()) return;
    const voltar = /^\s*voltar\b/i.test(t), nfs = t.replace(/^\s*voltar\b/i, "").split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
    if (!nfs.length) return;
    // igual a public.chave_nf: cada parte sem ".0" no fim e sem zeros à esquerda
    const ch = (v) => String(v).trim().split("-").map((p) => p.trim().replace(/\.0+$/, "").replace(/^0+(?=\d)/, "")).join("-");
    try {
      const chaves = nfs.map(ch);
      const r = voltar ? await sb().from("link_ocultos").delete().in("k", chaves)
        : await sb().from("link_ocultos").upsert(nfs.map((nf, i) => ({ k: chaves[i], nf, motivo: "Tirada do link à mão" })), { onConflict: "k" });
      if (r.error) throw r.error;
      toast(voltar ? `${nfs.length} NF(s) voltaram para o link.` : `${nfs.length} NF(s) tiradas do link das transportadoras.`);
    } catch (e) { toast(/link_ocultos|does not exist|schema cache/i.test(e.message || "") ? "Rode a parte 138 no Supabase primeiro." : "Não consegui: " + (e.message || e), true); }
  });
  $("lk-min").addEventListener("click", () => { try { localStorage.setItem(MIN_K, minimizado() ? "0" : "1"); } catch (e) {} aplicaMin(); });
  $("lk-copiar-url").addEventListener("click", () => copiar($("lk-url").value));
  $("lk-copiar-msg").addEventListener("click", () => copiar($("lk-msg").value));
  $("lk-fechar").addEventListener("click", () => { novo = null; desenhar(); });
  $("lk-box").addEventListener("click", async (e) => {
    const n = e.target.closest("[data-lk-novo]"); if (n) { if (confirm(`Gerar um link novo para ${n.dataset.lkNovo}? O link atual para de funcionar e você precisa mandar o novo para eles.`)) gerar(n.dataset.lkNovo); return; }
    const o = e.target.closest("[data-lk-off]"); if (o) {
      if (!confirm("Desativar este link? A transportadora não consegue mais abrir.")) return;
      const r = await sb().from("transp_links").update({ ativo: false }).eq("id", +o.dataset.lkOff);
      if (r.error) return toast(r.error.message, true); toast("Link desativado."); carregar();
    }
  });

  // ===== KPIs dos links (Brenda 26/11, parte 86): acessos, pedidos atualizados, motivos e promessas cumpridas =====
  let kd = null, kOk = true, kLin = [];
  const dia = (ts) => new Date(ts).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const br = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "—");
  const pct = (a, b) => (b ? Math.round((100 * a) / b) + "%" : "—");
  const horas = (h) => (h == null ? "—" : h < 1 ? "<1 h" : h < 48 ? Math.round(h) + " h" : Math.round(h / 24) + " dias");
  const mediana = (a) => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
  function situacao(r, hoje) {
    if (r.cancelado) return "Cancelado";
    if (r.entregue) return r.data_entrega ? (r.data_entrega <= r.nova_data ? "Cumpriu" : "Atrasou após a nova data") : "Entregue (sem data)";
    if (!r.na_base) return "Fora da base";
    return r.nova_data < hoje ? "Atrasou após a nova data" : "No prazo";
  }
  let kErro = "";
  async function carregarKpi() {
    let r = await sb().rpc("link_kpis", { p_dias: +$("lkk-dias").value });
    // Brenda 28/12: banco ocupado (timeout) não é "falta rodar SQL": tenta de novo e, se ainda falhar, com 7 dias
    if (r.error && /timeout|canceling statement|fetch|network/i.test(r.error.message || "")) { r = await sb().rpc("link_kpis", { p_dias: +$("lkk-dias").value });
      if (r.error && +$("lkk-dias").value > 7) { $("lkk-dias").value = "7"; r = await sb().rpc("link_kpis", { p_dias: 7 }); } }
    kErro = r.error ? r.error.message || String(r.error) : "";
    if (r.error) { kOk = false; kd = null; } else { kOk = true; kd = r.data;
      // parte 112: acessos feitos por alguém logado no painel (Multimóveis) não contam como da transportadora
      try { const de = new Date(Date.now() - (+$("lkk-dias").value) * 864e5).toISOString();
        const i = await sb().from("link_acessos").select("nome,em").eq("interno", true).gte("em", de).limit(5000);
        if (!i.error) { const S = new Set((i.data || []).map((a) => a.nome + "|" + Date.parse(a.em))); kd.internos = S.size; kd.acessos = kd.acessos.filter((a) => !S.has(a.nome + "|" + Date.parse(a.em))); } } catch (_) {} }
    desenharKpi();
  }
  function calcular() {
    const hoje = kd.hoje, porNome = new Map();
    const G = (n) => { if (!porNome.has(n)) porNome.set(n, { nome: n, acessos: 0, dias: new Set(), vistos: new Map(), resp: new Map(), motivos: new Map() }); return porNome.get(n); };
    links.filter((l) => l.ativo).forEach((l) => G(l.nome));
    kd.acessos.forEach((a) => { const g = G(a.nome); g.acessos++; g.dias.add(dia(a.em)); (a.pedidos || []).forEach((p) => { if (!g.vistos.has(p)) g.vistos.set(p, a.em); }); });
    kd.respostas.forEach((r) => { const g = G(r.nome); if (!g.resp.has(r.pedido)) g.resp.set(r.pedido, []); g.resp.get(r.pedido).push(r); g.motivos.set(r.motivo || "—", (g.motivos.get(r.motivo || "—") || 0) + 1); });
    const baseMap = new Map(base().map((p) => [p.pedido, p]));
    return [...porNome.values()].map((g) => {
      const ult = [...g.resp.values()].map((a) => ({ ...a[a.length - 1], datas: new Set(a.map((x) => x.nova_data)).size, respostas: a.length, primeira: a[0].em }));
      ult.forEach((r) => (r.sit = situacao(r, hoje)));
      const tempos = ult.filter((r) => g.vistos.has(r.pedido) && g.vistos.get(r.pedido) <= r.primeira).map((r) => (Date.parse(r.primeira) - Date.parse(g.vistos.get(r.pedido))) / 36e5);
      const semRet = [...g.vistos.keys()].filter((p) => !g.resp.has(p)).map((p) => { const b = baseMap.get(p) || {}; return { pedido: p, nf: b.nf, transportadora: b.transportadora, cidade: b.cidade, uf: b.uf, prometido: b.prev_original || b.prev_atual, micro: b.micro_status, sit: b.pedido ? "Sem retorno" : "Sem retorno (já saiu da lista em aberto)", primeira: g.vistos.get(p) }; });
      const de = (s) => ult.filter((r) => r.sit === s);
      const emp = ult.filter((r) => r.prometido && r.nova_data).map((r) => (Date.parse(r.nova_data) - Date.parse(r.prometido)) / 864e5);
      const mot = [...g.motivos.entries()].sort((a, b) => b[1] - a[1]);
      const hojeL = [...g.resp.values()].filter((a) => a.some((r) => dia(r.em) === hoje)).map((a) => { const r = a.filter((y) => dia(y.em) === hoje).pop(); return { ...r, sit: situacao(r, hoje) }; });
      return { nome: g.nome, hojeL, acessos: g.acessos, dias: g.dias.size, vistos: g.vistos.size, ult, semRet, tempo: mediana(tempos),
        cumpriu: de("Cumpriu"), atrasou: de("Atrasou após a nova data"), prazo: de("No prazo"), remarcou: ult.filter((r) => r.datas > 1),
        emp: emp.length ? emp.reduce((a, b) => a + b, 0) / emp.length : null, motivo: mot[0] ? `${mot[0][0]} (${mot[0][1]})` : "—", motivos: g.motivos,
        ultimo: kd.acessos.filter((a) => a.nome === g.nome).map((a) => a.em).pop() };
    }).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }
  const lnk = (n, nome, tipo, cls) => (n ? `<a data-lkk="${esc(tipo)}" data-lkk-nome="${esc(nome)}"${cls ? ` class="${cls}"` : ""}>${fmt(n)}</a>` : "0");
  function desenharKpi() {
    if (!$("lkk")) return;
    if (!kOk) { $("lkk-info").textContent = /link_kpis|does not exist|schema cache|could not find/i.test(kErro) ? "Os KPIs dos links não estão instalados no Supabase: me avise que eu mando o SQL certo." : `Não consegui carregar os KPIs agora (${kErro || "erro"}). Atualize a página em instantes.`; $("lkk-cards").innerHTML = $("lkk-linhas").innerHTML = $("lkk-mot").innerHTML = $("lkk-mot-cab").innerHTML = ""; return; }
    if (!kd) return;
    const fT = transpTopo();   // filtro Transportadora do topo do Preventivo (Brenda 27/11): os números seguem a escolhida
    kLin = calcular().filter((x) => passaT(x.nome));
    const T = (f) => kLin.reduce((a, x) => a + f(x), 0);
    const vistos = T((x) => x.vistos), atual = T((x) => x.ult.length), cum = T((x) => x.cumpriu.length), atr = T((x) => x.atrasou.length);
    $("lkk-info").textContent = `Desde que a parte 86 foi rodada o painel guarda cada acesso e cada resposta. Respostas anteriores vieram do histórico de retornos (sem os acessos). Clique num número para ver os pedidos.${kd.internos ? ` ${fmt(kd.internos)} acesso(s) feitos por alguém logado no painel (Multimóveis) não entram na conta.` : ""}${fT.size ? ` Mostrando só: ${[...fT].join(", ")} (filtro Transportadora do topo).` : ""}`;
    $("lkk-cards").innerHTML = [
      [fmt(T((x) => x.acessos)), "Acessos aos links", ""], [fmt(vistos), "Pedidos que apareceram nos links", ""],
      [fmt(atual), "Pedidos atualizados pela transportadora", ""], [pct(atual, Math.max(vistos, atual)), "% atualizado", ""],
      [fmt(T((x) => x.semRet.length)), "Sem retorno", "verm"], [fmt(atr), "Atrasou após a nova data", "verm"],
      [fmt(cum), "Cumpriu a nova data", "verde"], [pct(cum, cum + atr), "% promessas cumpridas", cum + atr ? (cum / (cum + atr) >= 0.8 ? "verde" : "verm") : ""],
    ].map(([n, r, c], i) => { const t = CARD_TIPO[i]; return `<div class="lkk-card ${c}">${t ? `<button class="lkk-abre" type="button" data-lkk="${t}" data-lkk-nome="*" title="Abrir os pedidos">↗</button>` : ""}<b>${n}</b><span>${r}</span></div>`; }).join("");
    $("lkk-linhas").innerHTML = kLin.map((x) => {
      const pa = x.vistos || x.ult.length ? Math.round((100 * x.ult.length) / Math.max(x.vistos, x.ult.length)) : null, pc = x.cumpriu.length + x.atrasou.length ? Math.round((100 * x.cumpriu.length) / (x.cumpriu.length + x.atrasou.length)) : null;
      return `<tr><td><b>${esc(x.nome)}</b><div class="s">último acesso ${quando(x.ultimo)}</div></td><td class="num">${fmt(x.acessos)}</td><td class="num">${fmt(x.dias)}</td>
        <td class="num">${lnk(x.vistos, x.nome, "vistos")}</td><td class="num">${lnk(x.ult.length, x.nome, "atual")}</td><td class="num">${lnk(x.hojeL.length, x.nome, "hoje")}</td>
        <td class="num ${pa == null ? "" : pa >= 80 ? "bom" : pa < 50 ? "ruim" : ""}">${pa == null ? "—" : pa + "%"}</td>
        <td class="num">${lnk(x.semRet.length, x.nome, "sem", "ruim")}</td><td class="num">${horas(x.tempo)}</td>
        <td class="num">${lnk(x.cumpriu.length, x.nome, "cumpriu")}</td><td class="num">${lnk(x.atrasou.length, x.nome, "atrasou", "ruim")}</td>
        <td class="num ${pc == null ? "" : pc >= 80 ? "bom" : "ruim"}">${pc == null ? "—" : pc + "%"}</td><td class="num">${lnk(x.prazo.length, x.nome, "prazo")}</td>
        <td class="num">${lnk(x.remarcou.length, x.nome, "remarcou")}</td><td class="num">${x.emp == null ? "—" : x.emp.toFixed(1).replace(".", ",")}</td><td>${esc(x.motivo)}</td></tr>`;
    }).join("") || `<tr><td colspan="16" class="vazio">Nenhum link no período.</td></tr>`;
    const mots = [...new Set(kLin.flatMap((x) => [...x.motivos.keys()]))].sort((a, b) => T((x) => x.motivos.get(b) || 0) - T((x) => x.motivos.get(a) || 0));
    const comResp = kLin.filter((x) => x.motivos.size);
    $("lkk-mot-cab").innerHTML = `<tr><th>Motivo</th>${comResp.map((x) => `<th class="num">${esc(x.nome)}</th>`).join("")}<th class="num">Total</th></tr>`;
    // "Outro" (Brenda 30/11): abre as observações que a transportadora escreveu, agrupadas, para medir o que é o "outro"
    const outros = new Map();
    kd.respostas.filter((r) => /^outro/i.test(r.motivo || "") && passaT(r.nome)).forEach((r) => {
      const k = obsChave(r.obs); if (!outros.has(k)) outros.set(k, { txt: obsTxt(r.obs), por: new Map(), tot: 0 });
      const o = outros.get(k); o.tot++; o.por.set(r.nome, (o.por.get(r.nome) || 0) + 1); });
    const subOutro = [...outros.values()].sort((a, b) => b.tot - a.tot).map((o) => `<tr class="lkk-mot-sub"${outroAberto ? "" : " hidden"}><td title="${esc(o.txt)}">${esc(o.txt.length > 70 ? o.txt.slice(0, 69) + "…" : o.txt)}</td>${comResp.map((x) => `<td class="num">${o.por.get(x.nome) ? fmt(o.por.get(x.nome)) : "·"}</td>`).join("")}<td class="num">${fmt(o.tot)}</td></tr>`).join("");
    $("lkk-mot").innerHTML = mots.map((m) => { const eOutro = /^outro/i.test(m) && outros.size;
      return `<tr${eOutro ? ` class="lkk-outro${outroAberto ? " aberto" : ""}" title="Clique para ver o que as transportadoras escreveram"` : ""}><td>${esc(m)}${eOutro ? ` <span class="s">(${outros.size} tipo${outros.size === 1 ? "" : "s"} · clique)</span>` : ""}</td>${comResp.map((x) => `<td class="num">${lnk(x.motivos.get(m) || 0, x.nome, "mot:" + m)}</td>`).join("")}<td class="num"><b>${fmt(T((x) => x.motivos.get(m) || 0))}</b></td></tr>${eOutro ? subOutro : ""}`; }).join("")
      || `<tr><td class="vazio">Nenhuma resposta no período.</td></tr>`;
  }
  let outroAberto = false;
  const obsTxt = (t) => String(t || "").replace(/\s+/g, " ").trim() || "(sem observação)";
  const obsChave = (t) => obsTxt(t).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\d+/g, "#").replace(/[^a-z# ]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
  const CARD_TIPO = ["acessos", "vistos", "atual", "atual", "sem", "atrasou", "cumpriu", "promessas"];
  const TIT = { hoje: "Atualizados hoje", acessos: "Acessos aos links", promessas: "Promessas (cumpriu + atrasou)", vistos: "Pedidos que apareceram no link", atual: "Pedidos atualizados", sem: "Sem retorno", cumpriu: "Cumpriu a nova data", atrasou: "Atrasou após a nova data", prazo: "Nova data ainda no prazo", remarcou: "Remarcou (2+ datas)" };
  function linhasDe(x, tipo) {
    if (tipo === "sem") return x.semRet;
    if (tipo === "vistos") { const R = new Map(x.ult.map((r) => [r.pedido, r])); return [...x.ult, ...x.semRet.filter((s) => !R.has(s.pedido))]; }
    if (tipo.startsWith("mot:")) { const m = tipo.slice(4); return kd.respostas.filter((r) => r.nome === x.nome && (r.motivo || "—") === m).map((r) => ({ ...r, sit: situacao(r, kd.hoje) })); }
    return { hoje: x.hojeL, atual: x.ult, cumpriu: x.cumpriu, atrasou: x.atrasou, prazo: x.prazo, remarcou: x.remarcou }[tipo] || [];
  }
  const COLS = [["NF", (r) => r.nf], ["Pedido", (r) => r.pedido], ["Transportadora", (r) => r.transportadora], ["Cidade/UF", (r) => [r.cidade, r.uf].filter(Boolean).join(" / ")],
    ["Micro status", (r) => r.micro], ["Prometido", (r) => br(r.prometido)], ["Nova data informada", (r) => br(r.nova_data)], ["Motivo", (r) => r.motivo], ["SKU", (r) => r.sku],
    ["Observação", (r) => r.obs], ["Respondido em", (r) => (r.em ? quando(r.em) : "")], ["Datas diferentes", (r) => r.datas || ""], ["Entregue em", (r) => (r.data_entrega ? br(r.data_entrega) : "")], ["Situação", (r) => r.sit]];
  // nome "*" = todas as transportadoras (↗ dos cards, Brenda 27/11); "acessos" lista os acessos
  function abrirModal(tit, L, C) {
    $("modal-titulo").textContent = `${tit} (${fmt(L.length)})`;
    $("modal-corpo").innerHTML = `<p><button class="btn contorno" type="button" id="lkk-lista-xls">⤓ Baixar Excel</button></p><div class="tabela-wrap"><table class="tabela-pedidos"><thead><tr>${C.map((c) => `<th>${c[0]}</th>`).join("")}</tr></thead>
      <tbody>${L.map((r) => `<tr>${C.map((c) => `<td>${esc(c[1](r) ?? "")}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${C.length}" class="vazio">Nenhum pedido.</td></tr>`}</tbody></table></div>`;
    $("lkk-lista-xls").onclick = () => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([C.map((c) => c[0])].concat(L.map((r) => C.map((c) => c[1](r) ?? "")))), "Pedidos"); XLSX.writeFile(wb, `link_${tit.replace(/[^\wÀ-ú]+/g, "_").slice(0, 60)}_${hojeISO()}.xlsx`); };
    $("modal").hidden = false; document.body.classList.add("sem-rolagem");
  }
  function abrirLista(nome, tipo) {
    const todos = nome === "*", X = todos ? kLin : kLin.filter((y) => y.nome === nome); if (!X.length) return;
    let L, C = COLS;
    if (tipo === "acessos") { L = kd.acessos.filter((a) => todos || a.nome === nome).slice().reverse(); C = [["Link", (a) => a.nome], ["Acesso em", (a) => quando(a.em)], ["Pedidos na tela", (a) => a.qtd]]; }
    else { const f = tipo === "promessas" ? (x) => [...x.cumpriu, ...x.atrasou] : (x) => linhasDe(x, tipo); L = X.flatMap((x) => f(x).map((r) => ({ ...r, _link: x.nome }))); if (todos) C = [["Link", (r) => r._link], ...COLS]; }
    const tit = `${todos ? "Todas as transportadoras" : nome} · ${tipo.startsWith("mot:") ? "Motivo: " + tipo.slice(4) : TIT[tipo]} (${fmt(L.length)})`;
    $("modal-titulo").textContent = tit;
    $("modal-corpo").innerHTML = `<p><button class="btn contorno" type="button" id="lkk-lista-xls">⤓ Baixar Excel</button></p><div class="tabela-wrap"><table class="tabela-pedidos"><thead><tr>${C.map((c) => `<th>${c[0]}</th>`).join("")}</tr></thead>
      <tbody>${L.map((r) => `<tr>${C.map((c) => `<td>${esc(c[1](r) ?? "")}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${C.length}" class="vazio">Nenhum pedido.</td></tr>`}</tbody></table></div>`;
    $("lkk-lista-xls").onclick = () => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([C.map((c) => c[0])].concat(L.map((r) => C.map((c) => c[1](r) ?? "")))), "Pedidos"); XLSX.writeFile(wb, `link_${tit.replace(/\s*\(\d[\d.]*\)$/, "").replace(/[^\wÀ-ú]+/g, "_").slice(0, 60)}_${hojeISO()}.xlsx`); };
    $("modal").hidden = false; document.body.classList.add("sem-rolagem");
  }
  if ($("lkk")) {
    $("lkk-dias").addEventListener("change", carregarKpi);
    // acompanha o filtro Transportadora do topo
    let ultT = ""; setInterval(() => { const k = [...transpTopo()].sort().join("|"); if (k !== ultT) { ultT = k; if (ok) desenhar(); if (kd) desenharKpi(); } }, 800);
    $("lkk").addEventListener("click", (e) => { const a = e.target.closest("[data-lkk]"); if (a) return abrirLista(a.dataset.lkkNome, a.dataset.lkk);
      const o = e.target.closest(".lkk-outro"); if (o) { outroAberto = !outroAberto; o.classList.toggle("aberto", outroAberto); document.querySelectorAll("#lkk-mot .lkk-mot-sub").forEach((r) => (r.hidden = !outroAberto)); } });
    $("lkk-excel").addEventListener("click", () => {
      if (!kLin.length) return toast("Sem dados no período.", true);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Transportadora", "Acessos", "Dias com acesso", "Pedidos no link", "Atualizados", "Atualizados hoje", "Sem retorno", "Tempo p/ responder (h, mediana)", "Cumpriu", "Atrasou após a nova data", "% cumprido", "No prazo", "Remarcou", "Dias empurrados (média)", "Motivo principal"]]
        .concat(kLin.map((x) => [x.nome, x.acessos, x.dias, x.vistos, x.ult.length, x.hojeL.length, x.semRet.length, x.tempo == null ? "" : Math.round(x.tempo), x.cumpriu.length, x.atrasou.length,
          x.cumpriu.length + x.atrasou.length ? Math.round((100 * x.cumpriu.length) / (x.cumpriu.length + x.atrasou.length)) / 100 : "", x.prazo.length, x.remarcou.length, x.emp == null ? "" : +x.emp.toFixed(1), x.motivo]))), "KPIs");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Link", ...COLS.map((c) => c[0])]].concat(kLin.flatMap((x) => [...x.ult, ...x.semRet].map((r) => [x.nome, ...COLS.map((c) => c[1](r) ?? "")])))), "Pedidos");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Link", "Pedido", "NF", "Nova data", "Motivo", "SKU", "Observação", "Respondido em"]].concat(kd.respostas.map((r) => [r.nome, r.pedido, r.nf, br(r.nova_data), r.motivo, r.sku || "", r.obs || "", quando(r.em)]))), "Todas as respostas");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Link", "Acesso em", "Pedidos na tela"]].concat(kd.acessos.map((a) => [a.nome, quando(a.em), a.qtd]))), "Acessos");
      XLSX.writeFile(wb, `kpis_links_transportadoras_${hojeISO()}.xlsx`);
    });
  }
  // página "Links das transportadoras" dentro do Preventivo (Brenda 30/11)
  const PV_K = "painel.pvLinks", pg = $("pagina-preventivo");
  function modoLinks(on) { pg.classList.toggle("pv-links", on); $("pv-tit").textContent = on ? "Links das transportadoras" : "Preventivo";
    try { localStorage.setItem(PV_K, on ? "1" : "0"); } catch (_) {} if (on) { if (minimizado()) aplicaMin(); desenharHoje(); } }
  // Brenda 28/12: aba própria no menu ("Links das transportadoras"); o botão do Preventivo leva para ela
  window.__modoLinks = modoLinks;
  $("btn-pv-links").addEventListener("click", () => { const b = document.querySelector('.menu-item[data-pagina="links"]'); if (b) b.click(); });
  // Hoje: para atualizar × atualizados, por link; segue TODOS os filtros do topo (transportadora, canal, micro status, busca…)
  let hojeAss = "";
  function desenharHoje() {
    if (!$("lkh") || !pg.classList.contains("pv-links") || !kd) return;
    const pf = window.__passaFiltrosPrev || (() => true), h = hojeISO(), am = amanha(), B = base(), bm = new Map(B.map((p) => [p.pedido, p]));
    const precisa = (p) => { if (fim(p) || !p.data_expedicao) return false; const t = p._t || {}, nova = t.nova_data || null, prom = p.prev_original || p.prev_atual || null;
      if (nova && nova >= h) return false; return (prom && prom <= am) || /^vencido/i.test(p.range_atrasos || "") || (nova && nova < h); };
    const linF = links.filter((l) => l.ativo && passaT(l.nome)).map((l) => {
      const S = new Set(l.transportadoras || []);
      const fL = B.filter((p) => S.has(p.transportadora) && precisa(p) && pf(p)).map((p) => ({ ...pedRow(p), sit: "Falta atualizar", _link: l.nome }));
      const ult = new Map(); kd.respostas.filter((r) => r.nome === l.nome && dia(r.em) === h && (!bm.get(r.pedido) || pf(bm.get(r.pedido)))).forEach((r) => ult.set(r.pedido, r));
      const naF = new Set(fL.map((x) => x.pedido));   // respondeu sem data / data inválida continua em "faltam" (não conta duas vezes)
      const aL = [...ult.values()].filter((r) => r.nova_data && !naF.has(r.pedido)).map((r) => ({ ...(bm.get(r.pedido) ? pedRow(bm.get(r.pedido)) : { pedido: r.pedido, nf: r.nf }), nova_data: r.nova_data, motivo: r.motivo, obs: r.obs, em: r.em, sit: "Atualizado hoje", _link: l.nome }));
      return { nome: l.nome, fL, aL, falta: fL.length, atu: aL.length, tot: fL.length + aL.length, ult: l.ultimo_acesso };
    }).filter((x) => x.tot).sort((a, b) => b.tot - a.tot);
    hojeLin = linF;
    try { desenharPlacar(linF, precisa, pf, B); } catch (e) { console.error(e); }
    const lin = linF.map(({ fL, aL, ...r }) => r);
    const ass = JSON.stringify(lin); if (ass === hojeAss) return; hojeAss = ass;
    const T = (k) => lin.reduce((a, x) => a + x[k], 0), tt = T("tot"), ta = T("atu");
    const cls = (a, b) => (!b ? "" : a / b >= 0.8 ? "bom" : a / b < 0.5 ? "ruim" : "");
    $("lkh-info").textContent = `Pedidos que precisam de nova data hoje (atrasados, vencem até amanhã ou nova data vencida, já expedidos) e quantos a transportadora já atualizou pelo link hoje. Segue os filtros do topo.`;
    $("lkh-cards").innerHTML = [[fmt(tt), "Pedidos para atualizar hoje", ""], [fmt(ta), "Atualizados hoje pelo link", "verde"], [fmt(T("falta")), "Ainda faltam", "verm"], [pct(ta, tt), "% atualizado hoje", tt ? (ta / tt >= 0.8 ? "verde" : "verm") : ""]]
      .map(([n, r, c], i) => `<div class="lkk-card clic ${c}" data-lkh="${["tot", "atu", "falta", "tot"][i]}" data-lkh-nome="*" title="Abrir os pedidos"><button class="lkk-abre" type="button" tabindex="-1">↗</button><b>${n}</b><span>${r}</span></div>`).join("");
    const lh = (n, nome, t, cls) => (n ? `<a data-lkh="${t}" data-lkh-nome="${esc(nome)}"${cls ? ` class="${cls}"` : ""}>${fmt(n)}</a>` : "0");
    $("lkh-linhas").innerHTML = lin.map((x) => `<tr><td><b>${esc(x.nome)}</b></td><td class="num">${lh(x.tot, x.nome, "tot")}</td><td class="num">${lh(x.atu, x.nome, "atu")}</td><td class="num ${x.falta ? "ruim" : ""}">${lh(x.falta, x.nome, "falta")}</td><td class="num ${cls(x.atu, x.tot)}">${pct(x.atu, x.tot)}</td><td>${quando(x.ult)}</td></tr>`).join("")
      || `<tr><td colspan="6" class="vazio">Nenhum pedido para atualizar hoje com esses filtros.</td></tr>`;
    $("lkh-total").innerHTML = lin.length ? `<tr><td><b>Total</b></td><td class="num"><b>${fmt(tt)}</b></td><td class="num"><b>${fmt(ta)}</b></td><td class="num"><b>${fmt(T("falta"))}</b></td><td class="num"><b>${pct(ta, tt)}</b></td><td></td></tr>` : "";
  }
  let hojeLin = [];
  // 📢 Reclame Aqui (parte 140, Brenda 28/12): casos abertos vão para o link da transportadora como prioridade máxima. Só NF; nada do cliente.
  let RA = null, raAss = "", raLin = [], raErro = "";
  const chRA = (v) => String(v ?? "").trim().split("-").map((p) => p.trim().replace(/\.0+$/, "").replace(/^0+(?=\d)/, "")).join("-");
  async function carregarRA() {
    if (!sb()) return;
    const out = [];
    for (let de = 0; ; de += 1000) {
      const { data, error } = await sb().from("reclame_aqui").select("id_ra,nfo,nova_nf,data_start,motivo").eq("finalizado", false).range(de, de + 999);
      if (error) { raErro = /reclame_aqui|relation|schema cache/i.test(error.message || "") ? "Falta rodar a parte 117 no Supabase." : "Não consegui ler o Reclame Aqui: " + error.message; RA = []; raAss = ""; return; }
      out.push(...data); if (data.length < 1000) break;
    }
    raErro = ""; RA = out; raAss = "";
  }
  function desenharRA() {
    if (!$("lkra") || $("pagina-reclame").hidden) return;   // Brenda 28/12: quadro fica na aba Reclame Aqui
    if (!RA) { $("lkra-info").textContent = "Carregando os casos do Reclame Aqui…"; return; }
    const B = base(), porK = new Map(); B.forEach((p) => { if (p.nf) { const k = chRA(p.nf); (porK.get(k) || porK.set(k, []).get(k)).push(p); } });
    const h = hojeISO(), linkDe = (t) => links.find((l) => l.ativo && (l.transportadoras || []).includes(t));
    const respHoje = new Set((kd ? kd.respostas : []).filter((r) => dia(r.em) === h).map((r) => r.pedido));
    const G = new Map(); let semBase = 0, fechados = 0, vistos = new Set();
    RA.forEach((r) => {
      const ks = [r.nova_nf, r.nfo].filter((x) => x && /\d/.test(x)).map(chRA);
      const P = ks.flatMap((k) => porK.get(k) || []).filter((p) => !vistos.has(p.pedido));
      if (!P.length) { semBase++; return; }
      const ab = P.filter((p) => !fim(p) && p.data_expedicao);
      if (!ab.length) { fechados++; return; }
      ab.forEach((p) => { vistos.add(p.pedido); const l = linkDe(p.transportadora), nome = l ? l.nome : grupo(p.transportadora); if (!passaT(nome)) return;
        const x = G.get(nome) || { nome, link: l || null, L: [], sem: 0 }; const row = { ...pedRow(p), sit: respHoje.has(p.pedido) ? "Atualizado hoje" : "Sem atualização hoje", _link: l ? l.nome : "(sem link)", ra: r.id_ra, ra_mot: r.motivo || "", ra_data: r.data_start };
        x.L.push(row); if (!respHoje.has(p.pedido)) x.sem++; G.set(nome, x); });
    });
    raLin = [...G.values()].sort((a, b) => b.sem - a.sem || b.L.length - a.L.length);
    const ass = JSON.stringify([raErro, semBase, fechados, raLin.map((x) => [x.nome, x.L.length, x.sem, x.link && x.link.ultimo_acesso])]); if (ass === raAss) return; raAss = ass;
    const tot = raLin.reduce((a, x) => a + x.L.length, 0), sem = raLin.reduce((a, x) => a + x.sem, 0);
    $("lkra-info").innerHTML = raErro ? esc(raErro) : `Casos abertos do Reclame Aqui (aba ATUAR) cruzados com a base pela NF (nova NF ou NF original). Eles aparecem <b>no topo do link</b> de cada transportadora, piscando em preto e vermelho, <b>todo dia até serem entregues</b>. Para a transportadora vai só a NF: nome, CPF, telefone e e-mail não saem do painel.${semBase || fechados ? ` <span class="sub">(${fmt(semBase)} casos sem NF na base · ${fmt(fechados)} já entregues/cancelados ou ainda não expedidos)</span>` : ""}`;
    $("lkra-cards").innerHTML = [[tot, "Casos do Reclame Aqui nos links", ""], [sem, "Sem atualização hoje", sem ? "verm" : "verde"], [raLin.filter((x) => !x.link).reduce((a, x) => a + x.L.length, 0), "Em transportadora sem link", "verm"]]
      .map(([v, r, c], i) => `<div class="lkk-card clic ${c}" data-lkra="${["tot", "sem", "semlink"][i]}" title="Abrir os pedidos"><b>${fmt(v)}</b><span>${r}</span></div>`).join("");
    $("lkra-linhas").innerHTML = raLin.map((x) => { const ab = x.link && x.link.ultimo_acesso && dia(x.link.ultimo_acesso) === h;
      return `<tr class="${x.sem ? "lkp-ruim" : ""}"><td><b>${esc(x.nome)}</b></td><td class="num"><a data-lkra-t="${esc(x.nome)}">${fmt(x.L.length)}</a></td><td class="num">${x.sem ? `<b>${fmt(x.sem)}</b>` : "0"}</td>
        <td>${x.link ? "✓" : "⚫ sem link"}</td><td>${x.link ? (ab ? "✓ " + quando(x.link.ultimo_acesso) : "✗ não abriu") : "—"}</td>
        <td><button class="btn mini" data-lkra-msg="${esc(x.nome)}" title="Copiar mensagem de cobrança URGENTE">⧉ Cobrar URGENTE</button></td></tr>`; }).join("")
      || `<tr><td colspan="6" class="vazio">${raErro ? "—" : "Nenhum caso aberto do Reclame Aqui nos links agora."}</td></tr>`;
  }
  const COLS_RA = () => [["ID RA", (r) => r.ra], ["Data do RA", (r) => br(r.ra_data)], ["Motivo do RA", (r) => r.ra_mot]].concat(COLS_P);
  $("lkra") && $("lkra").addEventListener("click", (e) => {
    const c = e.target.closest("[data-lkra]"); if (c) { const k = c.dataset.lkra, L = raLin.filter((x) => k !== "semlink" || !x.link).flatMap((x) => x.L).filter((r) => k !== "sem" || r.sit !== "Atualizado hoje");
      return abrirModal(`Reclame Aqui nos links · ${c.querySelector("span").textContent}`, L, COLS_RA()); }
    const a = e.target.closest("[data-lkra-t]"); if (a) { const x = raLin.find((y) => y.nome === a.dataset.lkraT); if (x) abrirModal(`Reclame Aqui · ${x.nome}`, x.L, COLS_RA()); return; }
    const m = e.target.closest("[data-lkra-msg]"); if (m) { const x = raLin.find((y) => y.nome === m.dataset.lkraMsg); if (!x) return;
      const nfs = x.L.map((r) => `• NF ${r.nf}${r.cidade ? ` (${r.cidade}${r.uf ? "/" + r.uf : ""})` : ""}`).join("\n");
      const t = `🚨🚨 URGENTE · RECLAME AQUI · ${x.nome} 🚨🚨\n\nTemos ${x.L.length} cliente${x.L.length === 1 ? "" : "s"} com reclamação aberta no Reclame Aqui por causa da entrega:\n${nfs}\n\nEssas entregas são PRIORIDADE MÁXIMA, acima de qualquer outra. Precisamos que vocês:\n1. Entreguem o quanto antes;\n2. Informem HOJE a data real de entrega ${x.link ? "no link da Multimóveis (elas estão no topo, em preto e vermelho)" : "respondendo esta mensagem"};\n3. Avisem na hora qualquer problema (endereço, avaria, falta de volume).\n\nReclamação pública afeta diretamente a nossa reputação. Contamos com vocês! 🙏`;
      (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast("Mensagem copiada."), () => prompt("Copie a mensagem:", t)); return; }
  });
  window.addEventListener("ra-importado", () => carregarRA().then(desenharRA));
  let raT = 0; setInterval(() => { if (document.hidden || $("pagina-reclame").hidden) return; if (Date.now() - raT > 300000) { raT = Date.now(); carregarRA().then(desenharRA).catch(() => {}); } else desenharRA(); }, 5000);
  // 🏁 Placar de adesão (Brenda 28/12: "queria que TODAS atualizassem o link"): por transportadora, abriu hoje? atualizou tudo? há quantos dias atualiza?
  // Inclui transportadoras com pedidos para atualizar que ainda NÃO têm link. Usa as mesmas regras do quadro "Hoje".
  let lkpLin = [], lkpAss = "";
  function diasUteis(n) { const out = []; const d = new Date(); while (out.length < n) { const w = d.getDay(); if (w && w < 6) out.push(d.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" })); d.setDate(d.getDate() - 1); } return out; }
  function desenharPlacar(linF, precisa, pf, B) {
    if (!$("lkp")) return;
    const h = hojeISO(), du = diasUteis(7), naLink = new Set(links.filter((l) => l.ativo).flatMap((l) => l.transportadoras || []));
    const L = linF.map((x) => { const l = links.find((y) => y.nome === x.nome) || {};
      const resp = kd.respostas.filter((r) => r.nome === x.nome), dR = new Set(resp.map((r) => dia(r.em)));
      const abriu = kd.acessos.filter((a) => a.nome === x.nome && dia(a.em) === h).map((a) => a.em).sort().pop() || null;
      const ultR = resp.map((r) => r.em).sort().pop() || null;
      const sit = x.falta === 0 ? "ok" : x.atu > 0 ? "parcial" : abriu ? "abriu" : "nao";   // Brenda 28/12: parcial só se atualizou pelo menos 1
      return { nome: x.nome, tot: x.tot, atu: x.atu, falta: x.falta, abriu, ultR, dias: du.filter((d) => dR.has(d)).length, sit, fL: x.fL, link: true }; });
    // sem link: agrupa pela transportadora (VM + Tempo Justo juntas)
    const sem = new Map(); B.forEach((p) => { if (!p.transportadora || naLink.has(p.transportadora) || !precisa(p) || !pf(p)) return; const k = grupo(p.transportadora); if (!passaT(k)) return;
      const x = sem.get(k) || { nome: k, tot: 0, atu: 0, falta: 0, abriu: null, ultR: null, dias: 0, sit: "semlink", fL: [], link: false }; x.tot++; x.falta++; x.fL.push({ ...pedRow(p), sit: "Sem link", _link: "(sem link)" }); sem.set(k, x); });
    const ord = { semlink: 0, nao: 1, abriu: 1.5, parcial: 2, ok: 3 };
    lkpLin = L.concat([...sem.values()]).sort((a, b) => ord[a.sit] - ord[b.sit] || b.falta - a.falta);
    const ass = JSON.stringify(lkpLin.map(({ fL, ...r }) => r)); if (ass === lkpAss) return; lkpAss = ass;
    const n = (k) => lkpLin.filter((x) => x.sit === k).length, hora = new Date().getHours(), depois11 = hora >= 11;
    $("lkp-info").innerHTML = `Todas as transportadoras com pedidos para atualizar hoje (mesma regra do quadro abaixo), inclusive as que ainda não têm link. ${depois11 ? "<b>Já passou das 11h: cobre quem está em vermelho.</b>" : "Às 11h, cobre quem ainda estiver em vermelho."} O ⧉ copia a mensagem de cobrança.`;
    $("lkp-cards").innerHTML = [[n("nao"), "Não abriram o link hoje", "verm"], [n("abriu"), "Abriram e não atualizaram nada", "verm"], [n("parcial"), "Atualizaram só uma parte", "laranja"], [n("ok"), "Atualizaram tudo", "verde"], [n("semlink"), "Sem link (gerar e enviar)", "verm"]]
      .map(([v, r, c]) => `<div class="lkk-card ${c}"><b>${fmt(v)}</b><span>${r}</span></div>`).join("");
    const CH = { ok: ["verde", "🟢 Atualizou tudo"], parcial: ["laranja", "🟡 Parcial"], nao: ["verm", "🔴 Não abriu hoje"], abriu: ["verm", "🔴 Abriu, não atualizou"], semlink: ["verm", "⚫ Sem link"] };
    $("lkp-linhas").innerHTML = lkpLin.map((x) => { const [c, r] = CH[x.sit];
      return `<tr class="${x.sit === "nao" || x.sit === "abriu" || x.sit === "semlink" ? (depois11 ? "lkp-ruim" : "") : ""}"><td><b>${esc(x.nome)}</b></td><td><span class="lkp-chip ${c}">${r}</span></td>
        <td class="num">${fmt(x.tot)}</td><td class="num">${fmt(x.atu)}</td><td class="num">${x.falta ? `<a data-lkp="${esc(x.nome)}">${fmt(x.falta)}</a>` : "0"}</td><td class="num">${pct(x.atu, x.tot)}</td>
        <td>${x.link ? (x.abriu ? new Date(x.abriu).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "✗ não abriu") : "—"}</td>
        <td class="num"><span class="lkp-dias">${x.link ? `${x.dias}/7` : "—"}</span></td><td>${x.link ? quando(x.ultR) : "—"}</td>
        <td>${x.falta ? `<button class="btn mini contorno" data-lkp-msg="${esc(x.nome)}" title="Copiar mensagem de cobrança">⧉ Cobrar</button>` : ""}</td></tr>`; }).join("")
      || `<tr><td colspan="10" class="vazio">Nenhuma transportadora com pedidos para atualizar hoje.</td></tr>`;
  }
  $("lkp") && $("lkp").addEventListener("click", (e) => {
    const a = e.target.closest("[data-lkp]"); if (a) { const x = lkpLin.find((y) => y.nome === a.dataset.lkp); if (x) abrirModal(`Placar · ${x.nome} · faltam atualizar`, x.fL, COLS_P); return; }
    const m = e.target.closest("[data-lkp-msg]"); if (m) { const x = lkpLin.find((y) => y.nome === m.dataset.lkpMsg); if (!x) return;
      const t = x.link ? `Olá, equipe ${x.nome}! 😊\n\nHoje vocês têm ${x.falta} pedido${x.falta === 1 ? "" : "s"} aguardando atualização no link da Multimóveis.\nPor favor, informem a nova data e o motivo de cada um ainda hoje.\n\n⚠️ Lembrando: vocês podem informar as novas datas em massa pela planilha. É só baixar no botão "Baixar planilha dos pedidos". Também é muito importante manter o portal atualizado com os insucessos na entrega.`
        : `Olá, equipe ${x.nome}! 😊\n\nTemos ${x.falta} pedido${x.falta === 1 ? "" : "s"} de vocês aguardando nova data de entrega. Vamos enviar o link da Multimóveis para vocês atualizarem por lá (sem login, leva poucos minutos).\n\nObrigado! 🚚`;
      (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast("Mensagem copiada."), () => prompt("Copie a mensagem:", t)); } });
  const pedRow = (p) => { const t = p._t || {}, prom = p.prev_original || p.prev_atual || null, h = hojeISO();
    return { pedido: p.pedido, nf: p.nf, transportadora: p.transportadora, cidade: p.cidade, uf: p.uf, micro: p.micro_status, prometido: prom,
      atraso: prom && prom < h ? Math.round((Date.parse(h) - Date.parse(prom)) / 864e5) : 0, nova_trat: t.nova_data || null, obs_trat: t.observacao || "" }; };
  const COLS_P = [["Link", (r) => r._link], ["Pedido", (r) => r.pedido], ["NF", (r) => r.nf], ["Transportadora", (r) => r.transportadora], ["Cidade/UF", (r) => [r.cidade, r.uf].filter(Boolean).join(" / ")],
    ["Micro status", (r) => r.micro], ["Prometido", (r) => br(r.prometido)], ["Dias de atraso", (r) => r.atraso || ""], ["Nova data", (r) => br(r.nova_data || r.nova_trat)], ["Motivo", (r) => r.motivo || ""],
    ["Observação", (r) => r.obs || r.obs_trat || ""], ["Respondido em", (r) => (r.em ? quando(r.em) : "")], ["Situação", (r) => r.sit]];
  $("lkh").addEventListener("click", (e) => { const a = e.target.closest("[data-lkh]"); if (!a) return;
    const t = a.dataset.lkh, nome = a.dataset.lkhNome, X = nome === "*" ? hojeLin : hojeLin.filter((x) => x.nome === nome);
    const L = X.flatMap((x) => (t === "atu" ? x.aL : t === "falta" ? x.fL : [...x.fL, ...x.aL]));
    abrirModal(`Hoje · ${nome === "*" ? "todas" : nome} · ${{ tot: "Para atualizar hoje", atu: "Atualizados hoje", falta: "Ainda faltam" }[t]}`, L, COLS_P); });

  // 🎯 Onde agir (Brenda 30/11): como a transportadora vê, mas separado entre cobrar a TP e a Multimóveis agir
  const MOT_MULTI = { "Aguardando retorno da Multimóveis": "Responder a transportadora", "Endereço não localizado": "SAC: confirmar endereço com o cliente", "Cliente mudou-se": "SAC: novo endereço com o cliente",
    "Cliente ausente": "SAC: combinar entrega com o cliente", "Estabelecimento fechado": "SAC: combinar horário com o cliente", "Recusa do cliente": "SAC: entender a recusa / barrar",
    "Entrega precisa ser agendada": "SAC: agendar com o cliente", "Várias tentativas sem sucesso": "SAC: contato com o cliente", "Reagendado com o cliente": "Conferir a data combinada",
    "Falta de volumes": "Reposição: conferir e solicitar volume", "Avaria": "Reposição: volume avariado", "Extravio": "Reposição / débito: extravio", "Inversão de volumes": "Conferir troca de volumes",
    "Prazo prometido menor que o da região": "Revisar prazo da região" };
  const LKA = [["critico", "🚨 Crítico", "3+ datas diferentes ou mais de 10 dias de atraso", "verm critico"], ["cobrar", "🔴 Cobrar: sem retorno", "precisa de nova data e a TP não respondeu", "verm"], ["vencida", "🟠 Promessa vencida", "a nova data já passou e não entregou", "laranja"],
    ["semdata", "🟡 Respondeu sem data", "deu motivo, falta a nova data", "laranja"], ["multi", "🟣 Multimóveis precisa agir", "o motivo depende de nós (SAC, reposição, retorno)", "roxo"], ["ok", "🟢 Em dia", "nova data válida informada", "verde"]];
  // pedido em Barrar entrega nunca é crítico (Brenda 30/11)
  const chNF = (v) => String(v ?? "").trim().split("-").map((x) => x.trim().replace(/\.0+$/, "").replace(/^0+(?=\d)/, "")).join("-");
  let barrarSet = new Set(), barrarEm = 0;
  async function carregarBarrar() { if (Date.now() - barrarEm < 120000 || !sb()) return; barrarEm = Date.now();
    try { const r = await sb().from("barrar_entrega").select("nf").eq("na_planilha", true).limit(10000); if (!r.error) { barrarSet = new Set((r.data || []).map((x) => chNF(x.nf))); lkaAss = ""; } } catch (_) {} }
  let lkaSel = "critico", lkaDados = [], lkaAss = "";
  function desenharAgir() {
    if (!$("lka") || !pg.classList.contains("pv-links") || !kd) return;
    carregarBarrar();
    const pf = window.__passaFiltrosPrev || (() => true), h = hojeISO(), am = amanha(), B = base();
    const sT = $("lka-transp"), ativos = links.filter((l) => l.ativo && passaT(l.nome));
    { const ST = new Set(links.filter((l) => l.ativo).flatMap((l) => l.transportadoras || [])); carregarFim(B.filter((p) => ST.has(p.transportadora)).map((p) => p.pedido)); }
    const opts = ativos.map((l) => l.nome).join("|"); if (sT.dataset.o !== opts) { const v = sT.value; sT.innerHTML = `<option value="">Todas as transportadoras</option>` + ativos.map((l) => `<option${l.nome === v ? " selected" : ""}>${esc(l.nome)}</option>`).join(""); sT.dataset.o = opts; }
    const ultR = new Map(), datasR = new Map(); kd.respostas.forEach((r) => { const u = ultR.get(r.pedido); if (!u || u.em <= r.em) ultR.set(r.pedido, r);
      if (r.nova_data) { if (!datasR.has(r.pedido)) datasR.set(r.pedido, new Set()); datasR.get(r.pedido).add(r.nova_data); } });
    const L = [];
    ativos.filter((l) => !sT.value || l.nome === sT.value).forEach((l) => { const S = new Set(l.transportadoras || []);
      B.forEach((p) => { if (!S.has(p.transportadora) || fim(p) || !p.data_expedicao || !pf(p)) return;
        const t = p._t || {}, nova = t.nova_data || null, prom = p.prev_original || p.prev_atual || null, r = ultR.get(p.pedido) || null;
        const precisa = !(nova && nova >= h) && ((prom && prom <= am) || /^vencido/i.test(p.range_atrasos || "") || (nova && nova < h));
        let b = null;
        if (r && MOT_MULTI[r.motivo]) b = "multi";
        else if (precisa && nova && nova < h) b = "vencida";
        else if (precisa && r && !r.nova_data && dia(r.em) >= dia(new Date(Date.now() - 7 * 864e5))) b = "semdata";
        else if (precisa) b = "cobrar";
        else if (r && nova && nova >= h) b = "ok";
        // 🚨 Crítico (Brenda 30/11): 3+ novas datas diferentes pelo link, ou mais de 10 dias de atraso (com ou sem ocorrência/reposição, regra de 30/11)
        const nD = (datasR.get(p.pedido) || new Set()).size, atr = prom && prom < h ? Math.round((Date.parse(h) - Date.parse(prom)) / 864e5) : 0;
        const crit = barrarSet.has(chNF(p.nf)) ? "" : nD >= 3 ? `${nD} datas diferentes informadas` : atr > 10 ? `${atr} dias de atraso` : "";   // Brenda 30/11: mais de 10 dias de atraso, com ou sem ocorrência/reposição
        if (crit) L.push({ ...pedRow(p), _link: l.nome, b: "critico", faz: "🚨 " + crit + ": atenção com todo carinho (cobrar a TP e acionar o SAC)", motivo: r ? r.motivo : "", nova_data: r ? r.nova_data : null, obs: r ? r.obs : "", em: r ? r.em : null, sit: "🚨 Crítico" });
        if (!b) return;
        const faz = b === "multi" ? MOT_MULTI[r.motivo] : b === "vencida" ? "Cobrar: a data prometida pela TP venceu" : b === "semdata" ? "Cobrar a nova data" : b === "cobrar" ? (l.ultimo_acesso && dia(l.ultimo_acesso) === h ? "Cobrar: abriu o link hoje e não respondeu" : "Cobrar: não abriu o link hoje") : "Acompanhar";
        L.push({ ...pedRow(p), _link: l.nome, b, faz, motivo: r ? r.motivo : "", nova_data: r ? r.nova_data : null, obs: r ? r.obs : "", em: r ? r.em : null, sit: LKA.find((x) => x[0] === b)[1] });
      }); });
    L.sort((a, b) => b.atraso - a.atraso);
    const ass = sT.value + "|" + lkaSel + "|" + L.map((x) => x.pedido + x.b + (x.em || "")).join(","); if (ass === lkaAss) return; lkaAss = ass; lkaDados = L;
    const cnt = (k) => L.filter((x) => x.b === k).length;
    $("lka-cards").innerHTML = LKA.map(([k, n, sub, c]) => `<div class="lkk-card ${c}${k === lkaSel ? " ativa" : ""}" data-lka="${k}"><button class="lkk-abre" type="button" data-lka-abre="${k}" title="Abrir a lista com Excel">↗</button><b>${fmt(cnt(k))}</b><span>${n}</span><small>${sub}</small></div>`).join("");
    const V = L.filter((x) => x.b === lkaSel);
    // quantos por transportadora no card escolhido (Brenda 30/11: "qual transportadora tem o crítico?")
    const porT = new Map(); V.forEach((x) => porT.set(x._link, (porT.get(x._link) || 0) + 1));
    $("lka-cards").insertAdjacentHTML("beforeend", `<div class="lka-port">${porT.size ? `<b>${esc(LKA.find((x) => x[0] === lkaSel)[1])} por transportadora:</b> ` + [...porT.entries()].sort((a, b) => b[1] - a[1]).map(([n, c]) => `<a data-lka-t="${esc(n)}">${esc(n)} <b>${fmt(c)}</b></a>`).join(" · ") : ""}</div>`);
    $("lka-linhas").innerHTML = V.slice(0, 300).map((x) => `<tr><td><b>${esc(x.pedido)}</b><div class="s">NF ${esc(x.nf || "—")}</div></td><td>${esc(x._link)}</td><td>${esc([x.cidade, x.uf].filter(Boolean).join(" / "))}</td>
      <td class="num">${br(x.prometido)}</td><td class="num ${x.atraso ? "ruim" : ""}">${x.atraso ? x.atraso + " d" : "—"}</td><td>${esc(x.micro || "")}</td>
      <td>${x.em ? `<b>${esc(x.motivo || "—")}</b>${x.nova_data ? " · nova data " + br(x.nova_data) : " · sem data"}${x.obs ? `<div class="s">${esc(String(x.obs).slice(0, 140))}</div>` : ""}<div class="s">${quando(x.em)}</div>` : `<span class="s">nenhum retorno pelo link</span>`}</td>
      <td class="lka-faz ${x.b === "multi" ? "ajudar" : x.b === "ok" ? "ok" : x.b === "critico" ? "cobrar crit" : "cobrar"}">${esc(x.faz)}</td></tr>`).join("")
      + (V.length > 300 ? `<tr><td colspan="8" class="s">Mostrando 300 de ${fmt(V.length)}: use o ↗ do card para a lista completa.</td></tr>` : "")
      || `<tr><td colspan="8" class="vazio">Nenhum pedido aqui. 🎉</td></tr>`;
  }
  $("lka-transp").addEventListener("change", () => { lkaAss = ""; desenharAgir(); });
  $("lka-cards").addEventListener("click", (e) => { const ab = e.target.closest("[data-lka-abre]");
    if (ab) { const k = ab.dataset.lkaAbre, n = LKA.find((x) => x[0] === k)[1]; return abrirModal(`Onde agir · ${n}`, lkaDados.filter((x) => x.b === k), [...COLS_P, ["O que fazer", (r) => r.faz]]); }
    const t = e.target.closest("[data-lka-t]"); if (t) { $("lka-transp").value = t.dataset.lkaT; lkaAss = ""; return desenharAgir(); }
    const c = e.target.closest("[data-lka]"); if (c) { lkaSel = c.dataset.lka; lkaAss = ""; desenharAgir(); } });
  setInterval(() => { if (document.hidden) return; try { desenharHoje(); desenharAgir(); } catch (_) {} }, 5000);
  // carrega quando o Preventivo estiver aberto (a base já carregada dá os nomes das transportadoras e os pendentes)
  let tentou = false, ultima = 0;
  const tick = () => {
    if ((!$("lk-box").offsetParent && $("pagina-reclame").hidden) || !window.__sb || !base().length) return;
    if (!tentou || (!novo && Date.now() - ultima > 120000 && document.activeElement !== $("lk-transp"))) { tentou = true; ultima = Date.now(); carregar(); }
  };
  setInterval(tick, 3000);
})();
