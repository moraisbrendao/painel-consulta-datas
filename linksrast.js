// Links de rastreio (Brenda 04/12): um quadradinho por transportadora com link, domínio, CNPJ, login, senha e observação.
// Dados na tabela transp_acessos (parte 126), nunca no código. Todos leem (inclusive SAC); só a Logística edita/importa.
(function () {
  const $ = (id) => document.getElementById(id);
  if (!$("pagina-linksrast")) return;
  const sb = () => window.__sb;
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const toast = (m, erro) => { const t = $("toast"); if (!t) return; t.textContent = m; t.classList.toggle("erro", !!erro); t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 6000); };
  const sac = () => document.body.dataset.perfil === "sac";
  const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
  let dados = [], card = "entrega", carregado = false, vistos = new Set(), editando = null;
  // e-mails dos responsáveis (Brenda 18/12): tabela transp_contatos (parte 68), nunca no código. SAC não lê essa tabela.
  let contatos = [], editEmail = null;
  const PAL = /^(TRANSPORTES?|TRANSPORTADORA|LOGISTICA|LOGISTICAS|LTDA|CARGAS|EXPRESS|OPERACOES|E|DE|DO|DA|LOG|BRASIL)$/;
  const chaves = (n) => norm(n).replace(/[^A-Z0-9 ]/g, "").split(" ").filter((w) => w.length >= 2 && !PAL.test(w));
  function contatoDe(nome) {
    const n = norm(nome); let c = contatos.find((x) => norm(x.transportadora) === n); if (c) return c;
    const k = chaves(nome); if (!k.length) return null;
    if (/^(VM|TEMPO)$/.test(k[0])) return contatos.find((x) => /^(VM|TEMPO)$/.test(chaves(x.transportadora)[0] || "")) || null;   // VM = Tempo Justo
    return contatos.find((x) => (chaves(x.transportadora)[0] || "") === k[0]) || null;
  }
  const lista = (t) => String(t || "").split(/[;,\s]+/).map((e) => e.trim()).filter((e) => e.includes("@"));
  function blocoEmail(nome) {
    const c = contatoDe(nome), key = c ? c.transportadora : nome;
    if (editEmail === norm(nome)) return `<div class="lr-email lr-email-ed"><textarea rows="2" data-lr-em-txt placeholder="email1@...; email2@...">${esc(c ? lista(c.emails).join("; ") : "")}</textarea>
      <div><button class="btn amarelo mini" type="button" data-lr-em-ok="${esc(key)}">Salvar</button> <button class="btn contorno mini" type="button" data-lr-em-x>Cancelar</button></div></div>`;
    const L = c ? lista(c.emails) : [];
    if (!L.length) return sac() ? "" : `<button class="lr-email-add so-log" type="button" data-lr-em-ed="${esc(nome)}">✉ + e-mail do responsável</button>`;
    return `<div class="lr-email"><span class="lr-rot">✉ E-mails</span>${L.map((e) => `<a href="mailto:${esc(e)}">${esc(e)}</a>`).join("")}
      <span class="lr-acs"><button class="lr-ic" type="button" data-lr-em-cp="${esc(L.join("; "))}" title="Copiar e-mails">⧉</button>${sac() ? "" : `<button class="lr-ic so-log" type="button" data-lr-em-ed="${esc(nome)}" title="Editar e-mails">✎</button>`}</span></div>`;
  }

  const tipo = (a) => { const l = String(a.link || "").toLowerCase(), o = norm(a.obs);
    if (/tms\.ssw|DETALHADO/.test(l + o)) return ["SSW detalhado", "lr-t-tms"];
    if (/ssw\.inf\.br/.test(l)) return ["SSW", "lr-t-ssw"];
    if (/track3r/.test(l)) return ["Track3r", "lr-t-port"];
    return a.link ? ["Portal próprio", "lr-t-port"] : ["Instrução", "lr-t-inst"]; };
  const campo = (rot, v, id, segredo) => {
    if (!v) return "";
    const mostra = segredo && !vistos.has(id) ? "••••••" : esc(v);
    return `<div class="lr-campo"><span class="lr-rot">${rot}</span><span class="lr-val${segredo ? " lr-senha" : ""}" title="${segredo ? "" : esc(v)}">${mostra}</span><span class="lr-acs">` +
      (segredo ? `<button class="lr-ic" data-lr-ver="${id}" type="button" title="Mostrar/esconder">${vistos.has(id) ? "🙈" : "👁"}</button>` : "") +
      `<button class="lr-ic" data-lr-cp="${id}|${rot}" type="button" title="Copiar ${rot.toLowerCase()}">⧉</button></span></div>`;
  };
  function linhaAcesso(a) {
    const [t, c] = tipo(a);
    const link = a.link ? (/^https?:/i.test(a.link) ? a.link : "https://" + a.link) : "";
    const obs = a.obs && norm(a.obs) !== norm(t) ? a.obs : "";
    const corpo = campo("Domínio", a.dominio, a.id + ":dominio") + campo("CNPJ", a.cnpj, a.id + ":cnpj") + campo("Login", a.login, a.id + ":login") + campo("Senha", a.senha, a.id + ":senha", true);
    return `<div class="lr-acesso ${c}"><div class="lr-acesso-topo"><span class="lr-tag">${t}</span>` +
      (!sac() ? `<button class="lr-ic so-log" data-lr-ed="${a.id}" type="button" title="Editar">✎</button>` : "") +
      (link ? `<button class="lr-ic" data-lr-cp="${a.id}:link|Link" type="button" title="Copiar link">⧉</button><a class="lr-abrir" href="${esc(link)}" target="_blank" rel="noopener noreferrer" title="${esc(link)}">Abrir ↗</a>` : "") + `</div>` +
      (obs ? `<div class="lr-obs" title="${esc(obs)}">${esc(obs)}</div>` : "") + (corpo ? `<div class="lr-corpo">${corpo}</div>` : "") + `</div>`;
  }
  function form(a) {
    const v = (k) => esc(a[k] || "");
    return `<div class="lr-form" data-lr-form="${a.id || ""}">
      <label>Transportadora<input data-k="nome" value="${v("nome")}"></label>
      <label>Tipo<select data-k="aba"><option value="entrega"${a.aba !== "retirada" ? " selected" : ""}>Entregas</option><option value="retirada"${a.aba === "retirada" ? " selected" : ""}>Retirada no cliente</option></select></label>
      <label>Link<input data-k="link" value="${v("link")}"></label>
      <label>Domínio<input data-k="dominio" value="${v("dominio")}"></label>
      <label>CPF/CNPJ<input data-k="cnpj" value="${v("cnpj")}"></label>
      <label>Login<input data-k="login" value="${v("login")}" autocomplete="off"></label>
      <label>Senha<input data-k="senha" value="${v("senha")}" autocomplete="off"></label>
      <label class="lr-larga">Observação<textarea data-k="obs" rows="2">${v("obs")}</textarea></label>
      <div class="lr-larga lr-form-bot"><button class="btn amarelo mini" data-lr-salvar type="button">Salvar</button><button class="btn contorno mini" data-lr-cancelar type="button">Cancelar</button>${a.id ? `<button class="btn contorno mini lr-excluir" data-lr-excluir="${a.id}" type="button">Excluir</button>` : ""}</div></div>`;
  }

  function desenhar() {
    const q = norm($("lr-busca").value);
    const ok = (a) => !q || norm([a.nome, a.dominio, a.link, a.obs, a.cnpj].join(" ")).includes(q);
    const grupos = (aba) => { const m = new Map(); dados.filter((a) => (aba === "todos" || (a.aba || "entrega") === aba)).forEach((a) => { const k = norm(a.nome); if (!m.has(k)) m.set(k, []); m.get(k).push(a); }); return m; };
    const conta = (aba) => grupos(aba).size;
    $("lr-cards").innerHTML = [["entrega", "Entregas", "rastreio das entregas", "azul"], ["retirada", "Retirada no cliente", "coleta / devolução (NFD)", "roxo"], ["todos", "Todas", "todas as transportadoras", ""]]
      .map(([k, t, ex, cor]) => `<button class="kpi ${cor}${card === k ? " ativa" : ""}" data-lr-card="${k}" type="button"><span class="kpi-rot">${t}</span><b class="kpi-num">${conta(k)}</b><small>${ex}</small></button>`).join("");
    const G = [...grupos(card).entries()].map(([k, L]) => [k, L, L.some(ok) || norm(L[0].nome).includes(q)]).filter((x) => x[2]).sort((a, b) => a[0].localeCompare(b[0]));
    let h = "";
    if (editando && editando.id === "") h += `<div class="lr-linha"><div class="lr-nome">Novo acesso</div><div class="lr-acessos"><div class="lr-acesso lr-editando">${form(editando)}</div></div></div>`;
    h += G.map(([k, L]) => `<div class="lr-linha"><div class="lr-nome">${esc(L[0].nome)}${blocoEmail(L[0].nome)}<small>${L.length} acesso${L.length > 1 ? "s" : ""}${card === "todos" ? " · " + [...new Set(L.map((a) => (a.aba === "retirada" ? "retirada" : "entrega")))].join(" · ") : ""}</small></div><div class="lr-acessos">` +
      L.map((a) => (editando && String(editando.id) === String(a.id) ? `<div class="lr-acesso lr-editando">${form(editando)}</div>` : linhaAcesso(a))).join("") + `</div></div>`).join("");
    $("lr-grade").innerHTML = h || `<div class="cartao">${carregado ? (dados.length ? "Nada encontrado com essa busca." : "Nenhum acesso cadastrado ainda. Clique em 📥 Importar planilha.") : "Carregando…"}</div>`;
    $("lr-ssw").hidden = card === "retirada";
  }

  async function carregar() {
    if (!sb()) return;
    const { data, error } = await sb().from("transp_acessos").select("*").order("ordem").order("id");
    carregado = true;
    if (error) { dados = []; $("lr-info").textContent = /transp_acessos/.test(error.message || "") ? "Falta rodar a parte-126.sql no Supabase." : "Erro ao carregar: " + error.message; desenhar(); return; }
    dados = data || [];
    try { const r = await sb().from("transp_contatos").select("transportadora,emails"); contatos = r.error ? [] : r.data || []; } catch (_) { contatos = []; }
    const ult = dados.map((a) => a.atualizado_em).sort().pop();
    $("lr-info").textContent = `${dados.length} acessos · ${new Set(dados.map((a) => norm(a.nome))).size} transportadoras` + (ult ? ` · atualizado em ${new Date(ult).toLocaleString("pt-BR")}` : "");
    desenhar();
  }

  // planilha: abas ENTREGAS e RETIRADA NO CLIENTE; cabeçalho com NOME/DOMINIO/CPF-CNPJ/LOGIN/SENHA/LINK/OBSERVAÇÃO; para na 1ª linha sem nome
  function lerPlanilha(buf) {
    const wb = XLSX.read(buf, { type: "array" }), out = [];
    wb.SheetNames.forEach((nm) => {
      const ws = wb.Sheets[nm], M = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "" });
      const hi = M.findIndex((r) => r.some((c) => norm(c) === "NOME"));
      if (hi < 0) return;
      const H = M[hi].map(norm), col = (re) => H.findIndex((c) => re.test(c));
      const C = { nome: col(/^NOME$/), dominio: col(/^DOMINIO/), cnpj: col(/CNPJ|CPF/), login: col(/^LOGIN|USUARIO/), senha: col(/^SENHA/), link: col(/^LINK/), obs: col(/^OBS/) };
      const aba = /RETIRADA/.test(norm(nm)) ? "retirada" : "entrega";
      for (let r = hi + 1; r < M.length; r++) {
        const nome = String(M[r][C.nome] || "").trim(); if (!nome) break;
        const o = { aba, nome };
        for (const k of ["dominio", "cnpj", "login", "senha", "link", "obs"]) o[k] = C[k] >= 0 ? String(M[r][C[k]] || "").trim() : "";
        if (C.link >= 0) { const cel = ws[XLSX.utils.encode_cell({ r, c: C.link })]; if (cel && cel.l && cel.l.Target) o.link = cel.l.Target; }
        out.push(o);
      }
    });
    return out;
  }

  document.addEventListener("click", async (e) => {
    const m = e.target.closest("[data-lr-em-ed],[data-lr-em-x],[data-lr-em-ok],[data-lr-em-cp]");
    if (m && $("pagina-linksrast").contains(m)) {
      if (m.dataset.lrEmCp) { try { await navigator.clipboard.writeText(m.dataset.lrEmCp); toast("E-mails copiados."); } catch (_) { toast("Não consegui copiar.", true); } return; }
      if (m.dataset.lrEmEd) { editEmail = norm(m.dataset.lrEmEd); desenhar(); return; }
      if (m.hasAttribute("data-lr-em-x")) { editEmail = null; desenhar(); return; }
      if (m.dataset.lrEmOk) { const v = lista(m.closest(".lr-email").querySelector("[data-lr-em-txt]").value).join("; ");
        const { error } = await sb().from("transp_contatos").upsert({ transportadora: m.dataset.lrEmOk, emails: v, atualizado_em: new Date().toISOString() }, { onConflict: "transportadora" });
        if (error) return toast(error.message, true); editEmail = null; toast("E-mails salvos."); carregar(); return; }
    }
    const t = e.target.closest("[data-lr-card],[data-lr-ver],[data-lr-cp],[data-lr-ed],[data-lr-salvar],[data-lr-cancelar],[data-lr-excluir]");
    if (!t || !$("pagina-linksrast").contains(t)) return;
    if (t.dataset.lrCard) { card = t.dataset.lrCard; desenhar(); return; }
    if (t.dataset.lrVer) { const k = t.dataset.lrVer; vistos.has(k) ? vistos.delete(k) : vistos.add(k); desenhar(); return; }
    if (t.dataset.lrCp) { const [id, rot] = t.dataset.lrCp.split("|"), [n, k] = id.split(":"), a = dados.find((x) => String(x.id) === n);
      try { await navigator.clipboard.writeText(a[k] || ""); toast(`${rot} copiado.`); } catch (_) { toast("Não consegui copiar.", true); } return; }
    if (t.dataset.lrEd) { editando = { ...dados.find((x) => String(x.id) === t.dataset.lrEd) }; desenhar(); return; }
    if (t.hasAttribute("data-lr-cancelar")) { editando = null; desenhar(); return; }
    if (t.hasAttribute("data-lr-salvar")) { const f = t.closest("[data-lr-form]"), p = { id: f.dataset.lrForm };
      f.querySelectorAll("[data-k]").forEach((i) => (p[i.dataset.k] = i.value));
      const { error } = await sb().rpc("salvar_transp_acesso", { p }); if (error) return toast(error.message, true);
      editando = null; toast("Salvo."); carregar(); return; }
    if (t.dataset.lrExcluir) { if (!confirm("Excluir este acesso?")) return;
      const { error } = await sb().rpc("excluir_transp_acesso", { p_id: Number(t.dataset.lrExcluir) }); if (error) return toast(error.message, true);
      editando = null; toast("Excluído."); carregar(); }
  });
  $("lr-novo").addEventListener("click", () => { editando = { id: "", aba: card === "retirada" ? "retirada" : "entrega" }; desenhar(); });
  $("lr-busca").addEventListener("input", desenhar);
  $("lr-arquivo").addEventListener("change", async (e) => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    let L; try { L = lerPlanilha(await f.arrayBuffer()); } catch (err) { return toast("Não consegui ler a planilha: " + err.message, true); }
    if (!L.length) return toast("Não achei a coluna NOME na planilha.", true);
    if (!confirm(`Substituir todos os acessos por ${L.length} linhas da planilha (${L.filter((x) => x.aba === "entrega").length} entregas, ${L.filter((x) => x.aba === "retirada").length} retirada)?`)) return;
    const { data, error } = await sb().rpc("importar_transp_acessos", { p_linhas: L });
    if (error) return toast(error.message, true);
    toast(`${data} acessos importados.`); carregar();
  });

  // planilha de e-mails: colunas Transportadora e E-mails (separados por ;) → transp_contatos
  $("lr-emails-arq").addEventListener("change", async (e) => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array" }), M = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: "" });
      const hi = M.findIndex((r) => r.some((c) => /^TRANSPORTADORA/.test(norm(c)))); if (hi < 0) return toast('Não achei a coluna "Transportadora".', true);
      const H = M[hi].map(norm), ct = H.findIndex((c) => /^TRANSPORTADORA/.test(c)), ce = H.findIndex((c) => /E.?MAIL/.test(c)); if (ce < 0) return toast('Não achei a coluna "E-mails".', true);
      const agora = new Date().toISOString(), L = M.slice(hi + 1).map((r) => ({ transportadora: String(r[ct] || "").trim(), emails: lista(r[ce]).join("; "), atualizado_em: agora })).filter((x) => x.transportadora && x.emails);
      const { error } = await sb().from("transp_contatos").upsert(L, { onConflict: "transportadora" }); if (error) return toast(error.message, true);
      await carregar();
      const nomes = [...new Set(dados.map((a) => a.nome))], sem = L.filter((x) => !nomes.some((n) => contatoDe(n) && contatoDe(n).transportadora === x.transportadora)).map((x) => x.transportadora);
      toast(`${L.length} transportadoras com e-mail salvas.` + (sem.length ? ` Sem quadro aqui: ${sem.join(", ")}.` : ""));
    } catch (err) { toast("Não consegui ler a planilha: " + (err.message || err), true); }
  });

  // CNPJ padrão por série (da planilha da Brenda) + passo a passo do SSW detalhado
  const SERIES = [["21", "Filial SP TJ", "00.349.443/0014-07"], ["9, 22, 34", "Filial SP", "00.349.443/0004-35"], ["10", "Filial RJ", "00.349.443/0005-16"], ["11, 24, 25 e 27", "Filial MG e processo MG", "00.349.443/0007-88"],
    ["14", "Filial PE", "00.349.443/0010-83"], ["17", "Filial PR", "00.349.443/0012-45"], ["4, 6, 7, 31", "Matriz", "00.349.443/0001-92"], ["23", "Filial PA", "00.349.443/0017-50"]];
  $("lr-ssw").innerHTML = `<div class="cartao-topo"><h2>CNPJ padrão para consulta de rastreio no SSW</h2></div>
    <p class="sub"><b>Rastreio detalhado (tms.ssw.inf.br):</b> ao entrar, clique na opção e digite <b>101</b>. Na segunda tela, informe a <b>série</b> e o <b>número da nota fiscal</b>.</p>
    <div class="tabela-wrap"><table class="tabela-pedidos"><thead><tr><th>Série de saída</th><th>Filial</th><th>CNPJ</th><th></th></tr></thead><tbody>` +
    SERIES.map(([s, f, c]) => `<tr><td>${s}</td><td>${f}</td><td>${c}</td><td><button class="lr-ic" data-lr-cnpj="${c}" type="button" title="Copiar">⧉</button></td></tr>`).join("") + `</tbody></table></div>`;
  $("lr-ssw").addEventListener("click", async (e) => { const b = e.target.closest("[data-lr-cnpj]"); if (!b) return; try { await navigator.clipboard.writeText(b.dataset.lrCnpj); toast("CNPJ copiado."); } catch (_) {} });

  new MutationObserver(() => { if (!$("pagina-linksrast").hidden) { if (!carregado) desenhar(); carregar(); } }).observe($("pagina-linksrast"), { attributes: true, attributeFilter: ["hidden"] });
})();
