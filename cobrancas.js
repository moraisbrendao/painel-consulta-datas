// 📌 Minhas cobranças (Brenda 30/12): controle pessoal do que ela cobrou de setores e transportadoras.
// Toda cobrança nasce com data para voltar e só sai da lista quando é finalizada com a resolução.
// Quem vê é decidido no banco: tabela cobranca_acesso + RLS em minhas_cobrancas (cada login só lê as próprias linhas).
// Nenhum login, e-mail ou dado de cobrança fica neste arquivo (repositório público).
(function () {
  const $ = (id) => document.getElementById(id);
  if (!$("pagina-cobrancas")) return;
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (s) => { const [a, b, c] = String(s).slice(0, 10).split("-").map(Number); return new Date(a, b - 1, c); };
  const hoje = () => ymd(new Date());
  const addUteis = (n) => { const d = new Date(); let k = 0; while (k < n) { d.setDate(d.getDate() + 1); const w = d.getDay(); if (w && w < 6) k++; } return ymd(d); };
  const addDias = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
  const br = (s) => { if (!s) return ""; const d = typeof s === "string" && s.length === 10 ? parse(s) : new Date(s); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`; };
  const brh = (iso) => { const d = new Date(iso); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const dias = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
  const diaLocal = (iso) => ymd(new Date(iso));
  const toast = (msg, erro) => { const t = $("toast"); if (!t) return; t.textContent = msg; t.classList.toggle("erro", !!erro); t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), erro ? 7000 : 3500); };
  const sb = () => window.__sb;
  const ATAL = [["Amanhã (útil)", () => addUteis(1)], ["+2 úteis", () => addUteis(2)], ["+3 úteis", () => addUteis(3)], ["1 semana", () => addDias(7)]];
  const NOME = { criada: "Cobrança registrada", cobranca: "Cobrei de novo", resposta: "Responderam", adiado: "Data alterada", final: "Finalizada", reaberta: "Reaberta" };
  const GR = [["atr", "Atrasadas", "var(--vermelho)", "passou a data de voltar", "vermelho"], ["hoje", "Para hoje", "#e08a00", "cobrar ou conferir hoje", "laranja"],
    ["agu", "Aguardando resposta", "var(--azul)", "próximo retorno já marcado", "azul"], ["fin", "Finalizadas", "var(--verde)", "últimos 7 dias", "verde"]];

  let liberado = false, itens = [], card = "", carregou = false;

  const grupo = (x) => { if (x.status === "finalizada") return "fin"; const h = hoje(); return x.retorno < h ? "atr" : x.retorno === h ? "hoje" : "agu"; };
  const recenteFin = (x) => x.finalizado_em && diaLocal(x.finalizado_em) >= addDias(-7);

  function atalhos(box, inp) {
    box.innerHTML = ATAL.map((a, i) => `<button type="button" data-i="${i}">${a[0]}</button>`).join("");
    box.addEventListener("click", (e) => { const b = e.target.closest("button[data-i]"); if (b) inp.value = ATAL[b.dataset.i][1](); });
  }
  atalhos($("cob-n-atal"), $("cob-n-ret")); atalhos($("cob-d-atal"), $("cob-d-ret"));
  $("cob-n-ret").value = addUteis(1);

  // ---------- acesso ----------
  async function checarAcesso() {
    const c = sb(); if (!c) return null;
    const { data: s } = await c.auth.getSession(); if (!s || !s.session) return null;
    const { data, error } = await c.rpc("cob_liberado");
    if (error) return false;   // parte 143 ainda não rodada, ou sem permissão
    return data === true;
  }
  let ultimoUid = null;
  async function vigiar() {
    const c = sb(); let uid = null;
    try { const { data: s } = c ? await c.auth.getSession() : { data: null }; uid = s && s.session ? s.session.user.id : null; } catch (_) {}
    if (uid !== ultimoUid) {
      ultimoUid = uid; liberado = false; itens = []; carregou = false;
      if (uid) { try { liberado = (await checarAcesso()) === true; } catch (_) { liberado = false; } }
      const b = $("menu-cobrancas"); b.hidden = !liberado; b.style.display = liberado ? "" : "none";
      if (liberado) carregar(); else { $("cob-listas").innerHTML = '<p class="cob-vazio">Esta aba não está liberada para o seu login.</p>'; $("cob-cards").innerHTML = ""; $("cob-novo-cartao").hidden = true; }
    }
  }
  setInterval(vigiar, 4000); setTimeout(vigiar, 1200);

  // ---------- dados ----------
  async function carregar() {
    if (!liberado) return;
    $("cob-novo-cartao").hidden = false;
    $("cob-info").textContent = "Carregando…";
    const { data, error } = await sb().from("minhas_cobrancas").select("*").order("retorno");
    if (error) { $("cob-info").textContent = "Não consegui carregar: " + error.message; return; }
    itens = data || []; carregou = true;
    $("cob-info").textContent = `Atualizado às ${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}. O que não for tratado hoje aparece amanhã em vermelho.`;
    desenhar();
  }
  async function gravar(x, novo) {
    const campos = { quem: x.quem, tipo: x.tipo, canal: x.canal, pedido: x.pedido || null, nf: x.nf || null, assunto: x.assunto, retorno: x.retorno, status: x.status,
      resolucao: x.resolucao || null, finalizado_em: x.finalizado_em || null, hist: x.hist || [], atualizado_em: new Date().toISOString() };
    const q = novo ? sb().from("minhas_cobrancas").insert(campos).select().single() : sb().from("minhas_cobrancas").update(campos).eq("id", x.id).select().single();
    const { data, error } = await q;
    if (error) { toast("Não salvou: " + error.message, true); return null; }
    const i = itens.findIndex((z) => z.id === data.id); if (i >= 0) itens[i] = data; else itens.push(data);
    desenhar(); return data;
  }

  // ---------- tela ----------
  function visiveis() {
    const q = $("cob-busca").value.trim().toLowerCase(), fq = $("cob-fquem").value;
    return itens.filter((x) => (!fq || x.quem === fq) && (!q || [x.pedido, x.nf, x.assunto, x.quem, x.canal, x.resolucao, ...(x.hist || []).map((h) => h.txt)].join(" ").toLowerCase().includes(q)));
  }
  function linha(x) {
    const g = grupo(x), h = hoje(), hist = x.hist || [];
    const n = hist.filter((e) => e.tipo === "cobranca" || e.tipo === "criada").length || 1;
    const ult = hist.length ? hist[hist.length - 1].em : x.criado_em;
    const cor = GR.find((r) => r[0] === g)[2];
    const tag = g === "atr" ? `<span class="cob-tag vm">${dias(x.retorno, h)} dia(s) de atraso</span>` : g === "hoje" ? '<span class="cob-tag am">hoje</span>' : g === "agu" ? `<span class="cob-tag">volta em ${br(x.retorno)}</span>` : '<span class="cob-tag vd">finalizada</span>';
    const acts = g === "fin" ? '<button class="btn mini" data-a="reabrir">Reabrir</button>'
      : '<button class="btn mini verde" data-a="fin">✓ Finalizar</button><button class="btn mini" data-a="cob">Cobrei de novo</button><button class="btn mini" data-a="resp">Responderam</button><button class="btn mini" data-a="adiar">Mudar data</button>';
    const lis = hist.slice().reverse().map((e) => `<li><em>${brh(e.em)} · ${esc(NOME[e.tipo] || e.tipo)}${e.retorno ? " · voltar em " + br(e.retorno) : ""}</em>${e.txt ? "<br>" + esc(e.txt) : ""}</li>`).join("");
    return `<div class="cob-it" style="--c:${cor}" data-id="${esc(x.id)}">
      <div class="cob-t">${esc(x.assunto)}</div>
      <div class="cob-m"><span><b>${esc(x.quem)}</b> · ${esc(x.tipo || "")}</span>${x.pedido ? `<span>Pedido <b>${esc(x.pedido)}</b></span>` : ""}${x.nf ? `<span>NF <b>${esc(x.nf)}</b></span>` : ""}<span>${esc(x.canal || "")}</span>
        <span>aberta em ${br(x.criado_em)}</span><span>${n}× cobrado</span>${g !== "fin" ? `<span>${dias(diaLocal(ult), h)} dia(s) sem novidade</span>` : `<span>finalizada em ${br(x.finalizado_em)}</span>`}${tag}</div>
      ${g === "fin" && x.resolucao ? `<div class="cob-m" style="color:var(--texto)"><span><b>Resolução:</b> ${esc(x.resolucao)}</span></div>` : ""}
      <div class="cob-acts">${acts}</div>
      ${lis ? `<details><summary>Histórico (${hist.length})</summary><ol>${lis}</ol></details>` : ""}
    </div>`;
  }
  function desenhar() {
    const cont = { atr: 0, hoje: 0, agu: 0, fin: 0 };
    itens.forEach((x) => { const g = grupo(x); if (g !== "fin") cont[g]++; else if (recenteFin(x)) cont.fin++; });
    const mc = $("menu-cob"); mc.textContent = cont.atr + cont.hoje; mc.hidden = !(cont.atr + cont.hoje);
    if ($("pagina-cobrancas").hidden && carregou) return;
    $("cob-cards").innerHTML = GR.map(([k, nome, , sub, cls]) => `<button class="kpi ${cls}${card === k ? " ativa" : ""}" data-cob="${k}" type="button"><span class="kpi-rot">${nome}</span><b class="kpi-num">${cont[k]}</b><small>${sub}</small></button>`).join("");
    const quems = [...new Set(itens.map((x) => x.quem))].sort((a, b) => a.localeCompare(b, "pt"));
    const fq = $("cob-fquem").value;
    $("cob-fquem").innerHTML = '<option value="">Todos</option>' + quems.map((q) => `<option${q === fq ? " selected" : ""}>${esc(q)}</option>`).join("");
    $("cob-l-quem").innerHTML = quems.map((q) => `<option value="${esc(q)}">`).join("");
    const vis = visiveis(); let html = "";
    for (const [k, tit, cor, sub] of GR) {
      if (card && card !== k) continue;
      let l = vis.filter((x) => grupo(x) === k);
      if (k === "fin") { l = l.filter(recenteFin).sort((a, b) => String(b.finalizado_em).localeCompare(String(a.finalizado_em))); if (!card && !l.length) continue; }
      else l.sort((a, b) => a.retorno.localeCompare(b.retorno) || String(a.criado_em).localeCompare(String(b.criado_em)));
      html += `<section class="cob-sec"><h2><span class="cob-dot" style="--c:${cor}"></span>${tit} <small>${l.length} · ${sub}</small></h2>${l.length ? l.map(linha).join("") : `<p class="cob-vazio">${k === "atr" ? "Nada atrasado. 👏" : "Nada aqui."}</p>`}</section>`;
    }
    if (!itens.length) html = '<p class="cob-vazio">Nenhuma cobrança ainda. Registre a primeira acima ou pelo botão 📌 Acompanhar no detalhe de um pedido.</p>' + html;
    $("cob-listas").innerHTML = html;
  }

  // ---------- registrar ----------
  $("cob-novo").addEventListener("submit", async (e) => {
    e.preventDefault(); if (!liberado) return;
    const agora = new Date().toISOString(), canal = $("cob-n-canal").value, ret = $("cob-n-ret").value;
    const x = { quem: $("cob-n-quem").value.trim(), tipo: $("cob-n-tipo").value, canal, pedido: $("cob-n-ped").value.trim(), nf: $("cob-n-nf").value.trim(),
      assunto: $("cob-n-ass").value.trim(), retorno: ret, status: "aberta", hist: [{ em: agora, tipo: "criada", txt: "Cobrado por " + canal, retorno: ret }] };
    if (!x.quem || !x.assunto || !x.retorno) return;
    if (await gravar(x, true)) { toast(`📌 Registrado. Volta em ${br(ret)}.`); ["cob-n-ped", "cob-n-nf", "cob-n-ass"].forEach((i) => ($(i).value = "")); $("cob-n-ret").value = addUteis(1); }
  });

  // ---------- diálogo ----------
  const CFG = {
    nova: { t: "📌 Acompanhar este pedido", r: "O que cobrei (obrigatório)", req: true, ok: "📌 Registrar" },
    fin: { t: "Finalizar cobrança", r: "O que foi resolvido? (obrigatório)", req: true, semData: true, ok: "✓ Finalizar" },
    cob: { t: "Cobrei de novo", r: "Como cobrou / observação (opcional)", ok: "Salvar" },
    resp: { t: "Responderam", r: "O que responderam? (obrigatório)", req: true, ok: "Salvar" },
    adiar: { t: "Mudar data de retorno", r: "Motivo (opcional)", ok: "Salvar" },
    reabrir: { t: "Reabrir cobrança", r: "Por que reabriu? (opcional)", ok: "Reabrir" }
  };
  let acao = null;
  function abrir(a, x) {
    acao = { a, x }; const c = CFG[a];
    $("cob-d-tit").textContent = c.t;
    $("cob-d-sub").textContent = a === "nova" ? [x.pedido && "Pedido " + x.pedido, x.nf && "NF " + x.nf].filter(Boolean).join(" · ") : `${x.assunto} · ${x.quem}`;
    $("cob-d-novo").hidden = a !== "nova";
    if (a === "nova") { $("cob-d-quem").value = x.quem || ""; $("cob-d-tipo").value = "Transportadora"; $("cob-d-canal").value = "E-mail"; }
    $("cob-d-rtxt").textContent = c.r; $("cob-d-txt").value = ""; $("cob-d-txt").required = !!c.req;
    $("cob-d-lret").hidden = $("cob-d-atal").hidden = !!c.semData; $("cob-d-ret").required = !c.semData; $("cob-d-ret").value = addUteis(1);
    $("cob-d-ok").textContent = c.ok;
    $("cob-ov").hidden = false; (a === "nova" && !x.quem ? $("cob-d-quem") : $("cob-d-txt")).focus();
  }
  const fechar = () => { $("cob-ov").hidden = true; acao = null; };
  $("cob-d-canc").addEventListener("click", fechar);
  $("cob-ov").addEventListener("click", (e) => { if (e.target === $("cob-ov")) fechar(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && acao) fechar(); });
  $("cob-dlg").addEventListener("submit", async (e) => {
    e.preventDefault(); if (!acao) return;
    const { a, x } = acao, agora = new Date().toISOString(), txt = $("cob-d-txt").value.trim(), r = $("cob-d-ret").value;
    if (a === "nova") {
      const quem = $("cob-d-quem").value.trim(); if (!quem) { $("cob-d-quem").focus(); return; }
      const canal = $("cob-d-canal").value;
      const n = { quem, tipo: $("cob-d-tipo").value, canal, pedido: x.pedido, nf: x.nf, assunto: txt, retorno: r, status: "aberta", hist: [{ em: agora, tipo: "criada", txt: "Cobrado por " + canal, retorno: r }] };
      fechar(); if (await gravar(n, true)) toast(`📌 Registrado em Minhas cobranças. Volta em ${br(r)}.`);
      return;
    }
    const y = JSON.parse(JSON.stringify(x)); y.hist = y.hist || [];
    if (a === "fin") { y.status = "finalizada"; y.finalizado_em = agora; y.resolucao = txt; y.hist.push({ em: agora, tipo: "final", txt }); }
    else {
      if (a === "reabrir") { y.status = "aberta"; y.finalizado_em = null; y.resolucao = null; }
      y.retorno = r;
      y.hist.push({ em: agora, tipo: { cob: "cobranca", resp: "resposta", adiar: "adiado", reabrir: "reaberta" }[a], txt: txt || { cob: "Cobrei novamente", adiar: "", reabrir: "" }[a] || "", retorno: r });
    }
    fechar();
    if (await gravar(y, false)) toast(a === "fin" ? "✓ Finalizada." : `Salvo. Volta em ${br(r)}.`);
  });

  $("cob-listas").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-a]"); if (!b) return;
    const x = itens.find((z) => String(z.id) === b.closest(".cob-it").dataset.id); if (x) abrir(b.dataset.a, x);
  });
  $("cob-cards").addEventListener("click", (e) => { const b = e.target.closest("button[data-cob]"); if (!b) return; card = card === b.dataset.cob ? "" : b.dataset.cob; desenhar(); });
  $("cob-busca").addEventListener("input", desenhar);
  $("cob-fquem").addEventListener("change", desenhar);
  $("cob-copiar").addEventListener("click", async () => {
    const l = itens.filter((x) => ["atr", "hoje"].includes(grupo(x))).sort((a, b) => a.retorno.localeCompare(b.retorno));
    const t = l.length ? `Cobranças do dia ${br(hoje())}\n` + l.map((x) => `- ${x.quem}${x.pedido ? " | pedido " + x.pedido : ""}${x.nf ? " | NF " + x.nf : ""} | ${x.assunto}${grupo(x) === "atr" ? ` (atrasada desde ${br(x.retorno)})` : ""}`).join("\n") : "Nada para cobrar hoje.";
    try { await navigator.clipboard.writeText(t); toast("Lista copiada."); } catch (_) { toast("Não consegui copiar neste navegador.", true); }
  });

  // abre a aba: relê (pode ter registrado em outro computador ou no celular)
  new MutationObserver(() => { if (!$("pagina-cobrancas").hidden && liberado) carregar(); }).observe($("pagina-cobrancas"), { attributes: true, attributeFilter: ["hidden"] });
  // virada do dia com o painel aberto: o que era "hoje" passa a atrasado
  let dia = hoje(); setInterval(() => { if (hoje() !== dia) { dia = hoje(); desenhar(); } }, 60000);
  // relê a cada 10 min para o contador do menu ficar certo
  setInterval(() => { if (liberado) carregar(); }, 600000);

  // ---------- botão 📌 Acompanhar no detalhe do pedido ----------
  const modalCorpo = $("modal-corpo"), modalTit = $("modal-titulo");
  if (modalCorpo && modalTit) new MutationObserver(() => {
    if (!liberado || $("cob-acomp")) return;
    const m = /^Pedido (.+)$/.exec(modalTit.textContent || ""); if (!m) return;
    const ped = m[1].trim(), B = window.__basePainel ? window.__basePainel(false) : [], p = (B || []).find((z) => z.pedido === ped) || {};
    const btn = document.createElement("button"); btn.type = "button"; btn.id = "cob-acomp"; btn.className = "btn amarelo mini"; btn.textContent = "📌 Acompanhar";
    btn.title = "Registrar em Minhas cobranças (só você vê)";
    const abertas = itens.filter((x) => x.status !== "finalizada" && x.pedido === ped).length;
    if (abertas) btn.textContent += ` (${abertas} em aberto)`;
    btn.addEventListener("click", () => abrir("nova", { pedido: ped, nf: p.nf || "", quem: p.transportadora || "" }));
    const w = document.createElement("div"); w.className = "cob-acomp-w"; w.style.cssText = "display:flex;justify-content:flex-end;margin-bottom:8px"; w.appendChild(btn);
    modalCorpo.prepend(w);
  }).observe(modalCorpo, { childList: true });
})();
