// 📍 Cidade não atendida (Brenda 18/12): pedidos faturados para uma transportadora cuja TABELA DE FRETE não tem o CEP de entrega.
// Transportadora do pedido = redespacho do Promob quando houver, senão Transportadora Promob (mesma regra da divergência).
// As tabelas de frete sobem uma por transportadora (os arquivos não dizem de quem são: ela escolhe na caixinha).
// Guardadas na tabela cep_tabelas (parte 136) só com as faixas de CEP; sem a tabela, ficam só neste navegador.
(function () {
  const $ = (id) => document.getElementById(id);
  const pag = $("pagina-cepna"); if (!pag) return;
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (n) => Number(n || 0).toLocaleString("pt-BR");
  const pct = (a, b) => b ? (a / b * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%" : "";
  const norm = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
  const toast = (msg, erro) => { const t = $("toast"); if (!t) return alert(msg); t.textContent = msg; t.classList.toggle("erro", !!erro); t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 7000); };
  const sb = () => { const c = window.__sb; if (!c) throw new Error("Entre no painel de novo (sessão expirada)."); return c; };
  const une = (n) => (window.__r3une ? window.__r3une(n) : String(n || "").trim());
  const K = (n) => norm(une(n));
  const LS = "painel.cepTabs";
  const cepFmt = (c) => { const s = String(c).padStart(8, "0"); return s.slice(0, 5) + "-" + s.slice(5); };
  const br = (s) => { if (!s) return ""; const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(s); };
  const valido = (t) => t && !/^(n[aã]o informado|-+|0|null|sem)$/i.test(String(t).trim());

  let TABS = [], BASE = null, LIN = [], PEND = [], montado = false, card = "fora", fTp = "", fSt = "todos", fCid = "", busca = "", lista = [];

  // ---------- CEP ----------
  function cepN(v) {
    if (v == null || v === "") return null;
    if (typeof v === "number") { const n = Math.round(v); return n >= 1000000 && n <= 99999999 ? n : null; }
    const d = String(v).trim().replace(/\.0+$/, "").replace(/\D/g, "");
    if (d.length === 7 || d.length === 8) { const n = Number(d); return n >= 1000000 ? n : null; }
    return null;
  }
  const juntar = (F) => { F.sort((a, b) => a[0] - b[0]); const out = []; for (const [i, f] of F) { const u = out[out.length - 1]; if (u && i <= u[1] + 1) u[1] = Math.max(u[1], f); else out.push([i, f]); } return out; };
  const dentro = (faixas, c) => dentro1(faixas, c) || (c % 1000 === 0 && dentro1(faixas, c + 1));   // tabelas que começam em xxxxx-001 também valem para xxxxx-000
  function dentro1(faixas, c) { let lo = 0, hi = faixas.length - 1; while (lo <= hi) { const m = (lo + hi) >> 1, f = faixas[m]; if (c < f[0]) hi = m - 1; else if (c > f[1]) lo = m + 1; else return true; } return false; }

  // lê as faixas de CEP de uma tabela de frete em qualquer formato (cabeçalho "CEP inicial/final", "CEP de/até", "Faixa", ou só colunas de CEP)
  function lerFaixas(wb) {
    let melhor = null;
    for (const nm of wb.SheetNames) {
      const A = XLSX.utils.sheet_to_json(wb.Sheets[nm], { header: 1, raw: true, defval: null }); if (!A.length) continue;
      let ini = -1, fim = -1, uma = -1, h = -1;
      for (let r = 0; r < Math.min(A.length, 40) && h < 0; r++) {
        const row = (A[r] || []).map(norm), cand = (re, ex) => row.findIndex((c, i) => c.includes("CEP") && re.test(c) && !(ex && ex.test(c)));
        const ORIG = /ORIGEM|REMET/;
        let i = cand(/DESTINO.*(INI|INICIO|DE\b)|(INI|INICIO|INICIAL|DE\b).*DESTINO/, null); if (i < 0) i = cand(/\bINI|INICIO|INICIAL|\bDE\b|\bMIN/, ORIG);
        let f = cand(/DESTINO.*(FIM|FINAL|ATE)|(FIM|FINAL|ATE).*DESTINO/, null); if (f < 0) f = cand(/\bFIM|FINAL|\bATE\b|\bMAX/, ORIG);
        if (i < 0 || f < 0) { const ii = row.findIndex((c) => /^(FAIXA )?(INICIAL|INICIO|DE)$/.test(c)), ff = row.findIndex((c) => /^(FAIXA )?(FINAL|FIM|ATE)$/.test(c)); if (ii >= 0 && ff >= 0) { i = ii; f = ff; } }
        if (i >= 0 && f >= 0 && i !== f) { ini = i; fim = f; h = r; break; }
        const u = row.findIndex((c) => /\bCEP|FAIXA/.test(c) && !ORIG.test(c)); if (u >= 0 && uma < 0) { uma = u; h = r; }
      }
      const corpo = A.slice(h + 1); let F = [];
      if (ini >= 0) corpo.forEach((r) => { const a = cepN(r && r[ini]), b = cepN(r && r[fim]); if (a && b) F.push(a <= b ? [a, b] : [b, a]); });
      if (!F.length) {
        // sem cabeçalho claro: procura células com "01000-000 a 01999-999" ou as duas primeiras colunas que parecem CEP
        const nc = Math.max(...corpo.slice(0, 500).map((r) => (r || []).length), 0), conta = Array(nc).fill(0); let cheias = 0;
        corpo.forEach((r) => { if (!r) return; const m = r.map((c) => String(c ?? "").match(/\d{5}-?\d{3}/g)).find((x) => x && x.length >= 2);
          if (m) { const a = cepN(m[0]), b = cepN(m[1]); if (a && b) F.push(a <= b ? [a, b] : [b, a]); } });
        if (!F.length) {
          const amostra = corpo.slice(0, 2000); amostra.forEach((r) => { if (!r || !r.some((c) => c != null && c !== "")) return; cheias++; r.forEach((c, i) => { if (cepN(c)) conta[i]++; }); });
          const cols = conta.map((n, i) => [i, n]).filter(([, n]) => cheias && n / cheias >= 0.6).map(([i]) => i);
          if (uma >= 0 && !cols.includes(uma) && conta[uma] / (cheias || 1) >= 0.6) cols.unshift(uma);
          if (cols.length >= 2) { ini = cols[0]; fim = cols[1]; corpo.forEach((r) => { const a = cepN(r && r[ini]), b = cepN(r && r[fim]); if (a && b) F.push(a <= b ? [a, b] : [b, a]); }); }
          else if (cols.length === 1) corpo.forEach((r) => { const a = cepN(r && r[cols[0]]); if (a) F.push([a, a]); });
        }
      }
      if (F.length && (!melhor || F.length > melhor.linhas)) melhor = { aba: nm, linhas: F.length, faixas: juntar(F) };
    }
    return melhor;
  }

  // ---------- telas ----------
  function montar() {
    if (montado) return; montado = true;
    pag.innerHTML = `
      <section class="filtros-cartao filtros-ger" aria-label="Filtros"><span class="filtros-rot">⛉ Filtros</span>
        <label>Busca<input id="cn-busca" type="search" placeholder="Pedido, NF, CEP ou cidade"></label>
        <label>Transportadora<select id="cn-tp"><option value="">Todas</option></select></label>
</section>
      <div class="titulo-pagina com-acoes"><div><h1>Cidade não atendida</h1>
        <p class="sub">Pedidos <b>em andamento</b> (fora entregues e cancelados) faturados para uma transportadora que <b>não atende o CEP</b> de entrega pela tabela de frete dela. A transportadora do pedido é a do <b>redespacho</b> do Promob quando houver, senão a <b>Transportadora Promob</b>.</p>
        <p id="cn-info" class="info-base">Carregando…</p></div>
        <div class="acoes-robo"><label class="btn amarelo">⇪ Subir várias tabelas<input id="cn-arq" type="file" accept=".xlsx,.xlsm,.xls,.csv" multiple hidden></label>
          <button id="cn-xl" class="btn contorno" type="button">⬇ Excel</button></div></div>
      <section class="cartao" id="cn-pend" hidden></section>
      <section class="cartao"><h2>Tabelas de frete por transportadora</h2><p class="sub">Clique em <b>⇪ Inserir tabela</b> ao lado da transportadora e escolha o arquivo dela. Para trocar, é só inserir de novo.</p><div class="tabela-wrap" style="max-height:460px"><table class="tabela-pedidos" id="cn-tabs"></table></div></section>
      <section class="kpis" id="cn-cards"></section>
      <div class="dp-grid">
        <section class="cartao"><h2>Por transportadora</h2><div class="tabela-wrap" style="max-height:440px"><table class="tabela-pedidos" id="cn-tptab"></table></div></section>
        <section class="cartao"><h2>Cidades fora da tabela</h2><div class="tabela-wrap" style="max-height:440px"><table class="tabela-pedidos" id="cn-cid"></table></div></section></div>
      <section class="cartao"><h2 id="cn-titulo">Pedidos</h2><div class="tabela-wrap" style="max-height:640px"><table class="tabela-pedidos" id="cn-lista"></table></div><p id="cn-vazio" class="vazio" hidden>Nada aqui.</p></section>
`;
    $("cn-arq").addEventListener("change", (e) => { const fs = [...e.target.files]; e.target.value = ""; if (fs.length) subir(fs); });
    $("cn-busca").addEventListener("input", (e) => { busca = e.target.value.trim().toLowerCase(); desenhar(); });
    $("cn-tp").addEventListener("change", (e) => { fTp = e.target.value; desenhar(); });
    $("cn-xl").addEventListener("click", excel);
    pag.addEventListener("change", async (e) => { const inp = e.target.closest("[data-cn-up]"); if (!inp) return; const f = inp.files[0], nome = inp.dataset.cnUp, somar = inp.hasAttribute("data-cn-somar"); inp.value = ""; if (!f) return;
      try { const r = lerFaixas(XLSX.read(await f.arrayBuffer(), { type: "array" }));
        if (!r) return toast(`Não achei faixas de CEP em "${f.name}". Me mande esse arquivo no chat para eu ajustar a leitura.`, true);
        if (await gravar({ arquivo: f.name, ...r, transp: nome }, somar)) { calcular(); desenhar(); } } catch (err) { toast(`Não consegui ler "${f.name}": ${err.message || err}`, true); } });
    pag.addEventListener("click", (e) => {
      const c = e.target.closest("[data-cn]"); if (c) { card = c.dataset.cn; desenhar(); return; }
      const t = e.target.closest("[data-cn-tp]"); if (t) { fTp = fTp === t.dataset.cnTp ? "" : t.dataset.cnTp; $("cn-tp").value = fTp; if (t.dataset.cnCard) card = t.dataset.cnCard; desenhar(); $("cn-lista").scrollIntoView({ behavior: "smooth", block: "start" }); return; }
      const ci = e.target.closest("[data-cn-cid]"); if (ci) { fCid = fCid === ci.dataset.cnCid ? "" : ci.dataset.cnCid; card = "fora"; desenhar(); $("cn-lista").scrollIntoView({ behavior: "smooth", block: "start" }); return; }
      const s = e.target.closest("[data-cn-salvar]"); if (s) { salvarPend(+s.dataset.cnSalvar); return; }
      if (e.target.closest("[data-cn-salvar-tudo]")) { salvarTodas(); return; }
      const d = e.target.closest("[data-cn-desc]"); if (d) { PEND.splice(+d.dataset.cnDesc, 1); desenharPend(); return; }
      const a = e.target.closest("[data-cn-apagar]"); if (a) { apagar(a.dataset.cnApagar); return; }
    });
  }

  // transportadoras que aparecem na base (para a caixinha) + as que já têm tabela
  function nomesTp() { const S = new Map(); LIN.forEach((x) => { if (x.tp && !S.has(K(x.tp))) S.set(K(x.tp), une(x.tp)); }); TABS.forEach((t) => { if (!S.has(K(t.transp))) S.set(K(t.transp), t.transp); }); return [...S.values()].sort((a, b) => a.localeCompare(b)); }
  function adivinhar(arquivo) {
    const a = " " + norm(arquivo.replace(/\.[^.]+$/, "")) + " ";
    let best = "", nota = 0;
    nomesTp().forEach((n) => { const w = norm(n).split(" ").filter((p) => p.length >= 3 && !/^(TRANSPORTES?|LOGISTICA|LTDA|CARGAS|EXPRESS|STANDARD)$/.test(p));
      const s = w.filter((p) => a.includes(" " + p + " ") || a.includes(p)).length; if (s > nota) { nota = s; best = n; } });
    return best;
  }

  async function subir(fs) {
    if (!BASE) { try { await lerBase(); } catch (_) {} }
    for (const f of fs) {
      try {
        const wb = XLSX.read(await f.arrayBuffer(), { type: "array" }); const r = lerFaixas(wb);
        if (!r) { toast(`Não achei faixas de CEP em "${f.name}". Me mande esse arquivo no chat para eu ajustar a leitura.`, true); continue; }
        PEND.push({ arquivo: f.name, ...r, transp: adivinhar(f.name) });
      } catch (e) { toast(`Não consegui ler "${f.name}": ${e.message || e}`, true); }
    }
    desenharPend();
  }
  function desenharPend() {
    const el = $("cn-pend"); el.hidden = !PEND.length; if (!PEND.length) { el.innerHTML = ""; return; }
    const opts = nomesTp();
    el.innerHTML = `<h2>De qual transportadora é cada tabela?</h2><p class="sub">Escolha a transportadora (pode digitar se não estiver na lista) e salve. Confira se as faixas lidas fazem sentido.</p>
      <datalist id="cn-dl">${opts.map((n) => `<option value="${esc(n)}">`).join("")}</datalist>
      <div class="tabela-wrap"><table class="tabela-pedidos"><thead><tr><th>Arquivo</th><th>Faixas de CEP lidas</th><th>Transportadora</th><th></th></tr></thead><tbody>`
      + PEND.map((p, i) => `<tr><td>${esc(p.arquivo)}<br><small>aba ${esc(p.aba)}</small></td><td><b>${fmt(p.faixas.length)}</b> faixas (${fmt(p.linhas)} linhas)<br><small>de ${cepFmt(p.faixas[0][0])} até ${cepFmt(p.faixas[p.faixas.length - 1][1])}</small></td>
        <td><input list="cn-dl" data-cn-nome="${i}" value="${esc(p.transp)}" placeholder="Escolha a transportadora" style="min-width:240px"></td>
        <td><button class="btn amarelo" type="button" data-cn-salvar="${i}">Salvar</button> <button class="btn contorno" type="button" data-cn-desc="${i}">Descartar</button></td></tr>`).join("")
      + `</tbody></table></div>${PEND.length > 1 ? `<p><button class="btn amarelo" type="button" data-cn-salvar-tudo>Salvar todas</button></p>` : ""}`;
    el.querySelectorAll("[data-cn-nome]").forEach((inp) => inp.addEventListener("input", () => { PEND[+inp.dataset.cnNome].transp = inp.value.trim(); }));
  }
  async function gravar(p, somar) {
    const nome = String(p.transp || "").trim(); if (!nome) { toast(`Escolha a transportadora de "${p.arquivo}".`, true); return false; }
    const ja = somar && TABS.find((t) => K(t.transp) === K(nome));
    if (ja) p = { ...p, arquivo: `${ja.arquivo} + ${p.arquivo}`, aba: ja.aba, linhas: (ja.linhas || 0) + p.linhas, faixas: juntar([...(ja.faixas || []).map((f) => [...f]), ...p.faixas]) };
    let quem = null; try { quem = (await sb().auth.getUser()).data.user.email; } catch (_) {}
    const row = { transp: nome, arquivo: p.arquivo, aba: p.aba, faixas: p.faixas, linhas: p.linhas, enviado_por: quem, enviado_em: new Date().toISOString() };
    TABS = TABS.filter((t) => K(t.transp) !== K(nome)).concat(row);
    try { localStorage.setItem(LS, JSON.stringify(TABS)); } catch (_) {}
    try {
      const velhas = TABS.filter((t) => K(t.transp) === K(nome) && t.transp !== nome).map((t) => t.transp);
      if (velhas.length) await sb().from("cep_tabelas").delete().in("transp", velhas);
      const { error } = await sb().from("cep_tabelas").upsert(row); if (error) throw error;
      toast(`Tabela de ${nome} salva: ${fmt(p.faixas.length)} faixas de CEP${ja ? " (somando as tabelas)" : ""}.`);
    } catch (e) { toast(/cep_tabelas|does not exist|schema cache/i.test(e.message || "") ? "Tabela lida (só neste navegador). Para todos verem, rode a parte 136 no Supabase." : "Lida, mas não salvou para todos: " + (e.message || e), true); }
    return true;
  }
  async function salvarPend(i) { const p = PEND[i]; if (p && (await gravar(p))) { PEND.splice(i, 1); desenharPend(); calcular(); desenhar(); } }
  async function salvarTodas() { for (let i = PEND.length - 1; i >= 0; i--) if (await gravar(PEND[i])) PEND.splice(i, 1); desenharPend(); calcular(); desenhar(); }
  async function apagar(nome) {
    if (!confirm(`Apagar a tabela de frete de ${nome}? Os pedidos dela voltam para "Sem tabela".`)) return;
    TABS = TABS.filter((t) => t.transp !== nome); try { localStorage.setItem(LS, JSON.stringify(TABS)); } catch (_) {}
    try { await sb().from("cep_tabelas").delete().eq("transp", nome); } catch (_) {}
    calcular(); desenhar();
  }

  // ---------- dados ----------
  async function lerBase() {
    const inf = await sb().from("base_info").select("enviado_em").limit(1); const versao = inf.data && inf.data[0] && inf.data[0].enviado_em;
    const COL = "pedido,nf,canal,uf,cidade,transportadora,status_intelipost,cep:extra->>cep,tp:extra->>transp_promob,rd:extra->>redespacho,fat:extra->>faturamento";
    BASE = window.__buscarComCache ? await window.__buscarComCache("base_pedidos", "pedido", COL, versao)
      : await (async () => { const out = []; let ult = ""; for (;;) { let q = sb().from("base_pedidos").select(COL).order("pedido").limit(1000); if (ult) q = q.gt("pedido", ult);
          const { data, error } = await q; if (error) throw error; out.push(...data); if (data.length < 1000) break; ult = data[data.length - 1].pedido; } return out; })();
    BASE.__versao = versao;
    // fechados pelo arquivo da Intelipost (mais novo que a base) também saem
    let FECH = new Set(); try { const fi = await sb().from("fechados_info").select("enviado_em").limit(1); const fv = fi.data && fi.data[0] && fi.data[0].enviado_em;
      if (window.__buscarComCache) FECH = new Set((await window.__buscarComCache("intelipost_fechados", "pedido", "pedido", fv)).map((x) => x.pedido)); } catch (_) {}
    LIN = BASE.map((b) => { const red = valido(b.rd); const tp = red ? b.rd : valido(b.tp) ? b.tp : b.transportadora || "";
      return { ...b, tp, red, tpOrig: !red && !valido(b.tp) && b.transportadora ? "Intelipost" : "", c: cepN(b.cep) }; })
      .filter((x) => stDe(x.status_intelipost) === "aberto" && !FECH.has(x.pedido));   // Brenda 18/12: só pedidos em andamento (fora entregues e cancelados)
  }
  async function carregar() {
    montar();
    $("cn-info").textContent = "Lendo as tabelas de frete e a base…";
    try { const { data, error } = await sb().from("cep_tabelas").select("*"); if (error) throw error; TABS = data || []; }
    catch (_) { try { TABS = JSON.parse(localStorage.getItem(LS) || "[]"); } catch (__) { TABS = []; } }
    try { await lerBase(); } catch (e) { $("cn-info").textContent = "Não consegui ler a base: " + (e.message || e); return; }
    calcular(); desenhar();
  }
  const stDe = (s) => /^ENTREG/i.test(norm(s)) ? "entregue" : /CANCEL|DEVOL/i.test(norm(s)) ? "cancelado" : "aberto";
  function calcular() {
    const M = new Map(TABS.map((t) => [K(t.transp), t]));
    LIN.forEach((x) => { const t = x.tp ? M.get(K(x.tp)) : null; x.tpU = x.tp ? une(x.tp) : "(sem transportadora)"; x.st = stDe(x.status_intelipost);
      x.sit = !x.c ? "semcep" : !t ? "semtab" : dentro(t.faixas, x.c) ? "ok" : "fora"; });
    const tps = [...new Set(LIN.map((x) => x.tpU))].sort((a, b) => a.localeCompare(b));
    $("cn-tp").innerHTML = `<option value="">Todas</option>` + tps.map((t) => `<option${t === fTp ? " selected" : ""}>${esc(t)}</option>`).join("");
    $("cn-info").textContent = `${fmt(TABS.length)} tabela(s) de frete · ${fmt(LIN.length)} pedidos em andamento na base${BASE && BASE.__versao ? " (enviada " + new Date(BASE.__versao).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) + ")" : ""}.`;
    if (PEND.length) desenharPend();
  }
  const SIT = [["fora", "🚫 CEP fora da tabela", "vermelho", "a transportadora faturada não atende esse CEP"], ["ok", "✓ Atendidos", "verde", "CEP dentro das faixas da tabela"],
    ["semtab", "📄 Sem tabela da transportadora", "ambar", "suba a tabela de frete dessa transportadora"], ["semcep", "❔ Sem CEP na base", "", "a base não trouxe o CEP de entrega"]];
  const SITN = Object.fromEntries(SIT.map((s) => [s[0], s[1]]));
  function desenhar() {
    montar();
    const B = LIN.filter((x) => (fSt === "todos" || x.st === fSt) && (!fTp || x.tpU === fTp)
      && (!busca || [x.pedido, x.nf, x.cep, x.cidade, x.c && cepFmt(x.c)].some((v) => String(v || "").toLowerCase().includes(busca))));
    const n = (k) => B.filter((x) => x.sit === k).length;
    const kp = (k, rot, cor, sub, v) => `<button class="kpi ${cor}${card === k ? " ativa" : ""}" data-cn="${k}"><span class="kpi-rot">${rot}</span><b class="kpi-num">${fmt(v)}</b><small>${sub}</small></button>`;
    $("cn-cards").innerHTML = kp("todos", "Pedidos", "", "em andamento na base", B.length) + SIT.map(([k, r, c, s]) => kp(k, r, c, s, n(k))).join("");
    // por transportadora
    const G = new Map(); B.forEach((x) => { const g = G.get(x.tpU) || { n: 0, fora: 0, ok: 0, semtab: 0, semcep: 0 }; g.n++; g[x.sit]++; G.set(x.tpU, g); });
    const TM = new Map(TABS.map((t) => [K(t.transp), t]));
    $("cn-tptab").innerHTML = `<thead><tr><th>Transportadora</th><th>Tabela de frete</th><th>Pedidos</th><th>Fora da tabela</th><th>% fora</th><th>Atendidos</th></tr></thead><tbody>`
      + [...G].sort((a, b) => b[1].fora - a[1].fora || b[1].n - a[1].n).map(([t, g]) => { const tb = TM.get(K(t));
        return `<tr${t === fTp ? ' class="sel"' : ""}><td><a href="#" data-cn-tp="${esc(t)}" onclick="return false">${esc(t)}</a></td><td>${tb ? `✓ <small>${esc(br(tb.enviado_em))}</small>` : '<small style="color:#b7791f">falta subir</small>'}</td>
          <td>${fmt(g.n)}</td><td>${g.fora ? `<a href="#" data-cn-tp="${esc(t)}" data-cn-card="fora" onclick="return false" style="color:#c0392b;font-weight:700">${fmt(g.fora)}</a>` : ""}</td><td>${tb ? pct(g.fora, g.fora + g.ok) : ""}</td><td>${g.ok ? fmt(g.ok) : ""}</td></tr>`; }).join("") + "</tbody>";
    const C = new Map(); B.filter((x) => x.sit === "fora").forEach((x) => { const k = `${x.cidade || "?"} / ${x.uf || "?"}`; const g = C.get(k) || { n: 0, tp: new Set() }; g.n++; g.tp.add(x.tpU); C.set(k, g); });
    $("cn-cid").innerHTML = `<thead><tr><th>Cidade / UF</th><th>Pedidos</th><th>Transportadoras</th></tr></thead><tbody>`
      + ([...C].sort((a, b) => b[1].n - a[1].n).slice(0, 200).map(([k, g]) => `<tr${k === fCid ? ' class="sel"' : ""}><td><a href="#" data-cn-cid="${esc(k)}" onclick="return false">${esc(k)}</a></td><td>${fmt(g.n)}</td><td><small>${esc([...g.tp].join(", "))}</small></td></tr>`).join("")
        || `<tr><td colspan="3" class="vazio">${TABS.length ? "Nenhum pedido fora da tabela." : "Suba as tabelas de frete para conferir."}</td></tr>`) + "</tbody>";
    let F = card === "todos" ? B : B.filter((x) => x.sit === card);
    if (fCid) F = F.filter((x) => `${x.cidade || "?"} / ${x.uf || "?"}` === fCid);
    $("cn-titulo").textContent = `${card === "todos" ? "Todos os pedidos" : SITN[card]}${fTp ? " · " + fTp : ""}${fCid ? " · " + fCid : ""} (${fmt(F.length)})`;
    $("cn-lista").innerHTML = `<thead><tr><th>Pedido</th><th>NF</th><th>Canal</th><th>Transportadora faturada</th><th>UF</th><th>Cidade</th><th>CEP</th><th>Status Intelipost</th><th>Faturamento</th><th>Situação</th></tr></thead><tbody>`
      + F.slice(0, 1500).map((x) => `<tr><td>${esc(x.pedido)}</td><td>${esc(x.nf)}</td><td>${esc(x.canal)}</td><td>${esc(x.tpU)}${x.red ? "<br><small>redespacho</small>" : x.tpOrig ? "<br><small>sem Promob: Intelipost</small>" : ""}</td>
        <td>${esc(x.uf)}</td><td>${esc(x.cidade)}</td><td>${x.c ? cepFmt(x.c) : esc(x.cep || "")}</td><td>${esc(x.status_intelipost)}</td><td>${esc(br(x.fat))}</td><td>${esc(SITN[x.sit])}</td></tr>`).join("") + "</tbody>";
    $("cn-vazio").hidden = F.length > 0; lista = F;
    const PT = new Map(); LIN.forEach((x) => { if (x.tp) { const k = K(x.tp); PT.set(k, PT.get(k) || { nome: x.tpU, n: 0 }); PT.get(k).n++; } });
    TABS.forEach((t) => { if (!PT.has(K(t.transp))) PT.set(K(t.transp), { nome: t.transp, n: 0 }); });
    const TAB = new Map(TABS.map((t) => [K(t.transp), t]));
    $("cn-tabs").innerHTML = `<thead><tr><th>Transportadora</th><th>Pedidos na base</th><th>Tabela de frete</th><th>Faixas de CEP</th><th>Enviada</th><th></th></tr></thead><tbody>`
      + [...PT].sort((a, b) => (!!TAB.get(a[0]) - !!TAB.get(b[0])) || b[1].n - a[1].n).map(([k, p]) => { const t = TAB.get(k);
        return `<tr><td><b>${esc(p.nome)}</b></td><td>${fmt(p.n)}</td><td>${t ? "✓ " + esc(t.arquivo || "") : '<span style="color:#b7791f">falta inserir</span>'}</td>
        <td>${t ? fmt((t.faixas || []).length) + (t.faixas && t.faixas.length ? `<br><small>${cepFmt(t.faixas[0][0])} a ${cepFmt(t.faixas[t.faixas.length - 1][1])}</small>` : "") : ""}</td>
        <td>${t && t.enviado_em ? new Date(t.enviado_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) + (t.enviado_por ? `<br><small>${esc(String(t.enviado_por).split("@")[0])}</small>` : "") : ""}</td>
        <td style="white-space:nowrap"><label class="btn ${t ? "contorno" : "amarelo"}">⇪ ${t ? "Trocar tabela" : "Inserir tabela"}<input type="file" accept=".xlsx,.xlsm,.xls,.csv" data-cn-up="${esc(t ? t.transp : p.nome)}" hidden></label>${t ? ` <label class="btn contorno" title="A transportadora tem mais de uma tabela (ex.: outra filial/região): soma as faixas de CEP com a que já está">➕ Somar outra tabela<input type="file" accept=".xlsx,.xlsm,.xls,.csv" data-cn-up="${esc(t.transp)}" data-cn-somar hidden></label>` : ""}${t ? ` <button class="btn contorno" type="button" data-cn-apagar="${esc(t.transp)}">🗑</button>` : ""}</td></tr>`; }).join("") + "</tbody>";
  }
  function excel() {
    if (!lista.length) return toast("Nada para exportar.", true);
    const L = lista.map((x) => ({ Pedido: x.pedido, NF: x.nf, Canal: x.canal, "Transportadora faturada": x.tpU, "Veio do": x.red ? "Redespacho Promob" : x.tpOrig ? "Intelipost (sem Promob)" : "Transportadora Promob",
      UF: x.uf, Cidade: x.cidade, CEP: x.c ? cepFmt(x.c) : x.cep || "", "Status Intelipost": x.status_intelipost, Faturamento: br(x.fat), Situação: SITN[x.sit].replace(/^\S+\s/, "") }));
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(L), "Cidade não atendida"); XLSX.writeFile(wb, `cidade_nao_atendida_${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  new MutationObserver(() => { if (!pag.hidden && window.__sb) carregar(); }).observe(pag, { attributes: true, attributeFilter: ["hidden"] });
  if (!pag.hidden) setTimeout(carregar, 1500);
})();
