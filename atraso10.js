// Preventivo › 🎯 Atrasos +10 dias (Brenda 01/12): controle diário dos pedidos em aberto com mais de 10 dias de atraso sobre o prometido.
// Atraso = hoje − data prometida ao cliente (prev_original; sem ela, previsão Intelipost), em dias corridos.
// Entrou no dia D = atraso chegou a 11 em D (D − prometida = 11). Saiu no dia D = entregue em D com mais de 10 dias de atraso.
// Histórico reconstruído pela base completa (entregues com data de entrega), sem tabela nova.
(function () {
  const $ = (id) => document.getElementById(id);
  if (!$("pagina-a10")) return;
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
  const fmt = (n) => Number(n || 0).toLocaleString("pt-BR");
  const br = (d) => { const m = String(d || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ""; };
  const brc = (d) => { const m = String(d || "").match(/^\d{4}-(\d{2})-(\d{2})/); return m ? `${m[2]}/${m[1]}` : ""; };
  const hojeISO = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
  const DIA = 864e5, dnum = (iso) => Math.floor(Date.parse(String(iso).slice(0, 10) + "T12:00:00Z") / DIA), diso = (n) => new Date(n * DIA).toISOString().slice(0, 10);
  const toast = (msg, erro) => { const t = $("toast"); if (!t) return alert(msg); t.textContent = msg; t.classList.toggle("erro", !!erro); t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), erro ? 6000 : 3500); };
  const transpK = (n) => { const b = (window.__nomeTranspBase ? window.__nomeTranspBase(n) : n) || n || "(sem transportadora)"; return /TEMPO JUSTO|^VM\b|VM TRANSPORTES/.test(norm(b)) ? "VM / Tempo Justo" : b; };

  let A = [], S = [], G = [], H = 0, card = "todos", per = 30, pag = 1, ordT = { k: "n", dir: -1 }, faixaSel = null, carregado = false;
  const POR_PAG = 50;
  const FAIXAS = [["11–15 dias", 11, 15], ["16–30 dias", 16, 30], ["31–60 dias", 31, 60], ["61+ dias", 61, 1e9]];

  // ---------- botão no Preventivo / voltar ----------
  const irA10 = () => { const b = document.querySelector('.menu-item[data-pagina="a10"]'); if (b) b.click(); const p = document.querySelector('.menu-item[data-pagina="preventivo"]'); if (p) p.classList.add("ativo"); };
  $("btn-pv-a10").addEventListener("click", irA10);
  $("a10-voltar").addEventListener("click", () => { const p = document.querySelector('.menu-item[data-pagina="preventivo"]'); if (p) p.click(); });

  async function dados() {
    let g = window.__gDados && window.__gDados();
    if (!g || !g.length) { if (window.__carregarGerencial) window.__carregarGerencial(); for (let i = 0; i < 120 && !(g && g.length); i++) { await new Promise((ok) => setTimeout(ok, 500)); g = window.__gDados && window.__gDados(); } }
    const b = window.__basePainel ? window.__basePainel(true) : [];
    return { g: g || [], b: b || [] };
  }
  async function carregar() {
    $("a10-info").textContent = "Carregando a base…";
    const { g, b } = await dados();
    if (!b.length) { $("a10-info").textContent = "A base ainda está carregando. Abra a página de novo em alguns segundos."; return; }
    const hoje = hojeISO(); H = dnum(hoje);
    // pedidos em aberto hoje (base aberta, com as tratativas)
    const todos = b.filter((p) => !p.entregue_ip).map((p) => {
      const prom = p.prev_original || p.prev_atual; if (!prom) return null;
      const atr = H - dnum(prom), t = p._t || {}, nova = t.nova_data ? String(t.nova_data).slice(0, 10) : null;
      return { p, pedido: p.pedido, nf: p.nf, transp: transpK(p.transportadora), uf: p.uf || "", cidade: p.cidade || "", canal: p.canal || "", micro: p.micro_status || "", prom, atr, nova, obs: t.observacao || "", parado: p._parado };
    }).filter(Boolean);
    A = todos.filter((x) => x.atr > 10);
    A.vai = todos.filter((x) => x.atr >= 8 && x.atr <= 10);
    // base completa (com entregues) para histórico e saídas
    G = g.filter((r) => !/^CANCELAD/i.test(r.status || "")).map((r) => {
      const prom = r.prevOrig || r.prev; if (!prom) return null;
      const ent = /^ENTREGUE/i.test(r.status || "") && r.entrega ? dnum(r.entrega) : null;
      return { r, pn: dnum(prom), ent, transp: transpK(r.transp), uf: r.uf || "", canal: r.canal || "" };
    }).filter(Boolean);
    S = G.filter((x) => x.ent !== null && x.ent >= H - 1 && x.ent - x.pn > 10);
    carregado = true;
    const opts = (id, vals, todosTxt) => { const v = $(id).value; $(id).innerHTML = `<option value="">${todosTxt}</option>` + [...new Set(vals.filter(Boolean))].sort((a, z) => a.localeCompare(z)).map((x) => `<option${x === v ? " selected" : ""}>${esc(x)}</option>`).join(""); };
    opts("a10-transp", A.concat(A.vai).map((x) => x.transp), "Todas"); opts("a10-canal", A.map((x) => x.canal), "Todos"); opts("a10-uf", A.map((x) => x.uf), "Todas");
    $("pv-a10-n").textContent = A.length ? `· ${fmt(A.length)}` : "";
    $("a10-info").textContent = `${fmt(A.length)} pedidos em aberto com mais de 10 dias de atraso · base ${new Date().toLocaleDateString("pt-BR")} · ${fmt(A.vai.length)} vão entrar nos próximos 3 dias`;
    desenhar();
  }

  // ---------- filtros ----------
  const fT = () => $("a10-transp").value, fC = () => $("a10-canal").value, fU = () => $("a10-uf").value;
  const passaA = (x) => { const q = norm($("a10-busca").value);
    if (fT() && x.transp !== fT()) return false; if (fC() && x.canal !== fC()) return false; if (fU() && x.uf !== fU()) return false;
    if (q && !norm(x.nf).includes(q) && !norm(x.pedido).includes(q)) return false; return true; };
  const passaG = (x) => (!fT() || x.transp === fT()) && (!fC() || x.canal === fC()) && (!fU() || x.uf === fU());
  const sitDe = (x) => { const hoje = diso(H); if (x.atr === 11) return ["entrou", "Entrou hoje", "ambar"]; if (!x.nova) return ["semret", "Sem nova data", "roxo"]; if (x.nova < hoje) return ["quebrou", "Promessa quebrada", "vermelho"]; return ["comdata", "Nova data " + brc(x.nova), "verde"]; };
  function listaCard(k) {
    const F = A.filter(passaA), hoje = diso(H);
    if (k === "todos") return F;
    if (k === "entrou") return F.filter((x) => x.atr === 11);
    if (k === "vai") return A.vai.filter(passaA);
    if (k === "semret") return F.filter((x) => !x.nova);
    if (k === "quebrou") return F.filter((x) => x.nova && x.nova < hoje);
    return [];
  }

  // ---------- tela ----------
  function desenhar() {
    if (!carregado) return;
    const F = A.filter(passaA), SF = S.filter(passaG), GF = G.filter(passaG);
    const totalEm = (d) => GF.reduce((n, x) => n + ((x.ent === null || x.ent > d) && d - x.pn > 10 ? 1 : 0), 0);
    const t7 = totalEm(H - 7), t30 = totalEm(H - 30);
    const var7 = F.length - t7;
    const cards = { todos: F.length, entrou: listaCard("entrou").length, saiu: SF.length, vai: listaCard("vai").length, semret: listaCard("semret").length, quebrou: listaCard("quebrou").length };
    document.querySelectorAll("#a10-cards [data-a10]").forEach((b) => { b.querySelector(".kpi-num").textContent = fmt(cards[b.dataset.a10]); b.classList.toggle("ativo", b.dataset.a10 === card); });
    document.querySelector('#a10-cards [data-a10="todos"] small').innerHTML = `${var7 > 0 ? "▲ +" : var7 < 0 ? "▼ " : ""}${fmt(var7)} vs 7 dias atrás (${fmt(t7)}) · 30 dias atrás: ${fmt(t30)}`;
    grafico(GF); tabelaTransp(); faixas(F); lista();
  }
  function serie(GF) {
    const L = [];
    for (let d = H - per + 1; d <= H; d++) {
      let tot = 0, ent = 0, sai = 0;
      for (const x of GF) { const a = d - x.pn, aberto = x.ent === null || x.ent > d;
        if (aberto && a > 10) tot++; if (aberto && a === 11) ent++; if (x.ent === d && a > 10) sai++; }
      L.push({ d, tot, ent, sai });
    }
    return L;
  }
  function grafico(GF) {
    const L = serie(GF), W = 980, Hh = 260, pl = 44, pr = 16, pt = 22, pb = 34, n = L.length;
    const maxT = Math.max(1, ...L.map((x) => x.tot)), maxB = Math.max(1, ...L.map((x) => Math.max(x.ent, x.sai)));
    const xw = (W - pl - pr) / n, X = (i) => pl + i * xw + xw / 2;
    const yT = (v) => pt + (Hh - pt - pb) * (1 - v / (maxT * 1.1)), bandaB = (Hh - pt - pb) * 0.38, yB = (v) => Hh - pb - (bandaB * v) / maxB;
    const bw = Math.max(2, Math.min(14, xw / 2 - 2)), rot = n <= 31;
    let s = `<svg viewBox="0 0 ${W} ${Hh}" class="a10-svg" role="img" aria-label="Evolução diária dos atrasados +10 dias">`;
    [0, 0.5, 1].forEach((f) => { const v = Math.round(maxT * 1.1 * f), y = yT(v); s += `<line x1="${pl}" x2="${W - pr}" y1="${y}" y2="${y}" class="a10-grade"/><text x="${pl - 6}" y="${y + 4}" class="a10-eixo" text-anchor="end">${fmt(v)}</text>`; });
    L.forEach((p, i) => {
      s += `<rect x="${X(i) - bw - 1}" y="${yB(p.ent)}" width="${bw}" height="${Hh - pb - yB(p.ent)}" class="a10-ent"><title>${brc(diso(p.d))}: entraram ${p.ent}</title></rect>`;
      s += `<rect x="${X(i) + 1}" y="${yB(p.sai)}" width="${bw}" height="${Hh - pb - yB(p.sai)}" class="a10-sai"><title>${brc(diso(p.d))}: saíram ${p.sai}</title></rect>`;
      if (rot && p.ent) s += `<text x="${X(i) - bw / 2 - 1}" y="${yB(p.ent) - 3}" class="a10-rot ent" text-anchor="middle">${p.ent}</text>`;
      if (rot && p.sai) s += `<text x="${X(i) + bw / 2 + 1}" y="${yB(p.sai) - 3}" class="a10-rot sai" text-anchor="middle">${p.sai}</text>`;
      if (n <= 31 ? i % (n > 20 ? 2 : 1) === 0 || i === n - 1 : i % 7 === 0 || i === n - 1) s += `<text x="${X(i)}" y="${Hh - pb + 16}" class="a10-eixo" text-anchor="middle">${brc(diso(p.d))}</text>`;
    });
    s += `<polyline points="${L.map((p, i) => `${X(i)},${yT(p.tot)}`).join(" ")}" class="a10-linha"/>`;
    L.forEach((p, i) => { s += `<circle cx="${X(i)}" cy="${yT(p.tot)}" r="3" class="a10-ponto"><title>${brc(diso(p.d))}: ${p.tot} atrasados +10</title></circle>`; if (rot && (i === n - 1 || i === 0 || i % 5 === 0)) s += `<text x="${X(i)}" y="${yT(p.tot) - 8}" class="a10-rot tot" text-anchor="middle">${fmt(p.tot)}</text>`; });
    s += `</svg>`;
    const ini = L[0], fim = L[n - 1], somaE = L.reduce((a, p) => a + p.ent, 0), somaS = L.reduce((a, p) => a + p.sai, 0);
    $("a10-graf").innerHTML = `<div class="a10-leg"><span><i class="lg-linha"></i>Atrasados +10 dias (total do dia)</span><span><i class="lg-ent"></i>Entraram</span><span><i class="lg-sai"></i>Saíram (entregues)</span></div>${s}
      <p class="s a10-res">Em ${per} dias: total foi de <b>${fmt(ini.tot)}</b> para <b>${fmt(fim.tot)}</b> (${fim.tot - ini.tot > 0 ? "+" : ""}${fmt(fim.tot - ini.tot)}) · entraram <b>${fmt(somaE)}</b> · saíram <b>${fmt(somaS)}</b>. Pedidos entregues há mais de 3 meses não estão na base, então o começo de períodos longos pode sair menor.</p>`;
  }
  function tabelaTransp() {
    const F = A.filter(passaA), hoje = diso(H), m = new Map();
    const o = (k) => m.get(k) || m.set(k, { t: k, n: 0, e: 0, s: 0, vai: 0, sem: 0, qb: 0, soma: 0, max: 0, ant: 0 }).get(k);
    F.forEach((x) => { const r = o(x.transp); r.n++; r.soma += x.atr; r.max = Math.max(r.max, x.atr); if (!x.nova) r.sem++; else if (x.nova < hoje) r.qb++; });
    A.vai.filter(passaA).forEach((x) => o(x.transp).vai++);
    G.filter(passaG).forEach((x) => {
      for (let d = H - 6; d <= H; d++) { const a = d - x.pn, ab = x.ent === null || x.ent > d; if (ab && a === 11) o(x.transp).e++; if (x.ent === d && a > 10) o(x.transp).s++; }
      const d7 = H - 7; if ((x.ent === null || x.ent > d7) && d7 - x.pn > 10 && m.has(x.transp)) m.get(x.transp).ant++;
    });
    const L = [...m.values()].map((r) => ({ ...r, saldo: r.e - r.s, med: r.n ? r.soma / r.n : 0, tend: r.n - r.ant })).filter((r) => r.n || r.vai || r.e || r.s);
    const k = ordT.k; L.sort((a, z) => (k === "t" ? a.t.localeCompare(z.t) : (a[k] || 0) - (z[k] || 0)) * ordT.dir);
    document.querySelectorAll(".a10-tab th[data-o]").forEach((th) => th.classList.toggle("ord", th.dataset.o === k));
    const c = (v, cls) => `<td class="num ${cls || ""}">${v ? fmt(v) : "–"}</td>`;
    $("a10-transp-linhas").innerHTML = L.map((r) => `<tr><td><button class="link" data-a10t="${esc(r.t)}">${esc(r.t)}</button></td>${c(r.n, "forte")}${c(r.e)}${c(r.s, "verde-t")}<td class="num ${r.saldo > 0 ? "verm-t" : r.saldo < 0 ? "verde-t" : ""}">${r.saldo > 0 ? "+" : ""}${fmt(r.saldo)}</td>${c(r.vai, "azul-t")}${c(r.sem)}${c(r.qb, "verm-t")}<td class="num">${r.n ? r.med.toFixed(0) + " d" : "–"}</td><td class="num">${r.max ? r.max + " d" : "–"}</td><td class="num ${r.tend > 0 ? "verm-t" : r.tend < 0 ? "verde-t" : ""}">${r.tend > 0 ? "▲ +" : r.tend < 0 ? "▼ " : ""}${fmt(r.tend)}</td></tr>`).join("")
      || `<tr><td colspan="11" class="s">Nenhuma transportadora com pedidos aqui.</td></tr>`;
  }
  function faixas(F) {
    const tot = Math.max(1, F.length);
    $("a10-faixas").innerHTML = FAIXAS.map(([rot, a, z], i) => { const n = F.filter((x) => x.atr >= a && x.atr <= z).length;
      return `<button class="a10-fx${faixaSel === i ? " ativo" : ""}" data-fx="${i}"><span>${rot}</span><b>${fmt(n)}</b><small>${Math.round((n / tot) * 100)}%</small><i style="width:${(n / tot) * 100}%"></i></button>`; }).join("");
  }
  function lista() {
    let L;
    if (card === "saiu") L = null; else { L = listaCard(card); if (faixaSel !== null) { const [, a, z] = FAIXAS[faixaSel]; L = L.filter((x) => x.atr >= a && x.atr <= z); } L = L.slice().sort((a, z) => z.atr - a.atr); }
    const tit = document.querySelector(`#a10-cards [data-a10="${card}"] .kpi-rot`).textContent + (faixaSel !== null ? " · " + FAIXAS[faixaSel][0] : "");
    if (!L) {
      const SF = S.filter(passaG).sort((a, z) => z.ent - a.ent);
      $("a10-lista-tit").textContent = `${tit} (${fmt(SF.length)})`; $("a10-pag").innerHTML = "";
      $("a10-vazio").hidden = SF.length > 0;
      $("a10-linhas").innerHTML = SF.slice(0, 300).map((x) => `<tr><td><b>NF ${esc(x.r.nf)}${x.r.serie ? "-" + esc(x.r.serie) : ""}</b><div class="s">${esc(x.r.canal || "")}</div></td><td>${esc(x.transp)}<div class="s">${esc([x.r.cidade, x.uf].filter(Boolean).join(" / "))}</div></td><td>${esc(x.r.micro || "")}</td><td>${br(diso(x.pn))}</td><td>—</td><td></td><td></td><td class="num">${x.ent - x.pn} d</td><td><span class="chip verde">Entregue ${brc(diso(x.ent))}</span></td><td></td></tr>`).join("");
      return;
    }
    const pags = Math.max(1, Math.ceil(L.length / POR_PAG)); pag = Math.min(pag, pags);
    $("a10-lista-tit").textContent = `${tit} (${fmt(L.length)})`;
    $("a10-vazio").hidden = L.length > 0;
    const hoje = diso(H);
    // Brenda 02/12: mesma linha do Preventivo (nova data e retorno editáveis; grava na tratativa do pedido, vale em todas as abas)
    $("a10-linhas").innerHTML = L.slice((pag - 1) * POR_PAG, pag * POR_PAG).map((x) => window.__linhaPreventivo(x.p, "data-a10-campo",
      `<td class="num"><b class="${x.atr > 30 ? "verm-t" : ""}">${x.atr} d</b></td><td class="a10-sit">${chipSit(x)}</td>`)).join("");
    $("a10-pag").innerHTML = pags > 1 ? `<button class="btn" data-p="-1" ${pag === 1 ? "disabled" : ""}>‹ Anterior</button><span>Página ${pag} de ${pags}</span><button class="btn" data-p="1" ${pag === pags ? "disabled" : ""}>Próxima ›</button>` : "";
  }
  const chipSit = (x) => { const [, nome, cor] = card === "vai" ? ["", `Entra em ${11 - x.atr} dia${11 - x.atr === 1 ? "" : "s"}`, "azul"] : sitDe(x); return `<span class="chip ${cor}">${esc(nome)}</span>`; };
  const linhasExcel = (L) => [["NF", "Pedido", "Canal", "Transportadora", "Cidade", "UF", "Prometido", "Dias de atraso", "Micro status", "Dias sem movimento", "Nova data", "Observação", "Situação"]]
    .concat(L.map((x) => [x.nf || "", x.pedido, x.canal, x.transp, x.cidade, x.uf, br(x.prom), x.atr, x.micro, x.parado ?? "", br(x.nova), x.obs, sitDe(x)[1]]));
  const excelDe = (nome, L) => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(linhasExcel(L)), "Pedidos"); XLSX.writeFile(wb, `${nome} ${diso(H).split("-").reverse().join("-")}.xlsx`); };

  // ---------- eventos ----------
  $("a10-cards").addEventListener("click", (e) => {
    const b = e.target.closest("[data-a10]"); if (!b) return;
    const k = b.dataset.a10;
    if (e.target.closest("[data-abre]") && window.__abrirListaCard) {   // regra do painel: só o ↗ abre a janela com a lista
      const rot = b.querySelector(".kpi-rot").textContent;
      if (k === "saiu") return window.__abrirListaCard(rot, S.filter(passaG).map((x) => ({ ...x.r, transportadora: x.r.transp, prev_original: x.r.prevOrig, micro_status: x.r.micro, status_intelipost: x.r.status })));
      return window.__abrirListaCard(rot, listaCard(k).map((x) => x.p));
    }
    card = k; pag = 1; desenhar(); $("a10-lista-tit").scrollIntoView({ behavior: "smooth", block: "start" });
  });
  $("a10-faixas").addEventListener("click", (e) => { const b = e.target.closest("[data-fx]"); if (!b) return; const i = +b.dataset.fx; faixaSel = faixaSel === i ? null : i; if (card === "saiu") card = "todos"; pag = 1; desenhar(); });
  document.querySelector(".a10-per").addEventListener("click", (e) => { const b = e.target.closest("[data-per]"); if (!b) return; per = +b.dataset.per; document.querySelectorAll(".a10-per button").forEach((x) => x.classList.toggle("ativo", x === b)); desenhar(); });
  document.querySelector(".a10-tab thead").addEventListener("click", (e) => { const th = e.target.closest("th[data-o]"); if (!th || e.target.closest(".col-alca")) return; ordT = ordT.k === th.dataset.o ? { k: ordT.k, dir: -ordT.dir } : { k: th.dataset.o, dir: th.dataset.o === "t" ? 1 : -1 }; tabelaTransp(); });
  $("a10-transp-linhas").addEventListener("click", (e) => { const b = e.target.closest("[data-a10t]"); if (!b) return; $("a10-transp").value = $("a10-transp").value === b.dataset.a10t ? "" : b.dataset.a10t; pag = 1; desenhar(); });
  $("a10-linhas").addEventListener("click", (e) => {
    const r = e.target.closest("[data-ssw]"); if (r) { e.stopPropagation(); if (window.__abrirSSW) window.__abrirSSW(r.dataset.ssw, r.dataset.transp, r.dataset.pedido); return; }
    if (e.target.closest("input, select, textarea, a, button")) return;
    const tr = e.target.closest("tr[data-pedido]"); if (tr && window.__abrirDetalhe) window.__abrirDetalhe(tr.dataset.pedido);
  });
  // gravar nova data / retorno na hora (mesma tratativa do Preventivo)
  $("a10-linhas").addEventListener("change", async (e) => {
    const inp = e.target.closest("[data-a10-campo]"); if (!inp) return; const tr = inp.closest("tr[data-pedido]");
    const d = await window.__gravarTrat(tr.dataset.pedido, inp.dataset.a10Campo, inp.value, tr.querySelector(".quem")); if (!d) return;
    const x = A.concat(A.vai || []).find((y) => y.pedido === tr.dataset.pedido);
    if (x) { x.nova = d.nova_data ? String(d.nova_data).slice(0, 10) : null; x.obs = d.observacao || ""; const c = tr.querySelector(".a10-sit"); if (c) c.innerHTML = chipSit(x); }
  });
  $("a10-linhas").addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.dataset.a10Campo === "observacao") e.target.blur(); });
  $("a10-pag").addEventListener("click", (e) => { const b = e.target.closest("button[data-p]"); if (!b) return; pag += +b.dataset.p; lista(); $("a10-lista-tit").scrollIntoView({ block: "start" }); });
  let espera; $("a10-busca").addEventListener("input", () => { clearTimeout(espera); espera = setTimeout(() => { pag = 1; desenhar(); }, 200); });
  ["a10-transp", "a10-canal", "a10-uf"].forEach((id) => $(id).addEventListener("change", () => { pag = 1; desenhar(); }));
  $("a10-xl").addEventListener("click", () => { if (!carregado) return; const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(linhasExcel(A.filter(passaA).sort((a, z) => z.atr - a.atr))), "Atrasados +10");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(linhasExcel(A.vai.filter(passaA).sort((a, z) => z.atr - a.atr))), "Vão entrar 3 dias");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Dia", "Atrasados +10", "Entraram", "Saíram"]].concat(serie(G.filter(passaG)).map((p) => [br(diso(p.d)), p.tot, p.ent, p.sai]))), "Evolução");
    XLSX.writeFile(wb, `Atrasos +10 dias ${diso(H).split("-").reverse().join("-")}.xlsx`); });
  $("a10-resumo").addEventListener("click", async () => {
    if (!carregado) return;
    const F = A.filter(passaA), hoje = diso(H), GF = G.filter(passaG), s7 = serie(GF).slice(-7);
    const t7 = GF.reduce((n, x) => n + ((x.ent === null || x.ent > H - 7) && H - 7 - x.pn > 10 ? 1 : 0), 0);
    const porT = new Map(); F.forEach((x) => porT.set(x.transp, (porT.get(x.transp) || 0) + 1));
    const top = [...porT.entries()].sort((a, z) => z[1] - a[1]).slice(0, 5).map(([t, n]) => `• ${t}: ${n}`).join("\n");
    const txt = `🎯 *Atrasos +10 dias · ${br(hoje)}*${fT() ? " · " + fT() : ""}\n\n` +
      `Total hoje: *${fmt(F.length)}* (${F.length - t7 > 0 ? "+" : ""}${fmt(F.length - t7)} vs 7 dias atrás)\n` +
      `Entraram hoje: ${fmt(F.filter((x) => x.atr === 11).length)} · Saíram (entregues ontem/hoje): ${fmt(S.filter(passaG).length)}\n` +
      `Na semana: entraram ${fmt(s7.reduce((a, p) => a + p.ent, 0))} · saíram ${fmt(s7.reduce((a, p) => a + p.sai, 0))}\n` +
      `⚠ Vão entrar em até 3 dias: *${fmt(A.vai.filter(passaA).length)}* (agir no preventivo)\n` +
      `Sem nova data: ${fmt(F.filter((x) => !x.nova).length)} · Promessa quebrada: ${fmt(F.filter((x) => x.nova && x.nova < hoje).length)}\n\n` +
      `Maiores volumes:\n${top}`;
    try { await navigator.clipboard.writeText(txt); toast("Resumo copiado. É só colar no WhatsApp ou e-mail."); } catch (_) { prompt("Copie o resumo:", txt); }
  });
  new MutationObserver(() => { if (!$("pagina-a10").hidden) carregar(); }).observe($("pagina-a10"), { attributes: true, attributeFilter: ["hidden"] });
  // contador do botão no Preventivo: calcula quando a base estiver pronta
  (async () => { for (let i = 0; i < 240; i++) { await new Promise((ok) => setTimeout(ok, 5000)); const b = window.__basePainel && window.__basePainel(); if (b && b.length) { const H0 = dnum(hojeISO()); const n = b.filter((p) => !p.entregue_ip && (p.prev_original || p.prev_atual) && H0 - dnum(p.prev_original || p.prev_atual) > 10).length; $("pv-a10-n").textContent = n ? `· ${fmt(n)}` : ""; return; } } })();
})();
