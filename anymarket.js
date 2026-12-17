// Entregue × Anymarket (Brenda 17/12): sobe o export de pedidos do Anymarket e compara com a Intelipost
// (base do E-loggia: status Entregue + data de entrega). Mostra o que está ENTREGUE na Intelipost há mais de 1 dia
// e no Anymarket ainda não está "Entregue" (nem cancelado). Tudo no navegador; nada do arquivo vai para o banco.
(function () {
  const $ = (id) => document.getElementById(id);
  const pg = $("pagina-anymkt"); if (!pg) return;
  const sb = () => window.__sb;
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => Number(n || 0).toLocaleString("pt-BR");
  const toast = (m, erro) => { const t = $("toast"); if (!t) return alert(m); t.textContent = m; t.classList.toggle("erro", !!erro); t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 6000); };
  const norm = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
  const iso = (d) => { const s = String(d || ""); let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return m[0]; m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : ""; };
  const br = (d) => (d ? d.split("-").reverse().join("/") : "");
  const hoje = () => { const d = new Date(Date.now() - 3 * 36e5); return d.toISOString().slice(0, 10); };
  const diasDesde = (d) => (d ? Math.round((Date.parse(hoje()) - Date.parse(d)) / 864e5) : null);
  const FAIXAS = [["2-3", "2 a 3 dias", 2, 3], ["4-7", "4 a 7 dias", 4, 7], ["8-15", "8 a 15 dias", 8, 15], ["16+", "16 dias ou mais", 16, 1e9]];

  let A = null, arqNome = "", res = [], semPar = [], card = "atraso", fMk = "", fTr = "", fFx = "", busca = "", pag = 1, lendo = false;

  pg.innerHTML = `
    <div class="titulo-pagina com-acoes"><div><h1>🔄 Entregue × Anymarket</h1>
      <p class="sub">Suba o export de pedidos do Anymarket (<b>result_exportation.xlsx</b>, pode ser o .zip aberto). O painel compara com a Intelipost e mostra o que já está <b>entregue na Intelipost há mais de 1 dia</b> e ainda não aparece como entregue no Anymarket. Nada do arquivo é gravado; nome, CPF e endereço do cliente não são lidos.</p>
      <p id="am-info" class="info-base">Nenhum arquivo carregado ainda.</p></div>
      <div class="acoes-robo"><label class="btn amarelo">⇪ Subir export do Anymarket<input id="am-arq" type="file" accept=".xlsx,.xls" hidden></label> <button id="am-xl" class="btn contorno" type="button" disabled>⬇ Baixar Excel</button></div></div>
    <section class="kpis" id="am-cards"></section>
    <section class="cartao" id="am-res" hidden>
      <div class="am-quadros">
        <div><h3>Por marketplace</h3><div class="tabela-wrap"><table class="tabela-pedidos"><thead><tr><th>Marketplace</th><th class="num">Pedidos</th><th class="num">16+ dias</th></tr></thead><tbody id="am-mk"></tbody></table></div></div>
        <div><h3>Por transportadora (Intelipost)</h3><div class="tabela-wrap"><table class="tabela-pedidos"><thead><tr><th>Transportadora</th><th class="num">Pedidos</th><th class="num">16+ dias</th></tr></thead><tbody id="am-tr"></tbody></table></div></div>
        <div><h3>Há quanto tempo foi entregue</h3><div class="tabela-wrap"><table class="tabela-pedidos"><thead><tr><th>Entregue há</th><th class="num">Pedidos</th></tr></thead><tbody id="am-fx"></tbody></table></div></div>
      </div>
      <div class="am-lista-topo"><h3 id="am-tit"></h3><div><span id="am-chips"></span> <input id="am-busca" type="search" placeholder="Pedido, ID Anymarket, NF"></div></div>
      <div class="tabela-wrap"><table class="tabela-pedidos"><thead><tr><th>Pedido Intelipost</th><th>ID Anymarket</th><th>Código no marketplace</th><th>Marketplace</th><th>Status Anymarket</th><th>Status Intelipost</th><th>Entregue em (Intelipost)</th><th class="num">Dias</th><th>Transportadora</th><th>NF</th><th>Data do pedido</th><th>Ligado por</th></tr></thead><tbody id="am-lista"></tbody></table></div>
      <p class="sub" id="am-mais"></p>
    </section>`;

  // ---------- leitura do arquivo ----------
  $("am-arq").addEventListener("change", async (e) => {
    const arq = e.target.files[0]; e.target.value = ""; if (!arq || lendo) return;
    if (/\.zip$/i.test(arq.name)) return toast("Abra o .zip e suba o arquivo result_exportation.xlsx que está dentro dele.", true);
    lendo = true; arqNome = arq.name; $("am-info").textContent = "Lendo o arquivo…";
    try {
      const buf = await arq.arrayBuffer();
      const r = await new Promise((ok, falha) => { const w = new Worker("leitor-anymarket.js?v=" + (document.querySelector('script[src*="anymarket.js"]')?.src.split("v=")[1] || "1"));
        w.onmessage = (m) => { if (m.data.etapa) $("am-info").textContent = m.data.etapa; else { w.terminate(); m.data.erro ? falha(new Error(m.data.erro)) : ok(m.data); } };
        w.onerror = (er) => { w.terminate(); falha(new Error(er.message || "Erro ao ler o arquivo")); }; w.postMessage(buf, [buf]); });
      A = r; $("am-info").textContent = `Arquivo ${arqNome}: ${fmt(r.total)} pedidos. Comparando com a Intelipost…`;
      await comparar();
    } catch (err) { toast(err.message, true); $("am-info").textContent = "Não consegui ler: " + err.message; }
    lendo = false;
  });

  // ---------- comparação ----------
  const sufixo = (p) => norm(p).replace(/^[A-Z]+(?:_[A-Z]+)*_?(?=\d)/, "");   // MERCADO_LIVRE2000… → 2000…, SHOPEE2611… → 2611…
  async function lerEntregues() {
    // base completa do E-loggia (Intelipost) — mesma leitura da Visão Gerencial (com cópia em cache); filtra os Entregues aqui no navegador
    $("am-info").textContent = "Lendo a base da Intelipost (pode levar alguns segundos)…";
    const inf = await sb().from("base_info").select("enviado_em").limit(1); const versao = inf.data && inf.data[0] && inf.data[0].enviado_em;
    const L = window.__buscarComCache ? await window.__buscarComCache("base_pedidos", "pedido", "pedido,nf,canal,transportadora,status_intelipost,data_entrega,id_any:extra->>id_any,chave:extra->>chave", versao)
      : await (async () => { const out = []; let ult = ""; for (;;) { let q = sb().from("base_pedidos").select("pedido,nf,canal,transportadora,status_intelipost,data_entrega,id_any:extra->>id_any,chave:extra->>chave").order("pedido").limit(1000); if (ult) q = q.gt("pedido", ult);
          const { data, error } = await q; if (error) throw error; out.push(...data); if (data.length < 1000) break; ult = data[data.length - 1].pedido; } return out; })();
    return L;
  }
  async function comparar() {
    const TODA = await lerEntregues();
    // arquivo de transações da Intelipost (botão Enviar Intelipost) é mais novo que a base: Entregue lá também vale
    $("am-info").textContent = "Lendo os entregues do arquivo da Intelipost…";
    const fi = await sb().from("fechados_info").select("enviado_em").limit(1); const fv = fi.data && fi.data[0] && fi.data[0].enviado_em;
    const FE = new Set((window.__buscarComCache ? await window.__buscarComCache("intelipost_fechados", "pedido", "pedido,status", fv) : []).filter((x) => /^ENTREG/.test(norm(x.status))).map((x) => x.pedido));
    const entIP = (b) => /^ENTREG/.test(norm(b.status_intelipost)) || FE.has(b.pedido);
    const E = TODA.filter(entIP);
    const porId = new Map(), porCh = new Map(), porSuf = new Map(), porPed = new Map();
    TODA.forEach((b) => { const id = String(b.id_any || "").replace(/\.0+$/, ""); if (id) porId.set(id, b); const ch = String(b.chave || "").replace(/\D/g, ""); if (ch.length === 44) porCh.set(ch, b);
      porPed.set(norm(b.pedido), b); const s = sufixo(b.pedido); if (s && s.length >= 6) porSuf.set(s, b); });
    res = []; semPar = [];
    // conferência da ligação: quantos pedidos do arquivo foram achados na base (qualquer status)
    let achou = 0, ambos = 0; const viaN = {};
    const acha = (l) => { const [id, cod, , , , chave] = l; let b = porId.get(id), via = "ID Anymarket";
      if (!b && chave.length === 44) { b = porCh.get(chave); via = "Chave da NF"; }
      if (!b && cod) { b = porPed.get(norm(cod)) || porSuf.get(norm(cod)); via = "Código do pedido"; } return b ? [b, via] : null; };
    A.linhas.forEach((l) => { const r = acha(l); if (!r) return; achou++; viaN[r[1]] = (viaN[r[1]] || 0) + 1; if (entIP(r[0]) && /ENTREGUE|CONCLUID/.test(norm(l[3]))) ambos++; });
    const stAb = {};
    const abertos = A.linhas.filter((l) => !/ENTREGUE|CONCLUID|CANCELAD/.test(norm(l[3])));
    abertos.forEach((l) => {
      const [id, cod, mk, st, dped, chave, trA, dentA] = l;
      const r = acha(l); if (!r) return; const [b, via] = r; const sk = entIP(b) ? "Entregue" : (b.status_intelipost || "sem status"); stAb[sk] = (stAb[sk] || 0) + 1; if (!entIP(b)) return;
      const de = iso(b.data_entrega), d = diasDesde(de);
      res.push({ id, cod, mk, st, dped: iso(dped), b: { ...b, status_intelipost: /^ENTREG/.test(norm(b.status_intelipost)) ? b.status_intelipost : "Entregue (arquivo Intelipost)" }, de, d, via });
    });
    $("am-info").textContent = `Arquivo ${arqNome}: ${fmt(A.total)} pedidos (${Object.entries(A.porSt).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k || "sem status"} ${fmt(v)}`).join(" · ")}). Intelipost: ${fmt(TODA.length)} pedidos na base, ${fmt(E.length)} entregues. Achados na base: ${fmt(achou)} do arquivo (${Object.entries(viaN).map(([k, v]) => `${fmt(v)} por ${k}`).join(", ") || "nenhum"}); ${fmt(ambos)} entregues nos dois. Abertos no Anymarket achados na base, pelo status da Intelipost: ${Object.entries(stAb).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k} ${fmt(v)}`).join(" · ") || "nenhum"}. Comparado em ${new Date().toLocaleString("pt-BR")}.`;
    $("am-xl").disabled = false; $("am-res").hidden = false; card = "atraso"; pag = 1; desenhar();
  }

  // ---------- tela ----------
  const noCard = (x) => card === "atraso" ? x.d != null && x.d > 1 : card === "recente" ? x.d != null && x.d <= 1 : card === "semdata" ? x.d == null : true;
  const filtrados = () => res.filter(noCard).filter((x) => (!fMk || x.mk === fMk) && (!fTr || (x.b.transportadora || "—") === fTr) && (!fFx || faixa(x.d) === fFx)
    && (!busca || [x.id, x.cod, x.b.pedido, x.b.nf].some((v) => norm(v).includes(busca))));
  const faixa = (d) => { const f = FAIXAS.find(([, , a, b]) => d >= a && d <= b); return f ? f[0] : ""; };
  function desenhar() {
    const at = res.filter((x) => x.d != null && x.d > 1);
    const C = [["atraso", "Entregue há +1 dia e não no Anymarket", at.length, "corrigir no Anymarket", "vermelho"], ["recente", "Entregue hoje ou ontem", res.filter((x) => x.d != null && x.d <= 1).length, "ainda dentro de 1 dia", "laranja"],
      ["semdata", "Entregue sem data na Intelipost", res.filter((x) => x.d == null).length, "conferir", "roxo"], ["todos", "Todos os divergentes", res.length, "entregue na Intelipost × aberto no Anymarket", ""]];
    $("am-cards").innerHTML = C.map(([k, r, n, s, cor]) => `<button type="button" class="kpi ${cor}${card === k ? " ativa" : ""}" data-am-card="${k}"><span class="kpi-rot">${r}</span><b class="kpi-num">${fmt(n)}</b><small>${s}</small></button>`).join("");
    const base = res.filter(noCard), L = filtrados();
    const grp = (f) => { const m = new Map(); base.forEach((x) => { const k = f(x); const o = m.get(k) || [0, 0]; o[0]++; if (x.d >= 16) o[1]++; m.set(k, o); }); return [...m.entries()].sort((a, b) => b[1][0] - a[1][0]); };
    const lin = (k, v, attr, sel) => `<tr class="${sel ? "am-sel" : ""}"><td><a href="#" ${attr}="${esc(k)}">${esc(k)}</a></td><td class="num">${fmt(v[0])}</td><td class="num">${v[1] ? `<b class="am-vm">${fmt(v[1])}</b>` : "–"}</td></tr>`;
    $("am-mk").innerHTML = grp((x) => x.mk || "—").map(([k, v]) => lin(k, v, "data-am-mk", fMk === k)).join("") || `<tr><td colspan="3" class="vazio">Nada.</td></tr>`;
    $("am-tr").innerHTML = grp((x) => x.b.transportadora || "—").slice(0, 25).map(([k, v]) => lin(k, v, "data-am-tr", fTr === k)).join("") || `<tr><td colspan="3" class="vazio">Nada.</td></tr>`;
    $("am-fx").innerHTML = FAIXAS.map(([k, r]) => { const n = base.filter((x) => faixa(x.d) === k).length; return `<tr class="${fFx === k ? "am-sel" : ""}"><td><a href="#" data-am-fx="${k}">${r}</a></td><td class="num">${fmt(n)}</td></tr>`; }).join("");
    $("am-tit").textContent = `${C.find((c) => c[0] === card)[1]} · ${fmt(L.length)} pedidos`;
    $("am-chips").innerHTML = [fMk && ["mk", fMk], fTr && ["tr", fTr], fFx && ["fx", FAIXAS.find((f) => f[0] === fFx)[1]]].filter(Boolean).map(([k, t]) => `<button type="button" class="btn mini contorno" data-am-limpa="${k}">${esc(t)} ✕</button>`).join(" ");
    const ord = L.sort((a, b) => (b.d ?? -1) - (a.d ?? -1)), ate = pag * 200;
    $("am-lista").innerHTML = ord.slice(0, ate).map((x) => `<tr><td>${esc(x.b.pedido)}</td><td><a href="https://appv2.360multi.com/pedidos/hub/${encodeURIComponent(x.id)}" target="_blank" rel="noopener" title="Abrir no 360">${esc(x.id)} ↗</a></td><td>${esc(x.cod)}</td><td>${esc(x.mk)}</td>
      <td><b>${esc(x.st)}</b></td><td>${esc(x.b.status_intelipost || "")}</td><td>${br(x.de)}</td><td class="num">${x.d == null ? "–" : `<span class="am-d ${x.d >= 16 ? "r" : x.d >= 4 ? "a" : "v"}">${x.d}</span>`}</td><td>${esc(x.b.transportadora || "")}</td><td>${esc(x.b.nf || "")}</td><td>${br(x.dped)}</td><td><small>${esc(x.via)}</small></td></tr>`).join("") || `<tr><td colspan="12" class="vazio">Nenhum pedido.</td></tr>`;
    $("am-mais").innerHTML = ord.length > ate ? `Mostrando ${fmt(ate)} de ${fmt(ord.length)}. <a href="#" id="am-mais-btn">Mostrar mais</a> · o Excel traz todos.` : "";
  }
  pg.addEventListener("click", (e) => {
    const c = e.target.closest("[data-am-card]"); if (c) { card = c.dataset.amCard; pag = 1; return desenhar(); }
    const a = e.target.closest("[data-am-mk],[data-am-tr],[data-am-fx]"); if (a) { e.preventDefault(); pag = 1;
      if (a.dataset.amMk != null) fMk = fMk === a.dataset.amMk ? "" : a.dataset.amMk; if (a.dataset.amTr != null) fTr = fTr === a.dataset.amTr ? "" : a.dataset.amTr; if (a.dataset.amFx != null) fFx = fFx === a.dataset.amFx ? "" : a.dataset.amFx; return desenhar(); }
    const l = e.target.closest("[data-am-limpa]"); if (l) { const k = l.dataset.amLimpa; if (k === "mk") fMk = ""; if (k === "tr") fTr = ""; if (k === "fx") fFx = ""; return desenhar(); }
    if (e.target.id === "am-mais-btn") { e.preventDefault(); pag++; return desenhar(); }
    if (e.target.id === "am-xl") { if (!window.XLSX) return toast("Excel ainda carregando, tente de novo.", true);
      const cab = ["Pedido Intelipost", "ID Anymarket", "Código no marketplace", "Marketplace", "Status Anymarket", "Status Intelipost", "Entregue em (Intelipost)", "Dias desde a entrega", "Transportadora", "NF", "Canal", "Data do pedido", "Ligado por"];
      const L = filtrados().sort((a, b) => (b.d ?? -1) - (a.d ?? -1)).map((x) => [x.b.pedido, x.id, x.cod, x.mk, x.st, x.b.status_intelipost, br(x.de), x.d, x.b.transportadora, x.b.nf, x.b.canal, br(x.dped), x.via]);
      const ws = XLSX.utils.aoa_to_sheet([cab, ...L]); ws["!cols"] = cab.map((t) => ({ wch: Math.max(12, t.length + 2) }));
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Entregue x Anymarket"); XLSX.writeFile(wb, `entregue_x_anymarket_${hoje()}.xlsx`); }
  });
  $("am-busca").addEventListener("input", (e) => { busca = norm(e.target.value); pag = 1; desenhar(); });
})();
