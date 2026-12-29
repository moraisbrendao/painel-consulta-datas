// Transportadoras › 📤 Saídas por transportadora por dia (Brenda 29/12): quantos pedidos foram faturados por transportadora em cada dia.
// Data = DATA DE FATURAMENTO da base (extra.faturamento). Sem cancelados. Os filtros do topo valem aqui. VM e Tempo Justo = uma só.
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => Number(n || 0).toLocaleString("pt-BR");
  const norm = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim();
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const br = (s) => (s ? s.slice(0, 10).split("-").reverse().join("/") : "");
  const SEM = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  const tNome = (r) => { const b = (window.__nomeTranspBase ? window.__nomeTranspBase(r.transp) : r.transp) || r.transp || "(sem transportadora)"; return /TEMPO JUSTO|^VM\b|VM TRANSPORTES/.test(norm(b)) ? "VM / Tempo Justo" : b; };
  const abrir = (tit, L) => window.__abrirListaCard && window.__abrirListaCard(`${tit} (${L.length})`, L, window.__excelG ? () => window.__excelG(L, tit) : null);
  const LISTAS = new Map(); let nL = 0; const guarda = (L) => { const k = "x" + ++nL; LISTAS.set(k, L); return k; };
  const cel = (n, L, tit, cls = "num") => (n ? `<td class="${cls} clic" data-sdl="${guarda(L)}" data-sdt="${esc(tit)}">${fmt(n)}</td>` : `<td class="${cls} sd-zero">·</td>`);
  let linhas = [], de = "", ate = "", ordem = "tot", ult = null;
  try { ordem = localStorage.getItem("painel.sd.ordem") || "tot"; } catch (_) {}
  function padrao() { const h = new Date(); ate = iso(h); const d = new Date(h); d.setDate(d.getDate() - 14); de = iso(d); }

  function montar() {
    if ($("sd-box")) return true;
    const ancora = $("t-cards"); if (!ancora) return false;
    padrao();
    ancora.insertAdjacentHTML("afterend", `<section class="cartao" id="sd-box">
      <div class="cartao-topo"><div><h2>📤 Saídas por transportadora por dia</h2>
        <p class="sub">Quantos pedidos cada transportadora recebeu por dia, pela <b>data de faturamento</b> da base (sem cancelados). Os filtros do topo valem aqui. Clique num número para ver os pedidos.</p></div>
        <div class="acoes-robo"><label class="lbl-linha">De <input type="date" id="sd-de"></label><label class="lbl-linha">Até <input type="date" id="sd-ate"></label>
          <button class="btn" id="sd-7" type="button">7 dias</button><button class="btn" id="sd-mes" type="button">Este mês</button>
          <button class="btn" id="sd-excel" type="button">⬇ Excel</button></div></div>
      <div class="kpis tpa-kpis" id="sd-k"></div>
      <div class="tabela-wrap tabela-alta"><table class="tabela-range" id="sd-tab"><thead id="sd-h"></thead><tbody id="sd-l"></tbody><tfoot id="sd-f"></tfoot></table></div>
      <p class="sub tpa-nota" id="sd-info"></p>
    </section>`);
    $("sd-de").value = de; $("sd-ate").value = ate;
    $("sd-de").addEventListener("change", () => { de = $("sd-de").value || de; desenhar(); });
    $("sd-ate").addEventListener("change", () => { ate = $("sd-ate").value || ate; desenhar(); });
    $("sd-7").addEventListener("click", () => { const h = new Date(); ate = iso(h); const d = new Date(h); d.setDate(d.getDate() - 6); de = iso(d); $("sd-de").value = de; $("sd-ate").value = ate; desenhar(); });
    $("sd-mes").addEventListener("click", () => { const h = new Date(); ate = iso(h); de = iso(new Date(h.getFullYear(), h.getMonth(), 1)); $("sd-de").value = de; $("sd-ate").value = ate; desenhar(); });
    $("sd-excel").addEventListener("click", excel);
    $("sd-box").addEventListener("click", (e) => {
      const o = e.target.closest("th[data-sdo]"); if (o) { ordem = o.dataset.sdo; try { localStorage.setItem("painel.sd.ordem", ordem); } catch (_) {} return desenhar(); }
      const c = e.target.closest("[data-sdl]"); if (c) return abrir(c.dataset.sdt, LISTAS.get(c.dataset.sdl) || []);
    });
    return true;
  }
  function diasDoPeriodo() {
    const out = []; if (!de || !ate || de > ate) return out;
    const d = new Date(de + "T12:00:00"), fim = new Date(ate + "T12:00:00");
    while (d <= fim && out.length < 62) { out.push(iso(d)); d.setDate(d.getDate() + 1); }
    return out;
  }
  function calcular() {
    const D = diasDoPeriodo(), set = new Set(D), por = new Map(), semFat = [];
    let tot = 0;
    for (const r of linhas) {
      if (r._sit === "cancelado" || /^CANCELAD/.test(norm(r.status))) continue;
      const f = r.fat ? String(r.fat).slice(0, 10) : "";
      if (!f) { if (r.criado && String(r.criado).slice(0, 10) >= de && String(r.criado).slice(0, 10) <= ate) semFat.push(r); continue; }
      if (!set.has(f)) continue;
      const t = tNome(r); let x = por.get(t); if (!x) por.set(t, (x = { t, tot: 0, dia: new Map() }));
      x.tot++; tot++; const L = x.dia.get(f) || []; L.push(r); x.dia.set(f, L);
    }
    const uteis = D.filter((d) => { const w = new Date(d + "T12:00:00").getDay(); return w && w !== 6; }).length || 1;
    const T = [...por.values()].map((x) => ({ ...x, med: x.tot / uteis, pico: Math.max(0, ...[...x.dia.values()].map((L) => L.length)) }));
    const ord = { tot: (a, b) => b.tot - a.tot, nome: (a, b) => a.t.localeCompare(b.t, "pt-BR"), med: (a, b) => b.med - a.med, pico: (a, b) => b.pico - a.pico }[ordem] || ((a, b) => b.tot - a.tot);
    T.sort((a, b) => ord(a, b) || b.tot - a.tot);
    return { D, T, tot, uteis, semFat };
  }
  function desenhar() {
    if (!montar()) return;
    LISTAS.clear();
    const R = (ult = calcular()), { D, T, tot, uteis, semFat } = R, hojeS = iso(new Date());
    const porDia = D.map((d) => T.flatMap((x) => x.dia.get(d) || []));
    const maxDia = Math.max(0, ...porDia.map((L) => L.length)), iMax = porDia.findIndex((L) => L.length === maxDia && maxDia);
    $("sd-k").innerHTML = `<div class="kpi"><span class="kpi-rot">Pedidos faturados</span><b class="kpi-num">${fmt(tot)}</b><small>${br(de)} a ${br(ate)}</small></div>
      <div class="kpi"><span class="kpi-rot">Média por dia útil</span><b class="kpi-num">${fmt(Math.round(tot / uteis))}</b><small>${uteis} dias úteis no período</small></div>
      <div class="kpi"><span class="kpi-rot">Dia com mais saídas</span><b class="kpi-num">${maxDia ? fmt(maxDia) : "—"}</b><small>${iMax >= 0 ? br(D[iMax]) : ""}</small></div>
      <div class="kpi"><span class="kpi-rot">Transportadoras</span><b class="kpi-num">${fmt(T.length)}</b><small>com saída no período</small></div>`;
    const th = (k, txt, cls = "") => `<th data-sdo="${k}" class="${cls} ord${ordem === k ? " ativo" : ""}">${txt}</th>`;
    $("sd-h").innerHTML = `<tr>${th("nome", "Transportadora")}${th("tot", "Total", "num")}${th("med", "Média/dia útil", "num")}${th("pico", "Maior dia", "num")}${D.map((d) => {
      const w = new Date(d + "T12:00:00").getDay(); return `<th class="num${w === 0 || w === 6 ? " sd-fds" : ""}${d === hojeS ? " sd-hoje" : ""}">${d.slice(8, 10)}/${d.slice(5, 7)}<br><small>${SEM[w]}</small></th>`; }).join("")}</tr>`;
    $("sd-l").innerHTML = T.length ? T.map((x) => `<tr><td>${esc(x.t)}</td>${cel(x.tot, D.flatMap((d) => x.dia.get(d) || []), `${x.t} · faturados de ${br(de)} a ${br(ate)}`, "num forte")}<td class="num">${x.med.toFixed(1).replace(".", ",")}</td><td class="num">${fmt(x.pico)}</td>${D.map((d) => { const L = x.dia.get(d) || []; return cel(L.length, L, `${x.t} · faturados em ${br(d)}`); }).join("")}</tr>`).join("")
      : `<tr><td colspan="${4 + D.length}" class="vazio">Nenhum pedido faturado no período (confira as datas e os filtros do topo).</td></tr>`;
    $("sd-f").innerHTML = T.length ? `<tr class="sd-total"><td>Total do dia</td>${cel(tot, porDia.flat(), `Todas · faturados de ${br(de)} a ${br(ate)}`, "num forte")}<td class="num">${(tot / uteis).toFixed(1).replace(".", ",")}</td><td class="num">${fmt(maxDia)}</td>${porDia.map((L, i) => cel(L.length, L, `Todas · faturados em ${br(D[i])}`, "num forte")).join("")}</tr>` : "";
    $("sd-info").innerHTML = `Data usada: <b>data de faturamento</b> da base. ${semFat.length ? `<span class="clic" data-sdl="${guarda(semFat)}" data-sdt="Criados no período sem data de faturamento">${fmt(semFat.length)} pedidos criados no período ainda sem data de faturamento</span> não entram na conta.` : ""} Sábados e domingos aparecem em cinza.`;
  }
  function excel() {
    if (!ult || !window.XLSX) return;
    const { D, T } = ult;
    const res = [["Transportadora", "Total", "Média por dia útil", "Maior dia", ...D.map(br)]];
    T.forEach((x) => res.push([x.t, x.tot, +x.med.toFixed(1), x.pico, ...D.map((d) => (x.dia.get(d) || []).length)]));
    res.push(["Total do dia", ult.tot, +(ult.tot / ult.uteis).toFixed(1), "", ...D.map((d) => T.reduce((a, x) => a + (x.dia.get(d) || []).length, 0))]);
    const ped = [["Data de faturamento", "Transportadora", "Pedido", "NF", "Canal", "UF", "Cidade", "Status Intelipost"]];
    T.forEach((x) => D.forEach((d) => (x.dia.get(d) || []).forEach((r) => ped.push([br(d), x.t, r.pedido, r.serie ? `${r.nf}-${r.serie}` : r.nf, r.canal || "", r.uf || "", r.cidade || "", r.status || ""]))));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(res), "Por dia"); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(ped), "Pedidos");
    XLSX.writeFile(wb, `saidas_por_transportadora_${de}_a_${ate}.xlsx`);
  }
  window.__saidas = (L) => { linhas = L || []; desenhar(); };
})();
