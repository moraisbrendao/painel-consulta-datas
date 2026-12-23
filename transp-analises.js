// Transportadoras › Capacidade × Demanda, Confiabilidade das previsões e Mapa de calor da performance (Brenda 30/11).
// Tudo calculado da base já carregada (mesmos filtros do topo); app.js chama window.__tpa(linhas) ao desenhar a página.
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => Number(n || 0).toLocaleString("pt-BR");
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
  const pctTxt = (x) => (x === null || x === undefined ? "—" : String(x).replace(".", ",") + "%");
  const d1 = (x) => (x === null || x === undefined || isNaN(x) ? "—" : x.toFixed(1).replace(".", ","));
  const dia = (v) => (v ? String(v).slice(0, 10) : null);
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const hoje = () => iso(new Date());
  const somaDias = (s, n) => { const d = new Date(s + "T12:00:00"); d.setDate(d.getDate() + n); return iso(d); };
  const entre = (a, b) => Math.round((Date.parse(b + "T12:00:00") - Date.parse(a + "T12:00:00")) / 864e5);
  const br = (s) => (s ? s.slice(8, 10) + "/" + s.slice(5, 7) : "");
  const SEM = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
  const segunda = (s) => { const d = new Date(s + "T12:00:00"); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d); };
  const tNome = (r) => r.transp || "(sem transportadora)";
  const entregue = (r) => r._sit === "ent_prazo" || r._sit === "ent_atraso";
  const atrasou = (r) => r._sit === "ent_atraso" || (!r._fechado && r._atraso > 0);
  const ler = (k, d) => { try { return localStorage.getItem("painel.tpa." + k) || d; } catch (_) { return d; } };
  const grava = (k, v) => { try { localStorage.setItem("painel.tpa." + k, v); } catch (_) {} };
  const abrir = (tit, L) => window.__abrirListaCard && window.__abrirListaCard(`${tit} (${L.length})`, L);

  let todas = [], T = ler("t", ""), periodo = +ler("per", "28"), grupo = ler("grp", "dia"), cfPor = ler("cfpor", "transp"), mMet = ler("met", "patr"), mNivel = ler("niv", "cid"), mFoco = ler("foco", "tudo"), TC = ler("tc", ""), todasC = [];
  const LISTAS = new Map(); let nLista = 0;
  const guarda = (L) => { const k = "l" + ++nLista; LISTAS.set(k, L); return k; };
  const celula = (n, L, tit, cls = "num neutro") => (n ? `<td class="${cls} clic" data-tpl="${guarda(L)}" data-tpt="${esc(tit)}">${fmt(n)}</td>` : `<td class="${cls}">0</td>`);

  function montar() {
    if ($("tpa")) return;
    const ancora = $("t-cards"); if (!ancora) return;
    ancora.insertAdjacentHTML("afterend", `<div id="tpa">
      <section class="cartao tpa-barra"><label class="lbl-linha">Transportadora <select id="tpa-t"></select></label>
        <span class="sub">Vale para os dois quadros abaixo (e os filtros do topo também valem). O mapa de calor fica em Atrasos por UF › 🔥 Mapa de calor.</span></section>

      <section class="cartao" id="tpa-cap">
        <div class="cartao-topo"><div><h2>Capacidade × Demanda</h2>
          <p class="sub">Pela <b>data de expedição</b>: quantas notas a transportadora recebeu em cada dia/semana, quantas dessas mesmas notas já entregou e quantas continuam com ela.</p></div>
          <div class="acoes-robo"><label class="lbl-linha">Período <select id="tpa-per"><option value="14">14 dias</option><option value="28">4 semanas</option><option value="56">8 semanas</option><option value="91">13 semanas</option></select></label>
            <div class="tpa-seg" id="tpa-grp"><button type="button" data-g="dia">Dia</button><button type="button" data-g="sem">Semana</button></div></div></div>
        <div class="kpis tpa-kpis" id="tpa-cap-k" style="display:none"></div>
        <div class="tpa-graf" id="tpa-cap-g" style="display:none"></div>   <!-- Brenda 23/12: cards e gráfico "Com a transportadora" tirados da tela -->
        <h3 class="tpa-h3">Cada lote de expedição: o que aconteceu com as notas</h3>
        <div class="tabela-wrap tabela-alta"><table class="tabela-range"><thead><tr><th id="tpa-c-per">Expedição</th><th class="num">Recebidas</th><th class="num">Entregues</th><th class="num">No prazo</th><th class="num">Execução</th>
          <th class="num">Pendentes</th><th class="num">Pendentes atrasadas</th><th class="num">Dias p/ entregar</th><th></th></tr></thead><tbody id="tpa-c-l"></tbody></table></div>
        <h3 class="tpa-h3">Por transportadora no período</h3>
        <div class="tabela-wrap tabela-alta"><table class="tabela-range"><thead><tr><th>Transportadora</th><th class="num">Recebidas</th><th class="num">Entregues (das recebidas)</th><th class="num">Execução</th>
          <th class="num">Entregas feitas no período</th><th class="num">Saldo</th><th class="num">Com ela no início</th><th class="num">Com ela hoje</th><th>Tendência</th></tr></thead><tbody id="tpa-c-t"></tbody></table></div>
        <p class="sub tpa-nota">Execução = entregues ÷ recebidas do mesmo lote. Os lotes dos últimos dias ainda estão em andamento, então a execução deles é naturalmente menor. "Com ela" = notas já expedidas e ainda não entregues (sem as canceladas). Saldo positivo = entregou mais do que recebeu (o acúmulo está caindo).</p>
      </section>

      <section class="cartao" id="tpa-cf">
        <div class="cartao-topo"><div><h2>Confiabilidade das previsões</h2>
          <p class="sub">Quantas vezes a data de entrega mudou e quanto as previsões são cumpridas. Remarcações = "Qtd de Alterações" da base (ou previsão atual diferente da original).</p></div>
          <div class="tpa-seg" id="tpa-cfpor"><button type="button" data-p="transp">Por transportadora</button><button type="button" data-p="uf">Por UF</button><button type="button" data-p="tu">Transportadora × UF</button></div></div>
        <div class="kpis tpa-kpis" id="tpa-cf-k"></div>
        <div class="tabela-wrap tabela-alta"><table class="tabela-range"><thead><tr><th id="tpa-cf-q">Transportadora</th><th class="num">Pedidos</th><th class="num" title="Média de alterações por pedido">Média alt.</th><th class="num">Remarcados 2+</th><th class="num">3+</th>
          <th class="num" title="Dias entre a 1ª e a última previsão (média)">Dias empurrados</th><th class="num">Nova data vencida</th><th class="num" title="Entregues até a 1ª previsão">Acerto 1ª prev.</th><th class="num" title="Remarcados entregues até a última data">Cumpriu nova data</th></tr></thead><tbody id="tpa-cf-l"></tbody></table></div>
        <p class="sub tpa-nota">Assertividade da 1ª previsão = entregues até a data prometida original ÷ entregues. Cumpriu a nova data = dos entregues que foram remarcados, quantos chegaram até a última data informada. Novas datas vencidas = pedidos em aberto, já remarcados, cuja nova data também já passou.</p>
      </section>

    </div>`);
    $("tpa").addEventListener("click", (e) => {
      const c = e.target.closest("[data-tpl]"); if (c) return abrir(c.dataset.tpt, LISTAS.get(c.dataset.tpl) || []);
      const g = e.target.closest("[data-g]"); if (g) { grupo = g.dataset.g; grava("grp", grupo); return desenhar(); }
      const p = e.target.closest("[data-p]"); if (p) { cfPor = p.dataset.p; grava("cfpor", cfPor); return desenhar(); }
      const t = e.target.closest("[data-tpsel]"); if (t) { T = t.dataset.tpsel; grava("t", T); desenhar(); $("tpa").scrollIntoView({ behavior: "smooth", block: "start" }); return; }
      const q = e.target.closest("[data-tpq]"); if (q) { const txt = q.dataset.tpq;
        (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => { q.textContent = "✓ Copiado"; setTimeout(() => (q.textContent = "📋 Pergunta"), 1800); })
          .catch(() => window.prompt("Copie a pergunta:", txt)); }
    });
    $("tpa-t").addEventListener("change", (e) => { T = e.target.value; grava("t", T); desenhar(); });
    $("tpa-per").addEventListener("change", (e) => { periodo = +e.target.value; grava("per", periodo); desenhar(); });
  }

  function montarCalor() {
    if ($("tpa-mapa") || !$("u-calor")) return;
    $("u-calor").innerHTML = `<section class="cartao" id="tpa-mapa">
        <div class="cartao-topo"><div><h2>🔥 Mapa de calor da performance</h2>
          <p class="sub">Onde cada transportadora está perdendo performance. A cor mostra o indicador escolhido; o tamanho da mancha, a quantidade de pedidos. Os filtros do topo valem aqui.</p>
          <label class="lbl-linha tpa-calor-t">Transportadora <select id="tpc-t"></select></label>
          <div class="tpa-seg tpa-foco" id="tpa-foco"><button type="button" data-foco="tudo">Todos os pedidos</button><button type="button" data-foco="atr">🔴 Só os atrasos</button></div></div>
          <div class="tpa-seg" id="tpa-met"><button type="button" data-m="patr">% de atraso</button><button type="button" data-m="atr">Atrasados</button><button type="button" data-m="sla">SLA</button><button type="button" data-m="med">Atraso médio</button><button type="button" data-m="vol">Pedidos</button></div></div>
        <div class="tpa-mapa-grade">
          <div class="tpa-mapa-box" id="tpa-mapa-box"></div>
          <div class="tpa-lado" id="tpa-lado"></div>
        </div>
        <div id="tpa-so-atr" hidden>
          <div class="cartao-topo tpa-perde-topo"><div><h3 class="tpa-h3">Onde estão os atrasos</h3><p class="sub" id="tpa-a-sub"></p></div>
            <div class="tpa-seg"><button type="button" data-n="cid">Cidades</button><button type="button" data-n="uf">Estados</button></div></div>
          <div class="tabela-wrap tabela-alta"><table class="tabela-range"><thead><tr><th>UF</th><th id="tpa-a-cid">Cidade</th><th class="num">Atrasados</th><th class="num">Em aberto atrasados</th><th class="num">Entregues com atraso</th>
            <th class="num">% dos pedidos</th><th class="num">Atraso médio</th><th>Transportadora com mais atrasos</th></tr></thead><tbody id="tpa-a-l"></tbody></table></div>
        </div>
        <div id="tpa-perde">
        <div class="cartao-topo tpa-perde-topo"><div><h3 class="tpa-h3">Onde a boa média esconde problema</h3>
          <p class="sub" id="tpa-perde-sub"></p></div>
          <div class="tpa-seg" id="tpa-niv"><button type="button" data-n="cid">Cidades</button><button type="button" data-n="uf">Estados</button></div></div>
        <div class="tabela-wrap tabela-alta"><table class="tabela-range"><thead><tr><th>Transportadora</th><th>UF</th><th id="tpa-p-cid">Cidade</th><th class="num">Pedidos</th><th class="num">Atrasados</th>
          <th class="num">SLA aqui</th><th class="num">SLA geral da transportadora</th><th class="num">Diferença</th><th class="num">Atraso médio</th></tr></thead><tbody id="tpa-p-l"></tbody></table></div>
        </div>
      </section>`;
    $("tpa-mapa").addEventListener("click", (e) => {
      const c = e.target.closest("[data-tpl]"); if (c) return abrir(c.dataset.tpt, LISTAS.get(c.dataset.tpl) || []);
      const m = e.target.closest("[data-m]"); if (m) { mMet = m.dataset.m; grava("met", mMet); return desenharCalor(); }
      const n = e.target.closest("[data-n]"); if (n) { mNivel = n.dataset.n; grava("niv", mNivel); return desenharCalor(); }
      const f = e.target.closest("[data-foco]"); if (f) { mFoco = f.dataset.foco; grava("foco", mFoco); return desenharCalor(); }
      const t = e.target.closest("[data-tpsel]"); if (t) { TC = t.dataset.tpsel; grava("tc", TC); desenharCalor(); $("tpa-mapa").scrollIntoView({ behavior: "smooth", block: "start" }); }
    });
    $("tpc-t").addEventListener("change", (e) => { TC = e.target.value; grava("tc", TC); desenharCalor(); });
  }

  // ---------------- Capacidade × Demanda ----------------
  function capacidade(R) {
    const h = hoje(), ini = somaDias(h, -(periodo - 1));
    const balde = (d) => (grupo === "sem" ? segunda(d) : d);
    const baldes = []; for (let d = grupo === "sem" ? segunda(ini) : ini; d <= h; d = somaDias(d, grupo === "sem" ? 7 : 1)) baldes.push(d);
    const fimDe = (b) => (grupo === "sem" ? (somaDias(b, 6) > h ? h : somaDias(b, 6)) : b);
    const V = R.filter((r) => r._sit !== "cancelado" && r._desp);
    const ehEnt = (r) => entregue(r) && r._ent;
    const comEla = (d) => V.filter((r) => r._desp <= d && !(ehEnt(r) && r._ent <= d) && !(r._fechado && !r._ent)).length;   // fechado sem data de entrega: fora da conta
    const per = new Map(baldes.map((b) => [b, { b, rec: [], fluxo: 0 }]));
    V.forEach((r) => { if (r._desp >= baldes[0] && r._desp <= h) { const x = per.get(balde(r._desp)); if (x) x.rec.push(r); }
      if (ehEnt(r) && r._ent >= baldes[0] && r._ent <= h) { const x = per.get(balde(r._ent)); if (x) x.fluxo++; } });
    const P = [...per.values()].map((x) => {
      const ent = x.rec.filter(entregue), pend = x.rec.filter((r) => !r._fechado), tempos = ent.filter((r) => r._ent).map((r) => entre(r._desp, r._ent)).filter((n) => n >= 0);
      return { ...x, fim: fimDe(x.b), ent, ok: ent.filter((r) => r._sit === "ent_prazo"), pend, pendAtr: pend.filter((r) => r._atraso > 0), tempo: tempos.length ? tempos.reduce((a, b) => a + b, 0) / tempos.length : null, backlog: comEla(fimDe(x.b)) };
    });
    const rec = P.reduce((a, x) => a + x.rec.length, 0), ent = P.reduce((a, x) => a + x.ent.length, 0), fluxo = P.reduce((a, x) => a + x.fluxo, 0);
    const pendTodos = V.filter((r) => !r._fechado), b0 = comEla(somaDias(baldes[0], -1));
    $("tpa-cap-k").innerHTML = [
      ["Recebidas para entrega", fmt(rec), `expedidas desde ${br(baldes[0])}`, "", P.flatMap((x) => x.rec), "Recebidas no período"],
      ["Entregues", fmt(ent), "dessas mesmas notas", "verde", P.flatMap((x) => x.ent), "Entregues (das recebidas no período)"],
      ["Com a transportadora hoje", fmt(pendTodos.length), `${b0 <= pendTodos.length ? "▲" : "▼"} ${fmt(Math.abs(pendTodos.length - b0))} desde o início do período`, "vermelho", pendTodos, "Expedidas e ainda não entregues"],
      ["Taxa de execução", pctTxt(pct(ent, rec)), `entregou ${fmt(fluxo)} e recebeu ${fmt(rec)} no período`, "azul", null, ""],
    ].map(([rot, n, s, cor, L, tit]) => `<div class="kpi ${cor}"${L ? ` data-tpl="${guarda(L)}" data-tpt="${esc(tit)}"` : ""}><span class="kpi-rot">${rot}</span><b class="kpi-num">${n}</b><small>${s}</small>${L ? "<i>↗</i>" : ""}</div>`).join("");
    grafico(P);
    $("tpa-c-per").textContent = grupo === "sem" ? "Semana de expedição" : "Dia de expedição";
    const quem = T || "vocês";
    $("tpa-c-l").innerHTML = P.slice().reverse().filter((x) => x.rec.length || x.fluxo).map((x) => {
      const quando = grupo === "sem" ? (x.fim === x.b ? `semana de ${br(x.b)} (em andamento)` : `semana de ${br(x.b)} a ${br(x.fim)}`) : `${SEM[new Date(x.b + "T12:00:00").getDay()]}, ${br(x.b)}`;
      const exe = pct(x.ent.length, x.rec.length), cor = exe === null ? "neutro" : exe >= 90 ? "verde-t" : exe >= 75 ? "laranja-t" : "vermelho-t";
      const perg = T && x.pend.length ? `${grupo === "sem" ? "Na" : "Na"} ${quando}, ${quem} recebeu ${fmt(x.rec.length)} notas da Multimóveis para entrega. Até hoje ${fmt(x.ent.length)} foram entregues (${fmt(x.ok.length)} no prazo) e ${fmt(x.pend.length)} continuam pendentes${x.pendAtr.length ? `, ${fmt(x.pendAtr.length)} delas já atrasadas` : ""}. O que aconteceu com essas ${fmt(x.pend.length)} notas e qual a previsão de entrega?` : "";
      return `<tr><td>${grupo === "sem" ? `${br(x.b)} a ${br(x.fim)}` : `${br(x.b)} <small class="tpa-sem">${SEM[new Date(x.b + "T12:00:00").getDay()].slice(0, 3)}</small>`}</td>
        ${celula(x.rec.length, x.rec, `Expedidas em ${quando}`)}${celula(x.ent.length, x.ent, `Entregues · expedidas em ${quando}`)}${celula(x.ok.length, x.ok, `Entregues no prazo · expedidas em ${quando}`)}
        <td class="num ${cor}">${pctTxt(exe)}</td>${celula(x.pend.length, x.pend, `Pendentes · expedidas em ${quando}`, "num laranja-t")}${celula(x.pendAtr.length, x.pendAtr, `Pendentes atrasadas · expedidas em ${quando}`, "num vermelho-t")}
        <td class="num neutro">${d1(x.tempo)}</td><td>${perg ? `<button type="button" class="btn mini contorno" data-tpq="${esc(perg)}" title="${esc(perg)}">📋 Pergunta</button>` : ""}</td></tr>`;
    }).join("") || `<tr><td colspan="9" class="vazio">Nenhuma nota expedida neste período.</td></tr>`;
    // por transportadora (sempre todas, para comparar; a escolhida fica marcada)
    const G = new Map(); todas.filter((r) => r._sit !== "cancelado" && r._desp).forEach((r) => { const t = tNome(r); (G.get(t) || G.set(t, []).get(t)).push(r); });
    const linhas = [...G.entries()].map(([t, L]) => {
      const recL = L.filter((r) => r._desp >= baldes[0] && r._desp <= h), entL = recL.filter(entregue), fl = L.filter((r) => entregue(r) && r._ent && r._ent >= baldes[0] && r._ent <= h).length;
      const cE = (d) => L.filter((r) => r._desp <= d && !(entregue(r) && r._ent && r._ent <= d) && !(r._fechado && !r._ent)).length, i0 = cE(somaDias(baldes[0], -1)), agora = L.filter((r) => !r._fechado);
      return { t, recL, entL, fl, i0, agora };
    }).filter((x) => x.recL.length || x.agora.length).sort((a, b) => b.recL.length - a.recL.length);
    $("tpa-c-t").innerHTML = linhas.map((x) => { const exe = pct(x.entL.length, x.recL.length), saldo = x.fl - x.recL.length, dif = x.agora.length - x.i0;
      return `<tr class="${x.t === T ? "tpa-sel" : ""}"><td class="clic" data-tpsel="${esc(x.t)}" title="Ver só esta transportadora">${esc(x.t)}</td>${celula(x.recL.length, x.recL, `${x.t} · recebidas no período`)}${celula(x.entL.length, x.entL, `${x.t} · entregues (das recebidas)`)}
        <td class="num ${exe === null ? "neutro" : exe >= 90 ? "verde-t" : exe >= 75 ? "laranja-t" : "vermelho-t"}">${pctTxt(exe)}</td><td class="num neutro">${fmt(x.fl)}</td>
        <td class="num ${saldo >= 0 ? "verde-t" : "vermelho-t"}">${saldo > 0 ? "+" : ""}${fmt(saldo)}</td><td class="num neutro">${fmt(x.i0)}</td>${celula(x.agora.length, x.agora, `${x.t} · expedidas e ainda não entregues`)}
        <td class="${dif > 0 ? "vermelho-t" : dif < 0 ? "verde-t" : ""}">${dif > 0 ? `▲ acumulando (+${fmt(dif)})` : dif < 0 ? `▼ diminuindo (${fmt(dif)})` : "= estável"}</td></tr>`; }).join("")
      || `<tr><td colspan="9" class="vazio">Sem notas expedidas.</td></tr>`;
  }
  function grafico(P) {
    const W = 920, H = 340, e = 52, d = 20, top = 30, base = H - 34, n = P.length || 1, larg = (W - e - d) / n;
    const maxB = Math.max(1, ...P.map((x) => Math.max(x.rec.length, x.fluxo))), Ls = P.map((x) => x.backlog), minL = Math.min(...Ls), maxL = Math.max(...Ls);
    const lT = top + 14, lB = top + 78, bTop = top + 122;   // faixa de cima: linha "com a transportadora"; embaixo: barras
    const y = (v) => base - (v / maxB) * (base - bTop), yl = (v) => (maxL === minL ? (lT + lB) / 2 : lB - ((v - minL) / (maxL - minL)) * (lB - lT)), bw = Math.max(2, Math.min(22, larg * 0.36));
    let s = `<rect x="${e}" y="${top - 2}" width="${W - d - e}" height="${lB - top + 18}" rx="6" class="tpa-faixa"/><text x="${e + 8}" y="${top + 10}" class="tpa-eixo-t l">Com a transportadora (notas expedidas e ainda não entregues)</text>`;
    for (let i = 0; i <= 4; i++) { const v = (maxB * i) / 4, yy = y(v); s += `<line x1="${e}" x2="${W - d}" y1="${yy}" y2="${yy}" class="tpa-grade"/><text x="${e - 6}" y="${yy + 4}" text-anchor="end" class="tpa-eixo">${fmt(Math.round(v))}</text>`; }
    const passo = Math.ceil(n / 14), rotulos = n <= 31;
    s += `<text x="${e - 6}" y="${bTop - 14}" text-anchor="end" class="tpa-eixo-t">Notas</text>`;
    P.forEach((x, i) => { const cx = e + larg * i + larg / 2;
      s += `<rect x="${cx - bw - 1}" y="${y(x.rec.length)}" width="${bw}" height="${base - y(x.rec.length)}" class="tpa-b-rec"><title>${br(x.b)} · recebidas ${fmt(x.rec.length)}</title></rect>`;
      s += `<rect x="${cx + 1}" y="${y(x.fluxo)}" width="${bw}" height="${base - y(x.fluxo)}" class="tpa-b-ent"><title>${br(x.b)} · entregas feitas ${fmt(x.fluxo)}</title></rect>`;
      if (rotulos) {
        if (x.rec.length) s += `<text x="${cx - bw / 2 - 1}" y="${y(x.rec.length) - 4}" text-anchor="middle" class="tpa-rot-v rec">${fmt(x.rec.length)}</text>`;
        if (x.fluxo) s += `<text x="${cx + bw / 2 + 1}" y="${y(x.fluxo) - 4}" text-anchor="middle" class="tpa-rot-v ent">${fmt(x.fluxo)}</text>`;
      }
      if (i % passo === 0) s += `<text x="${cx}" y="${base + 16}" text-anchor="middle" class="tpa-eixo">${br(x.b)}</text>`; });
    const pts = P.map((x, i) => `${(e + larg * i + larg / 2).toFixed(1)},${yl(x.backlog).toFixed(1)}`).join(" ");
    s += `<polyline points="${pts}" class="tpa-l-back"/>` + P.map((x, i) => `<circle cx="${(e + larg * i + larg / 2).toFixed(1)}" cy="${yl(x.backlog).toFixed(1)}" r="3" class="tpa-p-back"><title>${br(x.fim)} · com a transportadora ${fmt(x.backlog)}</title></circle>`).join("")
      + (rotulos ? P.map((x, i) => (i % (n > 20 ? 2 : 1) === 0 || i === n - 1) ? `<text x="${(e + larg * i + larg / 2).toFixed(1)}" y="${(yl(x.backlog) - 8).toFixed(1)}" text-anchor="middle" class="tpa-rot-v back">${fmt(x.backlog)}</text>` : "").join("") : "");
    $("tpa-cap-g").innerHTML = `<div class="tpa-leg"><span><i class="tpa-q rec"></i><b>Recebidas</b> · notas expedidas para a transportadora</span><span><i class="tpa-q ent"></i><b>Entregas feitas</b> · notas entregues ${grupo === "sem" ? "na semana" : "no dia"}</span><span><i class="tpa-q back"></i><b>Com a transportadora</b> · expedidas e ainda não entregues no fim ${grupo === "sem" ? "da semana" : "do dia"}</span>${rotulos ? "" : `<span class="tpa-leg-obs">Períodos longos: passe o mouse nas barras para ver os números.</span>`}</div>
      <svg viewBox="0 0 ${W} ${H}" class="tpa-svg" role="img" aria-label="Recebidas, entregues e acúmulo por ${grupo === "sem" ? "semana" : "dia"}">${s}</svg>`;
  }

  // ---------------- Confiabilidade das previsões ----------------
  function confiabilidade(R) {
    const h = hoje(), V = R.filter((r) => r._sit !== "cancelado");
    V.forEach((r) => { r._alt = Math.max(parseInt(r.trocas, 10) || 0, r.prev && r.prevOrig && dia(r.prev) !== dia(r.prevOrig) ? 1 : 0); });
    const ind = (L) => {
      const alt2 = L.filter((r) => r._alt >= 2), alt3 = L.filter((r) => r._alt >= 3), rem = L.filter((r) => r._alt >= 1);
      const emp = rem.filter((r) => r.prev && r.prevOrig).map((r) => entre(dia(r.prevOrig), dia(r.prev))).filter((n) => n > 0);
      const remAb = rem.filter((r) => !r._fechado), venc = remAb.filter((r) => r.prev && dia(r.prev) < h);
      const ent = L.filter((r) => entregue(r) && r._ent && r.prevOrig), entOk = ent.filter((r) => r._ent <= dia(r.prevOrig));
      const remEnt = rem.filter((r) => entregue(r) && r._ent && r.prev), remOk = remEnt.filter((r) => r._ent <= dia(r.prev));
      return { L, n: L.length, media: L.length ? L.reduce((a, r) => a + r._alt, 0) / L.length : null, alt2, alt3, emp: emp.length ? emp.reduce((a, b) => a + b, 0) / emp.length : null,
        remAb, venc, ent, entOk, entAtr: ent.filter((r) => r._ent > dia(r.prevOrig)), remEnt, remOk, remNao: remEnt.filter((r) => r._ent > dia(r.prev)) };
    };
    const g = ind(V);
    $("tpa-cf-k").innerHTML = [
      ["Pedidos remarcados 2+ vezes", pctTxt(pct(g.alt2.length, g.n)), `${fmt(g.alt2.length)} de ${fmt(g.n)} pedidos`, "vermelho", g.alt2, "Remarcados 2 ou mais vezes"],
      ["Assertividade das previsões", pctTxt(pct(g.entOk.length, g.ent.length)), "entregues até a 1ª data prometida", "verde", g.entAtr, "Entregues depois da 1ª data prometida"],
      ["Média de alterações por pedido", d1(g.media), `${fmt(g.alt3.length)} pedidos com 3 ou mais`, "", g.alt3, "Pedidos com 3 ou mais alterações"],
      ["Novas datas vencidas", pctTxt(pct(g.venc.length, g.remAb.length)), `${fmt(g.venc.length)} de ${fmt(g.remAb.length)} remarcados em aberto · empurra ${d1(g.emp)} dias em média`, "laranja", g.venc, "Remarcados com a nova data também vencida"],
    ].map(([rot, n, s, cor, L, tit]) => `<div class="kpi ${cor}" data-tpl="${guarda(L)}" data-tpt="${esc(tit)}"><span class="kpi-rot">${rot}</span><b class="kpi-num">${n}</b><small>${s}</small><i>↗</i></div>`).join("");
    const chave = cfPor === "uf" ? (r) => r.uf || "(sem UF)" : cfPor === "tu" ? (r) => tNome(r) + " · " + (r.uf || "?") : tNome;
    $("tpa-cf-q").textContent = cfPor === "uf" ? "UF" : cfPor === "tu" ? "Transportadora · UF" : "Transportadora";
    const G = new Map(); V.forEach((r) => { const k = chave(r); (G.get(k) || G.set(k, []).get(k)).push(r); });
    const min = cfPor === "tu" ? 10 : 1;
    const corA = (x) => (x === null ? "neutro" : x >= 90 ? "verde-t" : x >= 75 ? "laranja-t" : "vermelho-t");
    $("tpa-cf-l").innerHTML = [...G.entries()].filter(([, L]) => L.length >= min).map(([k, L]) => ({ k, x: ind(L) })).sort((a, b) => b.x.n - a.x.n).slice(0, 120).map(({ k, x }) => {
      const a1 = pct(x.entOk.length, x.ent.length), a2 = pct(x.remOk.length, x.remEnt.length), p2 = pct(x.alt2.length, x.n);
      return `<tr><td>${cfPor === "uf" ? esc(k) : `<span class="clic-t" data-tpsel="${esc(cfPor === "tu" ? k.split(" · ")[0] : k)}">${esc(k)}</span>`}</td><td class="num neutro">${fmt(x.n)}</td><td class="num neutro">${d1(x.media)}</td>
        <td class="num ${p2 >= 25 ? "vermelho-t" : p2 >= 10 ? "laranja-t" : "neutro"} ${x.alt2.length ? "clic" : ""}" ${x.alt2.length ? `data-tpl="${guarda(x.alt2)}" data-tpt="${esc(k)} · remarcados 2+"` : ""}>${fmt(x.alt2.length)} <small>(${pctTxt(p2)})</small></td>
        ${celula(x.alt3.length, x.alt3, `${k} · 3 ou mais alterações`)}<td class="num neutro">${d1(x.emp)}</td>${celula(x.venc.length, x.venc, `${k} · nova data vencida`, "num vermelho-t")}
        <td class="num ${corA(a1)} ${x.entAtr.length ? "clic" : ""}" ${x.entAtr.length ? `data-tpl="${guarda(x.entAtr)}" data-tpt="${esc(k)} · entregues depois da 1ª previsão"` : ""}>${pctTxt(a1)}</td>
        <td class="num ${corA(a2)} ${x.remNao.length ? "clic" : ""}" ${x.remNao.length ? `data-tpl="${guarda(x.remNao)}" data-tpt="${esc(k)} · não cumpriu a nova data"` : ""}>${pctTxt(a2)}</td></tr>`;
    }).join("") || `<tr><td colspan="9" class="vazio">Sem pedidos.</td></tr>`;
  }

  // ---------------- Mapa de calor ----------------
  let ajuste = null;
  function ajustar(svg) {
    const C = window.CIDADES_BR; if (!C) return null;
    const lim = {}; for (const [k, [lo, la]] of Object.entries(C)) { const u = k.slice(0, 2), x = lim[u] || (lim[u] = [180, -180, 90, -90]); x[0] = Math.min(x[0], lo); x[1] = Math.max(x[1], lo); x[2] = Math.min(x[2], la); x[3] = Math.max(x[3], la); }
    const px = [], py = [];
    svg.querySelectorAll("path[data-uf]").forEach((p) => { const u = p.dataset.uf, l = lim[u]; if (!l || u === "DF") return; const b = p.getBBox(); if (!b.width) return;
      px.push([l[0], b.x], [l[1], b.x + b.width]); py.push([l[3], b.y], [l[2], b.y + b.height]); });
    const reta = (P) => { const n = P.length, mx = P.reduce((a, p) => a + p[0], 0) / n, my = P.reduce((a, p) => a + p[1], 0) / n;
      const a = P.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / P.reduce((s, p) => s + (p[0] - mx) ** 2, 0); return [a, my - a * mx]; };
    return px.length > 4 ? { x: reta(px), y: reta(py) } : null;
  }
  const semAcento = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  function stats(L) {
    const ent = L.filter(entregue), ab = L.filter((r) => !r._fechado), atr = L.filter(atrasou);
    const dias = atr.map((r) => (r._sit === "ent_atraso" && r._ent && r._prom ? entre(dia(r._prom), r._ent) : r._atraso || 0)).filter((n) => n > 0);
    const ok = L.filter((r) => r._sit === "ent_prazo" || (!r._fechado && !r._atraso)).length;
    return { L, n: L.length, atr, patr: pct(atr.length, L.length), sla: pct(ok, ent.length + ab.length), med: dias.length ? dias.reduce((a, b) => a + b, 0) / dias.length : null };
  }
  // cor: verde (bom) → amarelo → vermelho (ruim); v de 0 (bom) a 1 (ruim)
  const cor = (v) => { v = Math.max(0, Math.min(1, v)); const c = v < 0.5 ? [[46, 204, 64], [255, 220, 0]] : [[255, 220, 0], [230, 30, 30]], f = v < 0.5 ? v * 2 : (v - 0.5) * 2;
    return c[0].map((a, i) => Math.round(a + (c[1][i] - a) * f)); };
  function ruim(s, max) {
    if (mMet === "patr") return (s.patr || 0) / 30;          // 30% de atraso ou mais = vermelho
    if (mMet === "sla") return s.sla === null ? 0 : (100 - s.sla) / 30;   // SLA 70% ou menos = vermelho
    if (mMet === "med") return (s.med || 0) / 15;            // 15 dias de atraso médio = vermelho
    if (mMet === "atr") return Math.sqrt(s.atr.length / Math.max(1, max.atr));
    return Math.sqrt(s.n / Math.max(1, max.n));
  }
  const valTxt = (s) => (mMet === "patr" ? pctTxt(s.patr) : mMet === "sla" ? pctTxt(s.sla) : mMet === "med" ? d1(s.med) + " d" : mMet === "atr" ? fmt(s.atr.length) : fmt(s.n));
  const LEG = { patr: ["0%", "15%", "30% ou mais"], sla: ["100%", "85%", "70% ou menos"], med: ["0 d", "7 d", "15 d ou mais"], atr: ["poucos", "", "mais atrasados"], vol: ["poucos", "", "mais pedidos"] };
  function mapa(R) {
    const V = R.filter((r) => r._sit !== "cancelado"), box = $("tpa-mapa-box"), M = window.MAPA_BR;
    if (!M) { box.innerHTML = '<p class="sub">Mapa indisponível.</p>'; return; }
    const vb = M.viewBox.split(" ").map(Number);
    if (!box.querySelector("svg")) {
      box.innerHTML = `<svg viewBox="${M.viewBox}" class="tpa-br">${Object.entries(M.estados).map(([u, [nome, d]]) => `<path data-uf="${u}" d="${d}"><title>${nome}</title></path>`).join("")}</svg>
        <canvas class="tpa-cv"></canvas><svg viewBox="${M.viewBox}" class="tpa-rot"></svg><div class="tpa-dica" hidden></div>`;
      const cv = box.querySelector("canvas"), dica = box.querySelector(".tpa-dica");
      cv.addEventListener("mousemove", (e) => { const P = box._pontos || [], rc = cv.getBoundingClientRect(), k = rc.width / vb[2];
        const x = (e.clientX - rc.left) / k + vb[0], y = (e.clientY - rc.top) / k + vb[1]; let m = null, md = 1e9;
        P.forEach((p) => { const dd = Math.hypot(p.x - x, p.y - y); if (dd < Math.max(6, p.r * 0.6) && dd < md) { md = dd; m = p; } });
        if (!m) { dica.hidden = true; cv.style.cursor = ""; return; }
        cv.style.cursor = "pointer"; dica.hidden = false; dica.style.left = e.clientX - box.getBoundingClientRect().left + 12 + "px"; dica.style.top = e.clientY - box.getBoundingClientRect().top + 12 + "px";
        dica.innerHTML = `<b>${esc(m.nome)} · ${m.uf}</b><br>${fmt(m.s.n)} pedidos · ${fmt(m.s.atr.length)} atrasados<br>% atraso ${pctTxt(m.s.patr)} · SLA ${pctTxt(m.s.sla)} · atraso médio ${d1(m.s.med)} d`; box._hover = m; });
      cv.addEventListener("mouseleave", () => { dica.hidden = true; });
      cv.addEventListener("click", () => { const m = box._hover; if (m && !dica.hidden) abrir(`${TC ? TC + " · " : ""}${m.nome} · ${m.uf}${mFoco === "atr" ? " · atrasados" : ""}`, mFoco === "atr" ? m.s.atr : m.s.L); });
    }
    const svg = box.querySelector("svg.tpa-br"), cv = box.querySelector("canvas");
    if (!ajuste) ajuste = ajustar(svg);
    const C = window.CIDADES_BR || {};
    const porC = new Map(), porU = new Map();
    V.forEach((r) => { const u = String(r.uf || "").trim().toUpperCase(); if (!u) return; (porU.get(u) || porU.set(u, []).get(u)).push(r);
      const k = r._cidK || u + "|" + semAcento(r.cidade); if (!r.cidade || !C[k]) return; (porC.get(k) || porC.set(k, { k, nome: r.cidade, uf: u, L: [] }).get(k)).L.push(r); });
    // Brenda 03/12: "Só os atrasos" → só as cidades com atraso; mancha pelo nº de atrasados, cor pelo atraso médio
    const SA = mFoco === "atr";
    const cids = [...porC.values()].map((c) => ({ ...c, s: stats(c.L) })).filter((c) => !SA || c.s.atr.length);
    const max = { n: Math.max(1, ...cids.map((c) => c.s.n)), atr: Math.max(1, ...cids.map((c) => c.s.atr.length)) };
    // canvas do tamanho da caixa
    const larg = box.clientWidth || 600, alt = larg * (vb[3] / vb[2]), dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(larg * dpr); cv.height = Math.round(alt * dpr); cv.style.width = larg + "px"; cv.style.height = alt + "px";
    const ctx = cv.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, larg, alt);
    const k = larg / vb[2], pontos = [];
    if (ajuste) cids.sort((a, b) => (SA ? a.s.atr.length - b.s.atr.length : a.s.n - b.s.n)).forEach((c) => {
      const [lo, la] = C[c.k], x = ajuste.x[0] * lo + ajuste.x[1], y = ajuste.y[0] * la + ajuste.y[1], r = 7 + 30 * Math.sqrt(SA ? c.s.atr.length / max.atr : c.s.n / max.n), rgb = cor(SA ? (c.s.med || 0) / 15 : ruim(c.s, max));
      const g = ctx.createRadialGradient((x - vb[0]) * k, (y - vb[1]) * k, 0, (x - vb[0]) * k, (y - vb[1]) * k, r * k);
      g.addColorStop(0, `rgba(${rgb},0.85)`); g.addColorStop(0.5, `rgba(${rgb},0.6)`); g.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc((x - vb[0]) * k, (y - vb[1]) * k, r * k, 0, Math.PI * 2); ctx.fill();
      pontos.push({ x, y, r, nome: c.nome, uf: c.uf, s: c.s });
    });
    box._pontos = pontos;
    // rótulos dos estados com mais pedidos
    const ufs = [...porU.entries()].map(([u, L]) => ({ u, s: stats(L) })).sort((a, b) => (SA ? b.s.atr.length - a.s.atr.length : b.s.n - a.s.n));
    let rot = "";
    ufs.slice(0, 10).forEach(({ u, s }) => { const p = svg.querySelector(`path[data-uf="${u}"]`); if (!p) return; const b = p.getBBox(), cx = b.x + b.width / 2, cy = b.y + b.height / 2;
      if (SA && !s.atr.length) return;
      const t = `${u}: ${SA ? fmt(s.atr.length) + " atras." : valTxt(s)}`, w = t.length * 5.6 + 8, rgb = cor(SA ? (s.med || 0) / 15 : ruim(s, { n: ufs[0].s.n, atr: Math.max(1, ...ufs.map((x) => x.s.atr.length)) }));
      rot += `<g class="tpa-uf"><rect x="${cx - w / 2}" y="${cy - 8}" width="${w}" height="15" rx="4" style="fill:rgba(${rgb},.9)"/><text x="${cx}" y="${cy + 3}" text-anchor="middle">${esc(t)}</text></g>`; });
    box.querySelector("svg.tpa-rot").innerHTML = rot;
    const s = stats(V), l = SA ? ["0 d", "7 d", "15 d ou mais (atraso médio)"] : LEG[mMet];
    $("tpa-lado").innerHTML = `<div class="tpa-lado-n"><small>Pedidos</small><b>${fmt(s.n)}</b></div><div class="tpa-lado-n"><small>Atrasados</small><b class="vermelho-t">${fmt(s.atr.length)}</b><small>${pctTxt(s.patr)} dos pedidos</small></div>
      <div class="tpa-lado-n"><small>SLA geral</small><b>${pctTxt(s.sla)}</b><small>atraso médio ${d1(s.med)} dias</small></div>
      <div class="tpa-escala"><span class="tpa-grad"></span><div><small>${l[2]}</small><small>${l[1]}</small><small>${l[0]}</small></div></div>
      <p class="sub">${SA ? "Só os atrasos: o tamanho da mancha é o nº de atrasados da cidade e a cor, o atraso médio. Clique para listar os atrasados." : "Passe o mouse numa mancha para ver a cidade; clique para listar os pedidos."}</p>`;
    $("tpa-so-atr").hidden = !SA; $("tpa-perde").hidden = SA;
    if (SA) soAtrasos(V); else perde(V);
  }
  // Brenda 03/12: ranking só dos atrasos por cidade (ou estado)
  function soAtrasos(V) {
    const G = new Map(); V.forEach((r) => { const k = mNivel === "uf" ? r.uf || "?" : (r.uf || "?") + "|" + (r.cidade || "?"); (G.get(k) || G.set(k, []).get(k)).push(r); });
    const out = []; G.forEach((L, k) => { const s = stats(L); if (!s.atr.length) return;
      const ab = s.atr.filter((r) => !r._fechado), en = s.atr.filter((r) => r._fechado), pt = new Map(); s.atr.forEach((r) => pt.set(tNome(r), (pt.get(tNome(r)) || 0) + 1));
      const [tp, tn] = [...pt.entries()].sort((a, b) => b[1] - a[1])[0];
      out.push({ uf: k.split("|")[0], cid: mNivel === "uf" ? "" : k.split("|")[1], s, ab, en, tp, tn }); });
    out.sort((a, b) => b.s.atr.length - a.s.atr.length);
    const tot = out.reduce((a, x) => a + x.s.atr.length, 0);
    $("tpa-a-cid").hidden = mNivel === "uf";
    $("tpa-a-sub").textContent = tot ? `${fmt(tot)} pedidos atrasados (em aberto + entregues com atraso) em ${fmt(out.length)} ${mNivel === "uf" ? "estados" : "cidades"}. Mais atrasos primeiro; clique num número para listar.` : "Nenhum atraso nos filtros atuais.";
    $("tpa-a-l").innerHTML = out.slice(0, 100).map((x) => { const tit = `${x.cid ? x.cid + " · " : ""}${x.uf}`;
      return `<tr><td>${esc(x.uf)}</td>${mNivel === "uf" ? "" : `<td>${esc(x.cid)}</td>`}${celula(x.s.atr.length, x.s.atr, tit + " · atrasados", "num vermelho-t")}${celula(x.ab.length, x.ab, tit + " · em aberto atrasados", "num vermelho-t")}${celula(x.en.length, x.en, tit + " · entregues com atraso")}
        <td class="num neutro">${pctTxt(x.s.patr)}</td><td class="num neutro">${d1(x.s.med)} d</td><td class="clic" data-tpsel="${esc(x.tp)}">${esc(x.tp)} <small class="neutro">(${fmt(x.tn)})</small></td></tr>`; }).join("")
      || `<tr><td colspan="8" class="vazio">Nada para mostrar.</td></tr>`;
  }
  // cidades/estados onde a transportadora vai bem pior que a média dela
  function perde(V) {
    const porT = new Map(); V.forEach((r) => { const t = tNome(r); (porT.get(t) || porT.set(t, []).get(t)).push(r); });
    const min = mNivel === "uf" ? 20 : 10, out = [];
    porT.forEach((L, t) => { const geral = stats(L); if (geral.sla === null) return;
      const G = new Map(); L.forEach((r) => { const k = mNivel === "uf" ? r.uf || "?" : (r.uf || "?") + "|" + (r.cidade || "?"); (G.get(k) || G.set(k, []).get(k)).push(r); });
      G.forEach((LL, k) => { if (LL.length < min) return; const s = stats(LL); if (s.sla === null || geral.sla - s.sla < 5) return; out.push({ t, uf: k.split("|")[0], cid: mNivel === "uf" ? "" : k.split("|")[1], s, geral: geral.sla, dif: geral.sla - s.sla }); }); });
    out.sort((a, b) => b.dif * Math.sqrt(b.s.n) - a.dif * Math.sqrt(a.s.n));
    $("tpa-p-cid").hidden = mNivel === "uf";
    $("tpa-perde-sub").textContent = out.length ? `${fmt(out.length)} ${mNivel === "uf" ? "estados" : "cidades"} com SLA pelo menos 5 pontos abaixo do SLA geral da própria transportadora (mínimo ${min} pedidos). Os maiores problemas primeiro.` : "Nenhum lugar com SLA muito abaixo da média da transportadora nos filtros atuais.";
    $("tpa-p-l").innerHTML = out.slice(0, 60).map((x) => `<tr><td class="clic" data-tpsel="${esc(x.t)}">${esc(x.t)}</td><td>${esc(x.uf)}</td>${mNivel === "uf" ? "" : `<td>${esc(x.cid)}</td>`}
      ${celula(x.s.n, x.s.L, `${x.t} · ${x.cid ? x.cid + " · " : ""}${x.uf}`)}${celula(x.s.atr.length, x.s.atr, `${x.t} · ${x.cid ? x.cid + " · " : ""}${x.uf} · atrasados`, "num vermelho-t")}
      <td class="num vermelho-t">${pctTxt(x.s.sla)}</td><td class="num neutro">${pctTxt(x.geral)}</td><td class="num vermelho-t">−${d1(x.dif)} pts</td><td class="num neutro">${d1(x.s.med)} d</td></tr>`).join("")
      || `<tr><td colspan="9" class="vazio">Nada para mostrar.</td></tr>`;
  }

  function desenhar() {
    if (!$("tpa")) return;
    LISTAS.clear();
    todas.forEach((r) => { r._desp = dia(r.despacho); r._ent = dia(r.entrega); });
    const nomes = new Map(); todas.forEach((r) => { if (r._sit !== "cancelado") nomes.set(tNome(r), (nomes.get(tNome(r)) || 0) + 1); });
    if (T && !nomes.has(T)) T = "";
    $("tpa-t").innerHTML = `<option value="">Todas (${fmt(todas.length)} pedidos)</option>` + [...nomes.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => `<option value="${esc(t)}"${t === T ? " selected" : ""}>${esc(t)} (${fmt(n)})</option>`).join("");
    $("tpa-per").value = String(periodo);
    document.querySelectorAll("#tpa-grp [data-g]").forEach((b) => b.classList.toggle("ativo", b.dataset.g === grupo));
    document.querySelectorAll("#tpa-cfpor [data-p]").forEach((b) => b.classList.toggle("ativo", b.dataset.p === cfPor));
    const R = T ? todas.filter((r) => tNome(r) === T) : todas;
    capacidade(R); confiabilidade(R);
  }
  function desenharCalor() {
    if (!$("tpa-mapa")) return;
    todasC.forEach((r) => { r._desp = dia(r.despacho); r._ent = dia(r.entrega); });
    const nomes = new Map(); todasC.forEach((r) => { if (r._sit !== "cancelado") nomes.set(tNome(r), (nomes.get(tNome(r)) || 0) + 1); });
    if (TC && !nomes.has(TC)) TC = "";
    $("tpc-t").innerHTML = `<option value="">Todas (${fmt(todasC.length)} pedidos)</option>` + [...nomes.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => `<option value="${esc(t)}"${t === TC ? " selected" : ""}>${esc(t)} (${fmt(n)})</option>`).join("");
    document.querySelectorAll("#tpa-met [data-m]").forEach((b) => b.classList.toggle("ativo", b.dataset.m === mMet));
    document.querySelectorAll("#tpa-mapa [data-n]").forEach((b) => b.classList.toggle("ativo", b.dataset.n === mNivel));
    document.querySelectorAll("#tpa-foco [data-foco]").forEach((b) => b.classList.toggle("ativo", b.dataset.foco === mFoco));
    $("tpa-met").hidden = mFoco === "atr";
    mapa(TC ? todasC.filter((r) => tNome(r) === TC) : todasC);
  }
  let pend = null, pendC = null;
  window.__tpa = (L) => { montar(); todas = L || []; if ($("pagina-transp") && $("pagina-transp").hidden) return; cancelAnimationFrame(pend); pend = requestAnimationFrame(desenhar); };
  window.__tpaCalor = (L) => { montarCalor(); todasC = L || []; cancelAnimationFrame(pendC); pendC = requestAnimationFrame(desenharCalor); };
  window.addEventListener("resize", () => { if ($("tpa-mapa") && !$("u-calor").hidden && todasC.length) { clearTimeout(window.__tpaR); window.__tpaR = setTimeout(desenharCalor, 200); } });
})();
