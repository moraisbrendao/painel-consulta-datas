// 📅 Transportadoras › "Vence hoje: entregou ou virou atraso?" (Brenda 14/12)
// Universo: pedidos da base (filtros do topo) com data PROMETIDA ao cliente (prev_original) no dia escolhido, sem cancelados.
// Entregue no prazo = data de entrega até o dia; entregue com atraso = depois; sem entrega = pendente (dia de hoje) ou virou atraso (dia passado).
// O arquivo da Intelipost (intelipost_fechados) completa quem a base ainda não mostra como entregue/cancelado. Motivo = micro status + retorno (E-loggia/link).
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => Number(n || 0).toLocaleString("pt-BR");
  const pct = (a, b) => (b ? Math.round((a / b) * 100) + "%" : "—");
  const hojeISO = () => { const d = new Date(Date.now() - 3 * 3600e3); return d.toISOString().slice(0, 10); };
  const somaDia = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const br = (iso) => (iso ? iso.slice(8, 10) + "/" + iso.slice(5, 7) : "");
  const d10 = (v) => (v ? String(v).slice(0, 10) : "");
  let todas = [], dia = hojeISO(), sel = "nao", tpSel = "", fech = new Map(), fechChave = "", pend = 0, lista = [];

  function montar() {
    if ($("vh")) return; const ancora = $("t-cards"); if (!ancora) return;
    ancora.insertAdjacentHTML("afterend", `<section class="cartao" id="vh">
      <div class="cartao-topo"><div><h2>📅 Vence hoje: entregou ou virou atraso?</h2>
        <p class="sub">Pedidos com <b>data prometida ao cliente</b> no dia escolhido (sem cancelados). Os filtros do topo valem aqui. Clique num card ou numa transportadora para ver os pedidos.</p>
        <p class="info-base" id="vh-info"></p></div>
        <div class="acoes-robo vh-dias"><button type="button" class="btn contorno" data-vh-d="-1">Ontem</button><button type="button" class="btn contorno" data-vh-d="0">Hoje</button><button type="button" class="btn contorno" data-vh-d="1">Amanhã</button><input type="date" id="vh-data" aria-label="Dia"><button type="button" class="btn contorno" id="vh-xls">Baixar Excel</button></div></div>
      <div class="kpis vh-cards" id="vh-cards"></div>
      <div class="vh-grade"><div><h3>Por transportadora</h3><div class="tabela-wrap"><table class="tabela-pedidos vh-tab"><thead><tr><th>Transportadora</th><th class="num">Vencem</th><th class="num">Entregues no prazo</th><th class="num">% no prazo</th><th class="num" id="vh-th-nao">Não entregues</th><th class="num">Com nova data</th><th>Principal motivo</th></tr></thead><tbody id="vh-tp"></tbody></table></div></div>
        <div><h3>Por que não entregou</h3><p class="sub">Micro status dos que não foram entregues (motivo da transportadora no rastreio).</p><div id="vh-mot"></div>
          <h3 class="vh-h3b">Retorno da transportadora</h3><div id="vh-ret"></div></div></div>
      <h3 id="vh-lista-tit"></h3><div class="tabela-wrap vh-lista"><table class="tabela-pedidos"><thead><tr><th>Pedido / NF</th><th>Transportadora</th><th>Cidade/UF</th><th>Prometido</th><th>Entrega</th><th>Micro status</th><th>Retorno</th></tr></thead><tbody id="vh-linhas"></tbody></table></div>
    </section>`);
    $("vh").addEventListener("click", (e) => {
      const d = e.target.closest("[data-vh-d]"); if (d) { dia = somaDia(hojeISO(), +d.dataset.vhD); return agenda(); }
      const c = e.target.closest("[data-vh-c]"); if (c) { sel = c.dataset.vhC; return desenhar(); }
      const t = e.target.closest("[data-vh-t]"); if (t) { tpSel = tpSel === t.dataset.vhT ? "" : t.dataset.vhT; return desenhar(); }
      const r = e.target.closest("tr[data-pedido]"); if (r && window.__abrirDetalhe) window.__abrirDetalhe(r.dataset.pedido);
    });
    $("vh-data").addEventListener("change", (e) => { if (e.target.value) { dia = e.target.value; agenda(); } });
    $("vh-xls").addEventListener("click", excel);
  }

  async function carregarFech(peds) {   // entregues/cancelados no último "Enviar Intelipost" que a base ainda não mostra
    const k = dia + "|" + peds.length; if (k === fechChave || !window.__sb) return; fechChave = k; const m = new Map();
    try { for (let i = 0; i < peds.length; i += 300) { const { data } = await window.__sb.from("intelipost_fechados").select("pedido,status").in("pedido", peds.slice(i, i + 300)); (data || []).forEach((r) => m.set(r.pedido, r.status || "")); } } catch (_) {}
    fech = m; desenhar();
  }

  function classifica(p) {
    const st = String(p.status || "").trim();   // Brenda 14/12: mesmos números do gráfico de Produtividade → só a base
    if (/^cancel/i.test(st)) return "canc";
    const ent = d10(p.entrega);
    if (/^entreg/i.test(st)) { if (!ent) return "ok_sd"; return ent <= dia ? "ok" : "atr_ent"; }
    return "nao";
  }
  const retorno = (p) => { const t = window.__tratDe ? window.__tratDe(p.pedido) : null; if (!t) return null;
    const nd = d10(t.nova_data); return { nd, obs: String(t.observacao || "").trim(), fonte: t.nova_data_fonte || "" }; };

  function base() {
    return todas.filter((p) => d10(p.prevOrig || p.prev) === dia).map((p) => ({ ...p, _c: classifica(p), _r: retorno(p) })).filter((p) => p._c !== "canc");
  }

  function desenhar() {
    if (!$("vh")) return;
    $("vh-data").value = dia;
    document.querySelectorAll("#vh [data-vh-d]").forEach((b) => b.classList.toggle("amarelo", somaDia(hojeISO(), +b.dataset.vhD) === dia));
    const hoje = hojeISO(), passado = dia < hoje, futuro = dia > hoje;
    const B0 = todas.filter((p) => d10(p.prevOrig || p.prev) === dia);
    const canc = B0.filter((p) => classifica(p) === "canc").length;
    const B = base(), BT = tpSel ? B.filter((p) => (p.transp || "—") === tpSel) : B;
    const n = (c) => BT.filter((p) => (Array.isArray(c) ? c.includes(p._c) : p._c === c)).length;
    const okN = n(["ok", "ok_sd"]), atrEnt = n("atr_ent"), nao = n("nao"), comND = BT.filter((p) => p._c === "nao" && p._r && p._r.nd && p._r.nd > dia).length;
    const naoRot = passado ? "Virou atraso" : futuro ? "Ainda não entregues" : "Ainda não entregues hoje";
    $("vh-info").textContent = `Dia ${br(dia)}${tpSel ? " · " + tpSel : ""} · ${fmt(BT.length)} pedidos com prometido nesse dia${canc ? ` · ${fmt(canc)} cancelado(s) fora da conta` : ""}. Mesma regra do gráfico de Produtividade (status da base "Carregar planilha").`;
    $("vh-th-nao").textContent = passado ? "Viraram atraso" : "Não entregues";
    const C = [["todos", "Vencem no dia", BT.length, "prometido ao cliente", ""], ["ok", "Entregues no prazo", okN, `${pct(okN, BT.length)} do dia`, "verde"],
      ["nao", naoRot, nao, passado ? `${pct(nao, BT.length)} · ${fmt(comND)} com nova data` : `${fmt(comND)} já com nova data`, "vermelho"],
      ["atr_ent", "Entregues depois do dia", atrEnt, "entregaram com atraso", "laranja"], ["semret", "Sem retorno", BT.filter((p) => p._c === "nao" && !(p._r && (p._r.nd || p._r.obs))).length, "não entregues sem nova data nem observação", "roxo"]];
    $("vh-cards").innerHTML = C.map(([k, r, v, s, cor]) => `<button type="button" class="kpi ${cor}${sel === k ? " ativa" : ""}" data-vh-c="${k}"><span class="kpi-rot">${r}</span><b class="kpi-num">${fmt(v)}</b><small>${s}</small></button>`).join("");
    // por transportadora (sempre todas, para escolher)
    const porT = new Map(); B.forEach((p) => { const t = p.transp || "—"; if (!porT.has(t)) porT.set(t, []); porT.get(t).push(p); });
    const topMot = (xs) => { const m = new Map(); xs.filter((p) => p._c === "nao").forEach((p) => { const k = p.micro || "sem micro status"; m.set(k, (m.get(k) || 0) + 1); }); const o = [...m.entries()].sort((a, b) => b[1] - a[1])[0]; return o ? `${o[0]} (${o[1]})` : "—"; };
    $("vh-tp").innerHTML = [...porT.entries()].sort((a, b) => b[1].length - a[1].length).map(([t, xs]) => { const ok = xs.filter((p) => p._c === "ok" || p._c === "ok_sd").length, na = xs.filter((p) => p._c === "nao").length, nd = xs.filter((p) => p._c === "nao" && p._r && p._r.nd && p._r.nd > dia).length, pc = xs.length ? ok / xs.length : 0;
      return `<tr class="vh-tr${tpSel === t ? " ativa" : ""}" data-vh-t="${esc(t)}"><td><b>${esc(t)}</b></td><td class="num">${fmt(xs.length)}</td><td class="num">${fmt(ok)}</td><td class="num"><span class="chip ${pc >= 0.95 ? "verde" : pc >= 0.8 ? "ambar" : "vermelho"}">${pct(ok, xs.length)}</span></td><td class="num">${na ? `<b class="txt-verm">${fmt(na)}</b>` : "0"}</td><td class="num">${fmt(nd)}</td><td class="s">${esc(topMot(xs))}</td></tr>`; }).join("") || `<tr><td colspan="7" class="vazio">Nenhum pedido com prometido em ${br(dia)}.</td></tr>`;
    // motivos
    const N = BT.filter((p) => p._c === "nao"), mm = new Map(); N.forEach((p) => { const k = p.micro || "sem micro status"; mm.set(k, (mm.get(k) || 0) + 1); });
    const mx = Math.max(1, ...mm.values());
    $("vh-mot").innerHTML = N.length ? [...mm.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `<div class="vh-bar"><span>${esc(k)}</span><i style="width:${Math.round((v / mx) * 100)}%"></i><b>${fmt(v)}</b></div>`).join("") : `<p class="s">Nenhum pedido sem entrega.</p>`;
    const rNd = N.filter((p) => p._r && p._r.nd && p._r.nd > dia).length, rObs = N.filter((p) => p._r && !(p._r.nd && p._r.nd > dia) && (p._r.obs || p._r.nd)).length, rSem = N.length - rNd - rObs;
    $("vh-ret").innerHTML = N.length ? [["Com nova data informada", rNd, "verde"], ["Só observação / data vencida", rObs, "ambar"], ["Sem retorno", rSem, "vermelho"]].map(([r, v, c]) => `<div class="vh-ret"><span class="chip ${c}">${fmt(v)}</span> ${r} <span class="s">(${pct(v, N.length)})</span></div>`).join("") : "";
    // lista
    const filtro = { todos: () => true, ok: (p) => p._c === "ok" || p._c === "ok_sd", nao: (p) => p._c === "nao", atr_ent: (p) => p._c === "atr_ent", semret: (p) => p._c === "nao" && !(p._r && (p._r.nd || p._r.obs)) }[sel] || (() => true);
    lista = BT.filter(filtro);
    $("vh-lista-tit").textContent = `${C.find((c) => c[0] === sel)[1]} · ${fmt(lista.length)} pedido(s)${tpSel ? " · " + tpSel : ""}`;
    $("vh-linhas").innerHTML = lista.slice(0, 300).map((p) => `<tr data-pedido="${esc(p.pedido)}" class="clicavel"><td><b>${esc(p.pedido)}</b><div class="s">NF ${esc(p.nf)}${p.serie ? "-" + esc(p.serie) : ""}</div></td><td>${esc(p.transp || "—")}</td><td>${esc([p.cidade, p.uf].filter(Boolean).join(" / "))}</td><td>${br(d10(p.prevOrig))}</td>
      <td>${p.entrega ? br(d10(p.entrega)) : p._c === "ok_sd" ? '<span class="s">entregue (sem data na base)</span>' : "—"}</td><td>${esc(p.micro || "")}</td>
      <td>${p._r ? `${p._r.nd ? `<b>${br(p._r.nd)}</b> ` : ""}<span class="s">${esc(p._r.obs.slice(0, 120))}</span>` : '<span class="s">sem retorno</span>'}</td></tr>`).join("") + (lista.length > 300 ? `<tr><td colspan="7" class="s">… mais ${fmt(lista.length - 300)} no Excel</td></tr>` : "");
  }

  function excel() {
    if (!window.XLSX || !lista.length) return;
    const rot = { ok: "Entregue no prazo", ok_sd: "Entregue (sem data)", atr_ent: "Entregue depois do dia", nao: dia < hojeISO() ? "Virou atraso" : "Não entregue" };
    const L = [["Pedido", "NF", "Transportadora", "Cidade", "UF", "Prometido", "Entrega", "Situação", "Micro status", "Nova data (retorno)", "Observação"]]
      .concat(lista.map((p) => [p.pedido, p.nf + (p.serie ? "-" + p.serie : ""), p.transp || "", p.cidade || "", p.uf || "", br(d10(p.prevOrig)), p.entrega ? br(d10(p.entrega)) : "", rot[p._c] || "", p.micro || "", p._r && p._r.nd ? br(p._r.nd) : "", p._r ? p._r.obs : ""]));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(L), "Vence " + br(dia).replace("/", "-")); XLSX.writeFile(wb, `vence-${dia}.xlsx`);
  }
  function agenda() { cancelAnimationFrame(pend); pend = requestAnimationFrame(desenhar); }
  const antigo = window.__tpa;
  window.__vh = (L) => { montar(); todas = L || []; if ($("pagina-transp") && $("pagina-transp").hidden) return; agenda(); };
  // reaproveita o gancho do desenharTransp (window.__tpa) sem mexer no app.js
  window.__tpa = function (L) { let r; if (antigo) r = antigo(L); try { window.__vh(L); } catch (_) {} return r; };   // vh fica logo abaixo dos cards
})();
