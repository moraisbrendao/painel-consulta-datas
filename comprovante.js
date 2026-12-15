// Severino › Comprovante de entrega (Brenda 15/12): planilha de tickets "Solicitação de comprovante de entrega" → robô olha o rastreio;
// com comprovante: a imagem aparece aqui (clique copia, ⬇ baixa) para anexar no ticket; sem comprovante: quadrinho por transportadora
// com a mensagem de cobrança pronta para o WhatsApp (igual ao Barrar entrega). Tabela comprovante_entrega (parte 129).
(function () {
  const $ = (id) => document.getElementById(id);
  const box = $("ap-sec-comp"); if (!box) return;
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (t) => String(t ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
  const sem0 = (t) => String(t ?? "").trim().replace(/\.0+$/, "").replace(/^0+(?=\d)/, "");
  const br = (d) => { if (!d) return ""; const s = String(d); if (/^\d{2}\/\d{2}\/\d{4}/.test(s)) return s.slice(0, 10); const t = new Date(s.length <= 10 ? s + "T12:00:00" : s.replace(" ", "T")); return isNaN(t) ? s : t.toLocaleDateString("pt-BR"); };
  const hora = (d) => (d ? new Date(d).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "");
  const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;
  const diasDesde = (d) => (d ? Math.max(0, Math.floor((Date.now() - Date.parse(String(d).replace(" ", "T"))) / 864e5)) : null);
  const toast = (msg, erro) => { const t = $("toast"); if (!t) return alert(msg); t.textContent = msg; t.classList.toggle("erro", !!erro); t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 5000); };
  const sb = () => { const c = window.__sb; if (!c) throw new Error("Entre no painel de novo (sessão expirada)."); return c; };
  const email = async () => (((await sb().auth.getSession()).data.session || {}).user || {}).email || "Logística";
  const SEM_NOME = /^\s*(n[aã]o\s+informad|-+\s*$|sem\b|n\/?a\s*$)/i;
  const nomeT = (x) => { const t = SEM_NOME.test(String(x.transp_pedido || "")) ? "" : x.transp_pedido; return (window.__nomeTranspBase ? window.__nomeTranspBase(t) : t) || "(sem transportadora na planilha)"; };

  let L = [], info = null, card = "sem", busca = "", carregado = false, falhou = "";
  const urls = new Map(), msgs = new Map();
  const sit = (x) => (x.status === "feito" ? "feito" : x.tem_comprovante === true ? "com" : x.tem_comprovante === false ? "sem" : "robo");
  const ultStatus = (x) => { const r = x.rastreio || {}; return r.evento ? `${r.evento}${r.data_evento ? " em " + br(r.data_evento) : ""}` : r.situacao && !/^erro/i.test(r.situacao) ? r.situacao : "sem informação no rastreio"; };

  box.innerHTML = `<section class="cartao">
      <div class="cartao-topo"><div><h2>📄 Comprovante de entrega</h2>
        <p class="sub">Suba a planilha de tickets da fila "Solicitação de comprovante de entrega". O robô olha o rastreio de cada nota: se tiver comprovante, a imagem aparece aqui (clique copia, para colar no 360); se não tiver, a nota vai para o quadrinho da transportadora com a mensagem de cobrança pronta para o WhatsApp.</p></div>
        <div class="acoes-robo"><label class="btn amarelo" id="cp-subir">⬆ Subir planilha<input type="file" id="cp-arq" accept=".xlsx,.xls,.csv" hidden></label><button type="button" class="btn contorno" id="cp-conferir">↻ Conferir agora</button></div></div>
      <p class="s" id="cp-info"></p>
    </section>
    <div class="kpis" id="cp-cards"></div>
    <section class="cartao" id="cp-cobrar"></section>
    <section class="cartao"><div class="cartao-topo"><h2 id="cp-tit"></h2><input type="search" id="cp-busca" placeholder="🔎 NF, ticket ou transportadora" style="max-width:280px"></div><div class="tabela-wrap"><table class="tabela-pedidos"><thead><tr><th>Nota / ticket</th><th>Transportadora</th><th>Entrega</th><th>Rastreio</th><th>Comprovante</th><th>Feito?</th></tr></thead><tbody id="cp-linhas"></tbody></table></div></section>`;

  async function carregar(auto) {
    try {
      const out = []; for (let de = 0; ; de += 1000) { const { data, error } = await sb().from("comprovante_entrega").select("*").eq("na_planilha", true).order("ticket_criado", { ascending: true }).range(de, de + 999); if (error) throw error; out.push(...data); if (data.length < 1000) break; }
      const inf = await sb().from("comprovante_info").select("*").limit(1);
      const sig = JSON.stringify([out, inf.data]); if (auto && sig === carregar._sig) return; carregar._sig = sig;
      L = out; info = (inf.data || [])[0] || null; falhou = ""; carregado = true;
    } catch (e) { falhou = /comprovante_entrega|relation|does not exist|schema cache/i.test(e.message || "") ? "Falta rodar a parte 129 no Supabase." : "Não consegui ler: " + (e.message || e); }
    desenhar();
  }
  function desenhar() {
    $("cp-info").innerHTML = falhou ? `<b class="txt-vermelho">${esc(falhou)}</b>` : info ? `Planilha <b>${esc(info.arquivo || "")}</b> · ${plural(info.linhas || 0, "nota", "notas")} · subida por ${esc(String(info.enviado_por || "").split("@")[0])} em ${hora(info.enviado_em)}` + (L.some((x) => x.conferido_em) ? ` · robô olhou por último em ${hora(L.map((x) => x.conferido_em).filter(Boolean).sort().pop())}` : "") : "Nenhuma planilha ainda.";
    const n = (k) => (k === "todos" ? L.length : L.filter((x) => sit(x) === k).length);
    const C = [["com", "Com comprovante", "imagem pronta para anexar", "verde"], ["sem", "Sem comprovante", "cobrar a transportadora", "laranja"], ["robo", "Aguardando o robô", "ainda não olhadas", ""], ["feito", "Feitas", "marcadas como feitas", "azul"], ["todos", "Todas", "da última planilha", ""]];
    $("cp-cards").innerHTML = C.map(([k, r, s, cor]) => `<button type="button" class="kpi ${cor}${card === k ? " ativa" : ""}" data-cp="${k}"><span class="kpi-rot">${r}</span><b class="kpi-num">${n(k)}</b><small>${s}</small></button>`).join("");
    // quadrinhos de cobrança (WhatsApp) por transportadora: notas sem comprovante
    const m = new Map(); L.filter((x) => sit(x) === "sem").forEach((x) => { const t = nomeT(x); m.set(t, (m.get(t) || []).concat(x)); });
    const G = [...m.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "pt-BR"));
    const hoje = new Date().toDateString(), env = (xs) => xs.every((x) => x.cobrado_em && new Date(x.cobrado_em).toDateString() === hoje);
    $("cp-cobrar").hidden = !(card === "sem" || card === "todos");
    $("cp-cobrar").innerHTML = `<div class="cartao-topo"><div><h2>Cobrar comprovante por transportadora</h2><p class="sub">Cada quadrinho tem a mensagem pronta para o WhatsApp (dá para editar antes de copiar). Depois de mandar, clique em ✓ OK, enviei.</p></div>${G.length ? `<button type="button" class="btn contorno" id="cp-xls-todas">↓ Excel de todas</button>` : ""}</div>
      <div class="br-et-grade">${G.map(([t, xs], i) => { const e = env(xs), mx = Math.max(...xs.map((x) => diasDesde(x.ticket_criado) ?? 0));
        return `<div class="br-et-q${e ? " br-et-enviado" : ""}" data-t="${esc(t)}"><div class="br-et-cab"><b>${esc(t)}</b><span class="chip ${mx >= 5 ? "vermelho" : mx >= 2 ? "ambar" : ""}">${plural(xs.length, "nota", "notas")} · mais antiga há ${plural(mx, "dia", "dias")}</span></div>
          <div class="br-et-lista"><table><thead><tr><th>Nota</th><th class="num">Dias</th><th>Rastreio</th></tr></thead><tbody>${xs.map((x) => `<tr><td>${esc(x.nf)}${x.ticket ? ` <a href="https://appv2.360multi.com/tickets/${encodeURIComponent(x.ticket)}" target="_blank" rel="noopener noreferrer">#${esc(x.ticket)}</a>` : ""}<div><button type="button" class="btn mini amarelo cp-fiz" data-nf="${esc(x.nf)}" title="A transportadora mandou o comprovante e você anexou: a nota sai daqui">✓ Já recebi / anexei</button></div></td><td class="num">${diasDesde(x.ticket_criado) ?? "—"}</td><td class="s">${esc(ultStatus(x))}</td></tr>`).join("")}</tbody></table></div>
          <textarea class="br-et-msg cp-msg" rows="6" data-t="${esc(t)}">${esc(msgs.get(t) || msgTransp(t, xs))}</textarea>
          <div class="br-et-bts"><button type="button" class="btn amarelo mini cp-copiar" data-i="${i}">Copiar mensagem</button><button type="button" class="btn contorno mini cp-xls" data-i="${i}">↓ Excel</button><button type="button" class="btn mini cp-ok ${e ? "verde" : "contorno"}" data-i="${i}">${e ? `✓ Enviado ${new Date(xs.map((x) => x.cobrado_em).sort().pop()).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : "✓ OK, enviei"}</button></div></div>`; }).join("") || `<p class="vazio">Nenhuma nota sem comprovante.</p>`}</div>`;
    $("cp-cobrar")._G = G;
    // lista
    const tit = { com: "Com comprovante", sem: "Sem comprovante", robo: "Aguardando o robô", feito: "Feitas", todos: "Todas" }[card];
    const q = norm(busca).split(/[\s,;]+/).filter(Boolean);
    const V = L.filter((x) => (card === "todos" || sit(x) === card) && (!q.length || q.some((w) => norm(`${x.nf} ${x.ticket || ""} ${nomeT(x)}`).includes(w))));
    $("cp-tit").textContent = `${tit} (${V.length})`;
    $("cp-linhas").innerHTML = V.map(linha).join("") || `<tr><td colspan="6" class="vazio">${carregado ? "Nenhuma nota aqui." : "Carregando…"}</td></tr>`;
    encherImgs();
  }
  function msgTransp(t, xs) {
    return `Olá, ${t}! Estamos com ${plural(xs.length, "nota entregue", "notas entregues")} sem o comprovante de entrega. Podem nos enviar o comprovante (canhoto assinado) ${xs.length === 1 ? "dela" : "delas"}?\n\n`
      + xs.map((x) => { const d = diasDesde(x.ticket_criado); const ent = x.data_entrega ? ` · entregue em ${br(x.data_entrega)}` : ""; return `• NF ${x.nf}${ent}${d !== null ? ` · pedido há ${plural(d, "dia", "dias")}` : ""}`; }).join("\n\n")
      + `\n\nObrigado!`;
  }
  function linha(x) {
    const s = sit(x), r = x.rastreio || {};
    const comp = x.comprovante_path ? `<figure class="br-img-f"><img class="br-img cp-img" data-p="${esc(x.comprovante_path)}" alt="Comprovante" title="Clique para copiar a imagem"><figcaption>clique para copiar · <a href="#" class="cp-baixar" data-p="${esc(x.comprovante_path)}" data-n="comprovante-${esc(x.nf)}">⬇ baixar</a></figcaption></figure>`
      : s === "robo" ? `<span class="s">o robô ainda não olhou</span>` : `<span class="chip laranja">sem comprovante</span><div class="s">${esc(x.comprovante_msg || "")}</div>`;
    const feito = s === "feito" ? `<span class="chip verde">✓ Feito</span><div class="s">${esc(String(x.status_msg || "").replace(/@.*/, ""))} ${hora(x.status_em)}</div><button type="button" class="btn mini contorno cp-desfazer" data-nf="${esc(x.nf)}">↩ Voltar</button>`
      : `<button type="button" class="btn mini amarelo cp-fiz" data-nf="${esc(x.nf)}">${x.comprovante_path ? "✓ Anexei no 360" : "✓ Já recebi / anexei"}</button>`;
    return `<tr><td><b>${esc(x.nf)}</b>${x.ticket ? `<div><a href="https://appv2.360multi.com/tickets/${encodeURIComponent(x.ticket)}" target="_blank" rel="noopener noreferrer">#${esc(x.ticket)}</a></div>` : ""}</td>
      <td>${esc(nomeT(x))}${x.transp_pedido && nomeT(x) !== x.transp_pedido ? `<div class="s">${esc(x.transp_pedido)}</div>` : ""}</td>
      <td>${x.data_entrega ? br(x.data_entrega) : "—"}${x.status_intelipost ? `<div class="s">${esc(x.status_intelipost)}</div>` : ""}</td>
      <td>${x.conferido_em ? `<b>${esc(r.situacao || "—")}</b>${r.fonte ? ` <span class="s">(${esc(r.fonte)})</span>` : ""}<div class="s">${esc(ultStatus(x))}</div>` : `<span class="s">—</span>`}</td>
      <td>${comp}</td><td>${feito}</td></tr>`;
  }
  async function urlImg(p, novo) { const c = urls.get(p); if (c && !novo && Date.now() - c.em < 50 * 60e3) return c.u;
    const { data, error } = await sb().storage.from("barrar").createSignedUrl(p, 3600); if (error) throw error; urls.set(p, { u: data.signedUrl, em: Date.now() }); return data.signedUrl; }
  function encherImgs() { box.querySelectorAll("img.cp-img:not([src])").forEach(async (im) => { try { im.onerror = async () => { if (im.dataset.tent) { im.alt = "imagem não abriu"; return; } im.dataset.tent = "1"; try { im.src = await urlImg(im.dataset.p, true); } catch (_) {} }; im.src = await urlImg(im.dataset.p); } catch (err) { im.alt = "imagem não abriu"; } }); }
  async function pngDe(blob) { if (blob.type === "image/png") return blob; const bm = await createImageBitmap(blob), c = document.createElement("canvas"); c.width = bm.width; c.height = bm.height; c.getContext("2d").drawImage(bm, 0, 0); return await new Promise((ok) => c.toBlob(ok, "image/png")); }
  const linhasXls = (xs) => xs.map((x) => [nomeT(x), x.nf, x.ticket || "", x.ticket_criado ? br(x.ticket_criado) : "", x.data_entrega ? br(x.data_entrega) : "", ultStatus(x), (x.rastreio || {}).fonte || "", x.comprovante_msg || ""]);
  const CAB = ["Transportadora", "Nota", "Ticket", "Ticket aberto em", "Data de entrega", "Último status no rastreio", "Fonte do rastreio", "Observação do robô"];
  async function marcar(nf, campos, ok) { const { error } = await sb().from("comprovante_entrega").update(campos).eq("nf", nf); if (error) return toast("Não consegui salvar: " + error.message, true); const x = L.find((y) => y.nf === nf); if (x) Object.assign(x, campos); desenhar(); toast(ok); }

  box.addEventListener("click", async (e) => {
    const k = e.target.closest("[data-cp]"); if (k) { card = k.dataset.cp; return desenhar(); }
    if (e.target.closest("#cp-conferir")) { const { error } = await sb().rpc("rodar_robo_comprovante"); return error ? toast(/rodar_robo_comprovante|function/i.test(error.message) ? "Rode a parte 129 no Supabase." : "Não consegui chamar o robô: " + error.message, true) : toast("Robô chamado: em 1 ou 2 minutos ele começa a olhar o rastreio. A tela atualiza sozinha."); }
    const im = e.target.closest("img.cp-img"); if (im) { e.preventDefault();
      try { let r = await fetch(await urlImg(im.dataset.p)); if (!r.ok) r = await fetch(await urlImg(im.dataset.p, true)); if (!r.ok) throw new Error("a imagem não abriu (" + r.status + ")");
        await navigator.clipboard.write([new ClipboardItem({ "image/png": await pngDe(await r.blob()) })]); im.classList.add("br-copiada"); setTimeout(() => im.classList.remove("br-copiada"), 1500); toast("Comprovante copiado: é só colar (Ctrl+V) no 360."); }
      catch (err) { toast("Não consegui copiar: " + (err.message || err) + ". Clique com o botão direito › Copiar imagem.", true); } return; }
    const bx = e.target.closest(".cp-baixar"); if (bx) { e.preventDefault(); try { const { data, error } = await sb().storage.from("barrar").download(bx.dataset.p); if (error) throw error; const ext = (bx.dataset.p.split(".").pop() || "jpg"); const u = URL.createObjectURL(data), a = document.createElement("a"); a.href = u; a.download = `${bx.dataset.n}.${ext}`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000); } catch (err) { toast("Não consegui baixar: " + (err.message || err), true); } return; }
    const fz = e.target.closest(".cp-fiz"); if (fz) { const em = await email(); return marcar(fz.dataset.nf, { status: "feito", status_msg: `feito por ${em}`, status_em: new Date().toISOString() }, "Marcada como feita."); }
    const df = e.target.closest(".cp-desfazer"); if (df) { const em = await email(); return marcar(df.dataset.nf, { status: null, status_msg: `voltou por ${em}`, status_em: new Date().toISOString() }, "Voltou para pendente."); }
    const G = $("cp-cobrar")._G || [];
    const cp = e.target.closest(".cp-copiar"); if (cp) { const t = cp.closest(".br-et-q").querySelector(".cp-msg").value; try { await navigator.clipboard.writeText(t); toast("Mensagem copiada: cole no WhatsApp da transportadora."); } catch (_) { toast("Não consegui copiar.", true); } return; }
    const xl = e.target.closest(".cp-xls"); if (xl) { const [t, xs] = G[+xl.dataset.i]; const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([CAB].concat(linhasXls(xs))), "Sem comprovante"); return XLSX.writeFile(wb, `comprovante_${t.replace(/[^\w]+/g, "_")}_${new Date().toISOString().slice(0, 10)}.xlsx`); }
    if (e.target.closest("#cp-xls-todas")) { const wb = XLSX.utils.book_new(), us = new Set(); G.forEach(([t, xs]) => { let n = t.replace(/[\\/?*[\]:]/g, " ").slice(0, 28) || "Sem nome"; while (us.has(n)) n += "_"; us.add(n); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([CAB].concat(linhasXls(xs))), n); }); return XLSX.writeFile(wb, `comprovante_sem_${new Date().toISOString().slice(0, 10)}.xlsx`); }
    const okb = e.target.closest(".cp-ok"); if (okb) { const [, xs] = G[+okb.dataset.i]; const desf = okb.classList.contains("verde"); const v = desf ? null : new Date().toISOString();
      const { error } = await sb().from("comprovante_entrega").update({ cobrado_em: v }).in("nf", xs.map((x) => x.nf)); if (error) return toast("Não consegui salvar: " + error.message, true); xs.forEach((x) => (x.cobrado_em = v)); desenhar(); return toast(desf ? "Desfeito." : "Marcado como enviado."); }
  });
  box.addEventListener("input", (e) => { if (e.target.id === "cp-busca") { busca = e.target.value; desenhar(); } if (e.target.classList.contains("cp-msg")) msgs.set(e.target.dataset.t, e.target.value); });

  $("cp-arq").addEventListener("change", async (e) => {
    const arq = e.target.files[0]; e.target.value = ""; if (!arq) return;
    try {
      const wb = XLSX.read(await arq.arrayBuffer(), { cellDates: true }); const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "", raw: false, dateNF: "yyyy-mm-dd hh:mm:ss" });
      const cab = (rows[0] || []).map(norm), c = (re) => cab.findIndex((h) => re.test(h));
      const iNf = c(/^NOTA FISCAL$/), iNum = c(/^NUMERO DA NOTA$/), iSer = c(/^SERIE DA NOTA$/), iTk = c(/^ID DO TICKET$/), iTp = c(/^TRANSPORTADOR PROMOB$/), iRd = c(/^TRANSPORTADOR REDESPACHO PROMOB$/), iSt = c(/^STATUS INTELIPOST$/), iCr = c(/^CRIACAO DO TICKET$/), iEn = c(/^DATA DE ENTREGA$/);
      if (iNf < 0 && iNum < 0) throw new Error('A planilha precisa da coluna "Nota fiscal" (ou "Número da nota" e "Série da Nota").');
      const mp = new Map();
      rows.slice(1).forEach((l) => {
        const nf = iNum >= 0 && l[iNum] !== "" ? `${sem0(l[iNum])}-${sem0(l[iSer])}` : String(l[iNf] || "").trim().split("-").map(sem0).join("-");
        if (!/^\d+-\d+$/.test(nf)) return;
        const rd = iRd >= 0 ? String(l[iRd] || "").trim() : "", tp = iTp >= 0 ? String(l[iTp] || "").trim() : "";
        // redespacho, se tiver; senão o Transportador Promob (Brenda 14/12: "Não informado" no redespacho não vale)
        mp.set(nf, { nf, ticket: iTk >= 0 ? String(l[iTk] || "").trim() : "", transp_pedido: rd && !/^SEM\b|^-+$|^N[AÃ]O\s+INFORMAD/i.test(rd) ? rd : tp, status_intelipost: iSt >= 0 ? String(l[iSt] || "").trim() : "",
          data_entrega: iEn >= 0 ? String(l[iEn] || "").slice(0, 19) : "", ticket_criado: iCr >= 0 ? String(l[iCr] || "").slice(0, 19) : "" });
      });
      if (!mp.size) throw new Error("Não achei nenhuma nota na planilha.");
      const { data, error } = await sb().rpc("importar_comprovantes", { linhas: [...mp.values()], arquivo: arq.name });
      if (error) throw new Error(/importar_comprovantes|function/i.test(error.message) ? "Rode a parte 129 no Supabase." : error.message);
      toast(`${data} nota(s) carregadas. O robô já foi chamado para olhar o rastreio.`);
      await sb().rpc("rodar_robo_comprovante").then(() => {}, () => {});
      card = "todos"; await carregar();
    } catch (err) { toast("Não consegui ler a planilha: " + (err.message || err), true); }
  });

  let timer = null;
  window.__comp = () => { carregar(); if (!timer) timer = setInterval(() => { if (!box.hidden && !document.hidden) carregar(true); }, 30000); };
})();
