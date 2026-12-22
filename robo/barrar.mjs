// Barrar entrega (portal ccp.360multi.com › Barrar Entregas): o painel recebe a planilha de tickets "Barrar entrega",
// o robô confere cada nota nos rastreios e, só nos casos que a Logística aprovar, marca no portal ✓ (barrado) ou ✗ (não barrado).
// Registro público (Actions): só contagens e estrutura mascarada — nunca número de nota, nome ou texto de anotação.
const PORTAL = "https://ccp.360multi.com";
const mascara = (t) => String(t ?? "").replace(/\d/g, "#").replace(/\s+/g, " ").trim();

// Brenda 28/11: o Barrar passa a usar o usuário do Eduardo (MULTI360_EMAIL_EDUARDO/SENHA) no portal e no 360
export const CRED_EDU = () => (process.env.MULTI360_EMAIL_EDUARDO && process.env.MULTI360_SENHA_EDUARDO ? { email: process.env.MULTI360_EMAIL_EDUARDO, senha: process.env.MULTI360_SENHA_EDUARDO, nome: "Eduardo" } : undefined);
export async function entrarPortal(ctx, log, cred, leitura = false) {
  // Brenda 08/12: com o 360 pausado o Barrar só LÊ o portal (anotações + print); quem marca ✓/✗ é a Logística
  if (!leitura && (await import("./multi360.mjs")).PAUSA_360) { if (log) log("Portal do 360 PAUSADO (Brenda 07/12)."); throw new Error("Portal do 360 pausado até nova ordem (Brenda 07/12)."); }
  if (cred && cred.email && cred.senha) {
    try { return await entrarPortalCom(ctx, log, cred.email, cred.senha, `usuário ${cred.nome || "informado"}`); }
    catch (e) { log(`Login do portal com o usuário ${cred.nome || "informado"} falhou (${String(e.message).split("\n")[0].slice(0, 80)}): uso o login de antes`); }
  }
  // login próprio do Barrar (segredos BARRAR_EMAIL/BARRAR_SENHA, ex.: o usuário da Brenda); senão o do robô de ocorrências
  const PORTAL_EMAIL = process.env.BARRAR_EMAIL || process.env.PORTAL_EMAIL, PORTAL_SENHA = process.env.BARRAR_EMAIL ? process.env.BARRAR_SENHA : process.env.PORTAL_SENHA;
  if (!PORTAL_EMAIL || !PORTAL_SENHA) throw new Error("Faltam os segredos do portal no GitHub.");
  try { return await entrarPortalCom(ctx, log, PORTAL_EMAIL, PORTAL_SENHA, process.env.BARRAR_EMAIL ? "BARRAR_EMAIL" : "PORTAL_EMAIL"); }
  catch (e) {   // 14/12: só leitura → se o login do Barrar falhar, tenta uma vez o login do robô de ocorrências
    if (!leitura || !process.env.BARRAR_EMAIL || !process.env.PORTAL_EMAIL || !process.env.PORTAL_SENHA) throw e;
    return entrarPortalCom(ctx, log, process.env.PORTAL_EMAIL, process.env.PORTAL_SENHA, "PORTAL_EMAIL");
  }
}
async function entrarPortalCom(ctx, log, EMAIL, SENHA, nome) {
  log(`Login do portal: ${nome}`);
  const p = await ctx.newPage(); p.setDefaultTimeout(30000);
  try {
    await p.goto(`${PORTAL}/login`);
    await p.locator("input[name=email]").fill(EMAIL);
    await p.locator("input[name=password]").fill(SENHA);
    await p.locator("form button[type=submit]").click();
    await p.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 45000 });
  } catch (e) {
    // 14/12: mostra o que a tela de login diz (mensagens de erro, sem dados digitados; números mascarados)
    const tela = await p.evaluate(() => ({ url: location.pathname, msgs: [...document.querySelectorAll("[role=alert], .error, .alert, .toast, .invalid-feedback, .text-danger, .v-messages__message, p, span")].map((el) => el.innerText.trim()).filter((t) => t && t.length < 140 && /senha|inv|incorret|bloque|tentativ|erro|captcha|expir|aguard|acesso/i.test(t)).slice(0, 6) })).catch(() => ({}));
    log(`Login do portal (${nome}) não passou: ${JSON.stringify(tela).replace(/\d/g, "#").slice(0, 400)}`);
    await p.close().catch(() => {}); throw e; }
  log("Entrei no portal.");
  return p;
}

// abre a tela Barrar Entrega pelo menu (o endereço não é conhecido de antemão)
export async function abrirBarrar(p, log) {
  const link = p.getByRole("link", { name: /barrar entrega/i }).first();
  if (await link.count()) { await link.click(); }
  else { const t = p.getByText(/^\s*Barrar Entregas?\s*/i).first(); await t.click(); }
  await p.locator("table tbody tr").first().waitFor({ timeout: 45000 }).catch(() => {});
  await p.waitForTimeout(1500);
  log(`Tela Barrar: caminho ${mascara(new URL(p.url()).pathname)}`);
}

// diag 4 (26/11): por que notas aprovadas dão "não está na lista"? Só lê (não clica em ✓/✗); loga formas mascaradas, nunca a NF
export async function diagBarrar4({ chamar, ctx, log }) {
  const L = await chamar(`barrar_entrega?select=nf&na_planilha=eq.true&portal_status=eq.erro&portal_msg=like.${encodeURIComponent("Nota não está mais*")}&limit=6`);
  log(`diag4: ${L.length} nota(s) com "não está na lista"`);
  const p = await entrarPortal(ctx, log); await abrirBarrar(p, log);
  const m = (t) => String(t ?? "").replace(/\d/g, "#").replace(/\s+/g, " ").trim().slice(0, 60);
  const filtros = p.locator("input[placeholder^='Filtrar por nota']");
  log(`diag4: campos 'Filtrar por nota': ${await filtros.count()} · inputs: ${(await p.$$eval("input", (xs) => xs.map((i) => (i.placeholder || i.type).replace(/\d/g, "#")))).join(" | ")}`);
  const f = filtros.first();
  for (const [i, x] of L.entries()) {
    for (const termo of [x.nf, x.nf.split("-")[0]]) {
      await f.fill(""); await p.waitForTimeout(400); await f.fill(termo); await p.waitForTimeout(8000);
      const r = await p.$$eval("table tbody tr", (trs) => trs.map((tr) => [...tr.querySelectorAll("td")].slice(0, 2).map((td) => (td.textContent || "").trim())));
      const iguais = r.filter((c) => (c[0] || "").replace(/\s+/g, "") === x.nf).length, contem = r.filter((c) => (c[0] || "").includes(x.nf.split("-")[0])).length;
      log(`diag4 nota ${i + 1} busca ${termo === x.nf ? "nota-série" : "só número"}: ${r.length} linha(s) · igual ${iguais} · contém número ${contem} · 1ª célula forma "${m((r[0] || [])[0])}" (esperado "${m(x.nf)}") · pág "${m((await p.locator("body").innerText()).match(/P[aá]gina\s+\d+\s+de\s+\d+/i)?.[0] || "")}"`);
    }
  }
  const abas = await p.$$eval("button,[role=tab]", (bs) => bs.map((b) => (b.textContent || "").trim()).filter((t) => t && t.length < 30));
  log("diag4 abas/botões:", abas.map(m).slice(0, 15).join(" | "));
}
export async function diagBarrar({ ctx, log }) {
  const p = await entrarPortal(ctx, log);
  const menu = await p.evaluate(() => [...document.querySelectorAll("a[href]")].map((a) => `${(a.textContent || "").trim().slice(0, 30)} → ${a.getAttribute("href")}`).filter((x) => /barr/i.test(x)));
  log("Links com 'barr':", menu.map(mascara).join(" | ") || "nenhum");
  await abrirBarrar(p, log);
  const est = await p.evaluate(() => {
    const m = (t) => String(t ?? "").replace(/\d/g, "#").replace(/\s+/g, " ").trim().slice(0, 50);
    const ths = [...document.querySelectorAll("table thead th")].map((th) => m(th.textContent));
    const linhas = [...document.querySelectorAll("table tbody tr")];
    const l0 = linhas[0];
    const cel = l0 ? [...l0.querySelectorAll("td")].map((td, i) => {
      const bts = [...td.querySelectorAll("button,a,svg,[role=button]")].map((b) => `${b.tagName}${b.getAttribute("aria-label") ? "[aria=" + m(b.getAttribute("aria-label")) + "]" : ""}${b.getAttribute("title") ? "[title=" + m(b.getAttribute("title")) + "]" : ""}${b.getAttribute("class") ? "[cls=" + m(b.getAttribute("class")).slice(0, 40) + "]" : ""}`);
      return `td${i}: txtforma="${i === 0 ? m(td.textContent) : m(td.textContent).replace(/[A-Za-zÀ-ÿ]+/g, "w")}" bts=${bts.slice(0, 4).join(",")}`;
    }) : [];
    const abas = [...document.querySelectorAll("button,[role=tab]")].map((b) => m(b.textContent)).filter((t) => t && t.length < 30);
    const busca = [...document.querySelectorAll("input")].map((i) => `${i.type}|ph=${m(i.placeholder)}`);
    const pag = (document.body.innerText.match(/P[aá]gina\s+\d+\s+de\s+\d+/i) || [""])[0];
    return { ths, n: linhas.length, cel, abas: [...new Set(abas)].slice(0, 30), busca, pag: m(pag) };
  });
  log(`Colunas: ${est.ths.join(" | ")}`);
  log(`Linhas na página: ${est.n} · ${est.pag} · campos: ${est.busca.join(" ; ")}`);
  log(`Botões/abas: ${est.abas.join(" / ")}`);
  est.cel.forEach((c) => log("  " + c));
}

// segunda parte do diagnóstico: modais (Anotações e ✗) e o Exportar — abre e fecha/cancela, não salva nada
export async function diagBarrar2({ ctx, log }) {
  const p = await entrarPortal(ctx, log);
  await abrirBarrar(p, log);
  const linha = p.locator("table tbody tr").first();
  const modal = async (rot) => {
    const d = p.locator("[role=dialog]").last(); await d.waitFor({ timeout: 10000 });
    const e = await d.evaluate((el) => { const m = (t) => String(t ?? "").replace(/\d/g, "#").replace(/\s+/g, " ").trim().slice(0, 60);
      return { tit: m((el.querySelector("h2,h3,[class*=title]") || {}).textContent), labels: [...el.querySelectorAll("label")].map((l) => m(l.textContent)),
        inputs: [...el.querySelectorAll("input,textarea,select,[role=combobox]")].map((i) => `${i.tagName}${i.type ? "|" + i.type : ""}${i.placeholder ? "|ph=" + m(i.placeholder) : ""}${i.getAttribute("role") ? "|role=" + i.getAttribute("role") : ""}`),
        botoes: [...el.querySelectorAll("button")].map((b) => m(b.textContent) || (b.getAttribute("aria-label") || "")).filter(Boolean),
        blocos: el.querySelectorAll("[class*=rounded]").length, img: el.querySelectorAll("img").length }; });
    log(`${rot}: título="${e.tit}" labels=[${e.labels.join(" | ")}] campos=[${e.inputs.join(" ; ")}] botões=[${e.botoes.join(" | ")}] img=${e.img}`);
    return d;
  };
  try {
    await linha.locator("button[title='Ver Anotações']").click(); await p.waitForTimeout(1200);
    await modal("Anotações"); await p.keyboard.press("Escape"); await p.waitForTimeout(800);
  } catch (e) { log("Anotações: " + String(e.message).split("\n")[0].slice(0, 120)); }
  try {
    await linha.locator("td").last().locator("button").first().click(); await p.waitForTimeout(1200);   // ✗ (vermelho)
    const d = await modal("Não barrado (✗)");
    const comb = d.locator("[role=combobox],button:has-text('Selecione')").first();
    if (await comb.count()) { await comb.click(); await p.waitForTimeout(800);
      const ops = await p.locator("[role=option]").allTextContents(); log("Opções: " + ops.map((o) => o.trim()).join(" | ")); await p.keyboard.press("Escape"); await p.waitForTimeout(500); }
    const canc = d.getByRole("button", { name: /cancelar/i }); if (await canc.count()) await canc.click(); else await p.keyboard.press("Escape");
    await p.waitForTimeout(800); log("✗: cancelado sem salvar.");
  } catch (e) { log("✗: " + String(e.message).split("\n")[0].slice(0, 120)); await p.keyboard.press("Escape").catch(() => {}); }
  try {
    const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 30000 }), p.getByRole("button", { name: /exportar/i }).first().click()]);
    const nome = dl.suggestedFilename(); const XLSX = (await import("xlsx")).default; const fs = await import("node:fs");
    const wb = XLSX.read(fs.readFileSync(await dl.path())); const ws = wb.Sheets[wb.SheetNames[0]]; const rows = XLSX.utils.sheet_to_json(ws, { header: 1 });
    log(`Exportar: arquivo .${nome.split(".").pop()} · ${rows.length - 1} linhas · colunas: ${(rows[0] || []).map(mascara).join(" | ")}`);
    await dl.delete().catch(() => {});
  } catch (e) { log("Exportar: " + String(e.message).split("\n")[0].slice(0, 120)); }
}

// ---------------------------------------------------------------------------------------------
// Conferência: rastreio de cada nota + linha da nota no portal (transportadora, anotações, print) → sugestão
const PAL_BARRAR = /SEGREGAD|DEVOLU|DEVOLVID|EM RETORNO|RETORNO AO REMETENTE/;
const ENTREGUE_ATUA = true;
// RULE (Brenda 08/12): o Barrar NÃO usa mais o 360 (nem leitura do ticket, nem comentário). Só rastreio + Portal do Transportador.
const SEM_360 = true;
// Brenda 14/12: o robô só confere e sugere; não aprova nada sozinho nem clica no portal (ela faz à mão no portal e no 360)
const SO_CONFERIR = true;
const SEM_NOME = /^\s*(n[aã]o\s+informad|-+\s*$|sem\b|n\/?a\s*$)/i;
const ENTREGUE_AUTO = !SO_CONFERIR;   // entregue: o robô aprova e aplica sozinho (Brenda, 18/11)   // entregue = não barrado (Entregue) + print do rastreio (Brenda, 18/11)
const PAL_DEVOLUCAO = /DEVOLU|DEVOLVID|RETORNO AO REMETENTE|EM RETORNO/;
const PAL_NAO_RECEBEU = /N[AÃ]O\s+(FOI\s+)?(LOCALIZAD|ENCONTRAD|CONSTA|RECEB|IDENTIFICAD)|SEM\s+(REGISTRO|EMISS)|N[AÃ]O\s+TEMOS|DESCONHEC/;
const OP_NAO_RECEBEU = "Sem Emissão em Sistema / Material Não Recebido";
// regra (Brenda, 24/11): SÓ Dominalog e Flog (não vale para Tempo Justo/Trans Sua/Transvanio): anotação no portal "Devolução solicitada, pedido segregado." = BARRADO
const EH_DOMINALOG = (t) => /DOMINALOG|\bFLOG\b/.test(sa(t));   // Flog incluída (Brenda, 24/11 15:48)
const nomeSeg = (r, pt) => (/FLOG/.test(sa((r || {}).alvo || (pt || {}).transp)) ? "Flog" : "Dominalog");
const PAL_SEGREGADO_DOM = /DEVOLUCAO\s+SOLICITADA\W+PEDIDO\s+SEGREGADO/;
// regra (Brenda, 24/11 15:47): Dominalog com pedido segregado = sempre BARRADO (anotação no portal OU status atual do rastreio "segregado")
// regra (Brenda, 26/11): Flog com anotação no portal de mercadoria/entrega barrada, cancelada, bloqueada, segregada ou devolução solicitada
// = BARRADO e o robô aprova sozinho. Frases negativas ("não foi possível barrar", "não cancelado"...) não contam.
const PAL_BARRADA_FLOG = /(MERCADORIA|ENTREGA|PEDIDO|CARGA|NOTA|NF|VOLUME|MATERIAL)S?\s+(FOI\s+|FORAM\s+|ESTA\s+|ESTAO\s+|JA\s+)*(BARRAD|CANCELAD|BLOQUEAD|SEGREGAD)|\bBARRAD[OA]S?\b|\bCANCELAD[OA]S?\b|DEVOLUCAO\s+SOLICITADA|PEDIDO\s+SEGREGADO/;
const NEG_BARRADA = /N[AÃ]O\s+(FOI\s+|FORAM\s+|SERA\s+|SERAO\s+|ESTA\s+|CONSEGUIMOS\s+|CONSEGUIU\s+|E\s+)*(POSSIVEL\s+)?(BARR|CANCEL|BLOQUE|SEGREG|RET[EI])|SEM\s+(BARRA|CANCELA)|DESCANCEL|DESBLOQUE/;
// regra (Brenda, 02/12): tudo da Flog pode ser automático — anotação "ENTREGA BARRADA" = barrado; "MERCADORIA ENTREGUE" = entregue.
// Se tiver as duas, vale a anotação mais recente.
const PAL_ENTREGUE_FLOG = /MERCADORIAS?\s+(FOI\s+|FORAM\s+|JA\s+)*ENTREGUES?\b/;
const NEG_ENTREGUE = /N[AÃ]O\s+(FOI\s+|FORAM\s+|SERA\s+|ESTA\s+)*ENTREGUE/;
const dataAnot = (a) => { const m = String(a.quando || "").match(/(\d{2})\/(\d{2})\/(\d{4}),?\s*(\d{2}):(\d{2})/); return m ? `${m[3]}${m[2]}${m[1]}${m[4]}${m[5]}` : ""; };
export const anotFlogUltima = (r, pt) => {
  if (!/\bFLOG\b/.test(sa((r || {}).alvo || (pt || {}).transp))) return null;
  const L = ((pt || {}).anotacoes || []).map((a) => ({ a, t: sa(a.texto) }))
    .map((x) => ({ ...x, tipo: PAL_BARRADA_FLOG.test(x.t) && !NEG_BARRADA.test(x.t) ? "barrada" : PAL_ENTREGUE_FLOG.test(x.t) && !NEG_ENTREGUE.test(x.t) ? "entregue" : null }))
    .filter((x) => x.tipo).sort((x, y) => dataAnot(y.a).localeCompare(dataAnot(x.a)));
  return L[0] ? { tipo: L[0].tipo, texto: L[0].a.texto } : null;
};
export const anotFlogBarrada = (r, pt) => /\bFLOG\b/.test(sa((r || {}).alvo || (pt || {}).transp)) && (((pt || {}).anotacoes || []).find((a) => PAL_BARRADA_FLOG.test(sa(a.texto)) && !NEG_BARRADA.test(sa(a.texto))) || null);
export const segregadoDominalog = (r, pt) => EH_DOMINALOG((r || {}).alvo || (pt || {}).transp) && (((pt || {}).anotacoes || []).some((a) => PAL_SEGREGADO_DOM.test(sa(a.texto)) || /PEDIDO\s+SEGREGADO/.test(sa(a.texto))) || /SEGREGAD/.test(sa((r || {}).evento)));
const sa = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
const GEN = new Set(["LTDA", "ME", "SA", "S", "A", "E", "DE", "DA", "DO", "EIRELI", "TRANSPORTE", "TRANSPORTES", "TRANSPORTADORA", "LOGISTICA", "LOG", "CARGAS", "CARGA", "EXPRESS", "EXPRESSO", "STANDARD", "FILIAL", "MATRIZ", "SERVICOS", "SP", "RJ", "MG", "PE", "PR", "SC", "RS", "BA", "CE", "GO", "ES"]);
// Brenda 14/12: transportadora de pessoa (MEI) = outro nome da mesma transportadora; só o hash das 2 primeiras palavras fica no código (nome nunca no repo público)
const fnvH = (x) => { let h = 0x811c9dc5; for (const c of x) { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16); };
const MESMA_DE = { e1120140: "TRANSVANIO", "86b81139": "TRANSVANIO" };
const pals = (t) => { const w = sa(t).replace(/[^A-Z0-9]+/g, " ").trim().split(" "); const m = MESMA_DE[fnvH(w.slice(0, 2).join(" "))]; if (m) return [m];
  return w.filter((w) => w.length > 1 && !GEN.has(w)); };
const VM = (w) => (w === "VM" || w === "TEMPO" || w === "JUSTO" ? "VM" : w);   // VM Transportes e Tempo Justo são a mesma
export function mesmaTransp(a, b) {
  const x = new Set(pals(a).map(VM)), y = pals(b).map(VM); if (!x.size || !y.length) return null;
  return y.some((w) => x.has(w) || [...x].some((v) => v.length >= 4 && w.length >= 4 && (v.startsWith(w) || w.startsWith(v))));
}

export async function rastrear(it, R) {
  const { jadlog, bento, transito, formato, EH_FORMATO, pagina, lerEntrega, cnpjDaSerie, chaveDe, sohTexto, EH_JADLOG, EH_BENTO, EH_TRANSITO, chamar } = R;
  const tp = it.transp_pedido || "";
  const ordem = [EH_JADLOG.test(tp) ? "jadlog" : EH_BENTO.test(tp) ? "bento" : EH_TRANSITO.test(tp) ? "transito" : EH_FORMATO.test(tp) ? "formato" : /transiga/i.test(tp) ? "transiga" : "ssw"];
  // regra (Brenda): olha só o rastreio da transportadora do ticket (redespacho, se tiver); não procura em outras
  const um = [{ pedido: it.nf, nf: it.nf, transportadora: tp, chave: "" }];
  let primeiro = null;
  for (const k of ordem) {
    let r = null, txt = "", transp = null, html = null;
    try {
      if (k === "ssw") {
        const [num, ser] = it.nf.split("-"), c = cnpjDaSerie(ser); if (!c) continue;
        // Brenda 22/12: VM/Tempo Justo (e quem tiver mais de uma senha) → tenta cada senha até achar a nota
        const chs = (R.chavesDe ? R.chavesDe(tp) : [chaveDe(tp)]).filter(Boolean); let pg = null;
        for (const ch of chs.length ? chs : [""]) { pg = await pagina("https://ssw.inf.br/2/resultSSW", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ cnpj: c, NR: num, chave: ch }).toString() });
          await new Promise((ok) => setTimeout(ok, 2500));
          if (pg.status === 200 && !/^(sem cte|sem nf|sem permissao)$/.test(lerEntrega(pg.txt).situacao || "")) break; }
        if (!pg || pg.status !== 200) continue;
        r = lerEntrega(pg.txt); txt = sohTexto(pg.txt).join("\n"); html = pg.txt;
        const det = (pg.txt.match(/opx\('(\/2\/ssw_SSWDetalhado\?[^']+)'\)/) || [])[1];
        if (det) { const d = await pagina("https://ssw.inf.br" + det.replace(/&amp;/g, "&")).catch(() => null); await new Promise((ok) => setTimeout(ok, 2500));
          if (d && d.status === 200) { html = d.txt; const t = sohTexto(d.txt).join("\n"); txt += "\n" + t; transp = ((t.match(/transportando a sua mercadoria:\s*([^\n]+)/i) || [])[1] || "").trim().slice(0, 60) || null; } }
      } else if (k === "transiga") {
        const x = (await chamar(`rastreio_transiga?select=descricao,data_evento,entregue&nf=eq.${encodeURIComponent(it.nf)}&limit=1`).catch(() => []))[0];
        r = x ? { situacao: x.entregue ? "entregue" : "nao entregue", ultimo_evento: (x.descricao || "").toUpperCase().slice(0, 60), data_evento: x.data_evento ? String(x.data_evento).slice(0, 10) : null } : { situacao: "sem cte" };
        txt = JSON.stringify(x || {}); transp = x ? "Transiga" : null;
      } else {
        const fn = { jadlog: process.env.JADLOG_TOKEN ? jadlog : null, bento, transito, formato }[k]; if (!fn) continue;
        r = (await fn(um)).get(it.nf); txt = JSON.stringify(r || {});
        transp = r && !/^(sem cte|sem nf)$/.test(r.situacao) ? { jadlog: "Jadlog", bento: "Bento Brasil", transito: "Trânsito Brasil", formato: "Formato" }[k] : null;
      }
    } catch (_) { continue; }
    if (!r) continue;
    const res = { situacao: r.situacao, fonte: { ssw: "SSW", jadlog: "Jadlog", bento: "Bento Brasil", transito: "Trânsito Brasil", formato: "Formato", transiga: "Transiga" }[k],
      evento: r.ultimo_evento || null, data_evento: r.data_evento || null, transp, ...(it.palavras ? { palavra: ((sa(txt).match(it.palavras) || [])[0] || null) } : {}), achou_palavra: (sa(txt).match(PAL_BARRAR) || [])[0] || null };
    Object.defineProperty(res, "_html", { value: html, enumerable: false });   // só para o print, não vai para o banco
    if (!/^(sem cte|sem nf|sem permissao)$/.test(r.situacao)) return res;
    if (!primeiro) primeiro = res;
  }
  return primeiro || { situacao: "sem cte", fonte: null };
}

// linha da nota no portal: filtra pela nota, lê transportadora/prazo e as anotações (texto vai só para o banco) + print
async function lerPortal(p, nf, R) {
  const filtro = p.locator("input[placeholder^='Filtrar por nota']").first();
  await filtro.fill(""); await filtro.fill(nf); await p.waitForTimeout(2200);
  const linhas = p.locator("table tbody tr");
  const n = await linhas.count();
  let alvo = null;
  for (let i = 0; i < n; i++) { const t = (await linhas.nth(i).locator("td").first().textContent().catch(() => "")) || ""; if (t.trim() === nf) { alvo = linhas.nth(i); break; } }
  if (!alvo) return { achou: false };
  const tds = await alvo.locator("td").allTextContents();
  const out = { achou: true, transp: (tds[1] || "").trim(), solicitado: (tds[2] || "").trim(), prazo: (tds[3] || "").trim() };
  const bt = alvo.locator("button[title='Ver Anotações']");
  if (await bt.count()) {
    await bt.click(); const d = p.locator("[role=dialog]").last(); await d.waitFor({ timeout: 10000 }); await p.waitForTimeout(800);
    // cada anotação: inicial, nome, "dd/mm/aaaa, hh:mm", texto. O nome de quem escreveu vai só para o banco (nunca no log). "Close" é o texto escondido do botão X (não faz parte da anotação)
    const ls = (await d.innerText()).split("\n").map((l) => l.trim()).filter((l) => l && !/^(close|fechar|×|x)$/i.test(l) && !/^Anota[cç][oõ]es$/i.test(l) && !/^Aqui voc[eê] pode ver/i.test(l) && !/^Adicione aqui/i.test(l));
    const ehData = (l) => /^\d{2}\/\d{2}\/\d{4},?\s*\d{2}:\d{2}$/.test(l);
    const idx = ls.map((l, i) => (ehData(l) ? i : -1)).filter((i) => i >= 0);
    out.anotacoes = idx.map((i, k) => { const fim = k + 1 < idx.length ? idx[k + 1] - 2 : ls.length; const por = i > 0 && !ehData(ls[i - 1]) && ls[i - 1].length > 1 ? ls[i - 1].slice(0, 80) : ""; return { quando: ls[i], por, texto: ls.slice(i + 1, Math.max(i + 1, fim)).join(" ").slice(0, 300) }; }).filter((a) => a.texto);
    out.anotacao = out.anotacoes.map((a) => `${a.quando}: ${a.texto}`).join(" | ").slice(0, 600);
    // print da tela inteira: nota filtrada na lista + janela de anotações aberta
    try { out.print = await p.screenshot(); } catch (_) {}
    await p.keyboard.press("Escape"); await p.waitForTimeout(600);
  }
  return out;
}

function sugerir(x) {
  const r = x.rastreio || {}, pt = x.portal || {}, an = sa(pt.anotacao);
  if (r.sem_alvo) return { sugestao: "manual", opcao: null, motivo: "Erro: " + r.sem_alvo };
  if (r.sem_transp) return { sugestao: "manual", opcao: null, motivo: "Erro: o ticket do 360 não tem transportadora nem redespacho." };
  const fu = anotFlogUltima(r, pt);
  if (fu && fu.tipo === "entregue") return { sugestao: "nao_barrar", opcao: "Entregue", motivo: `Anotação da Flog no portal: ${String(fu.texto || "").replace(/\s+/g, " ").trim().slice(0, 120)}`, flogEntregue: true };
  const fb = fu && fu.tipo === "barrada" ? fu : null;
  if (fb) return { sugestao: "barrar", opcao: null, motivo: `Anotação da Flog no portal: ${String(fb.texto || "").replace(/\s+/g, " ").trim().slice(0, 120)}`, dominalog: true, flogAuto: true };
  if (segregadoDominalog(r, pt)) return { sugestao: "barrar", opcao: null, motivo: /SEGREGAD/.test(sa(r.evento)) ? `${nomeSeg(r, pt)}: pedido segregado (status atual do rastreio: ${String(r.evento).toLowerCase().slice(0, 80)}).` : `Anotação da ${nomeSeg(r, pt)} no portal: pedido segregado.`, dominalog: true };
  // regra (Brenda, 18/11): barrado SÓ quando o status atual (último evento) do rastreio é devolução; segregado ou devolução no histórico não contam
  const devolucao = PAL_DEVOLUCAO.test(sa(r.evento));
  if (devolucao) return { sugestao: "barrar", opcao: null, motivo: `Status atual no rastreio (${r.fonte}): ${String(r.evento).toLowerCase().slice(0, 80)}.` };
  if (r.situacao === "entregue") return { sugestao: "nao_barrar", opcao: "Entregue", motivo: `Entregue conforme rastreio (${r.fonte}${r.data_evento ? ", " + r.data_evento : ""}).` };
  if (r.situacao === "entregue") return { sugestao: "nao_barrar", opcao: "Entregue", motivo: `Entregue conforme rastreio (${r.fonte}${r.data_evento ? ", " + r.data_evento : ""}).` };
  const naoAchou = !r.situacao || /^(sem cte|sem nf|sem permissao|sem rastreio)$/.test(r.situacao);
  if (naoAchou && PAL_NAO_RECEBEU.test(an)) {
    // motivo = o texto da anotação da transportadora que diz que não recebeu (a mais recente), sem nome e data
    const dt = (q) => { const m = String(q || "").match(/(\d{2})\/(\d{2})\/(\d{4}),?\s*(\d{2}):(\d{2})/); return m ? `${m[3]}${m[2]}${m[1]}${m[4]}${m[5]}` : ""; };
    const cand = (pt.anotacoes || []).filter((a) => PAL_NAO_RECEBEU.test(sa(a.texto))).sort((a, b) => dt(b.quando).localeCompare(dt(a.quando)));
    const motivo = cand.length ? cand[0].texto : (pt.anotacao || "").replace(/^.*?\d{2}\/\d{2}\/\d{4},?\s*\d{2}:\d{2}:?\s*/, "").replace(/\s*Close\s*$/i, "");
    return { sugestao: "nao_barrar", opcao: OP_NAO_RECEBEU, motivo: motivo.slice(0, 300) };
  }
  const quem = r.alvo ? ` da ${r.alvo}${r.alvo_e_redesp ? " (redespacho)" : ""}` : "";
  return { sugestao: "manual", opcao: null, motivo: naoAchou ? `Erro: nada no rastreio${quem}${pt.anotacao ? "; a anotação não diz que não recebeu" : ""}.` : `Em rastreio${quem}, status atual não é devolução nem entregue${r.achou_palavra ? " (" + r.achou_palavra.toLowerCase() + " aparece no histórico)" : ""}.` };
}

// print do rastreio: a página do SSW (detalhe) como ela é; nas outras fontes, um quadro com o que o rastreio respondeu
const escH = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export async function printRastreio(ctx, nf, r) {
  const pg = await ctx.newPage();
  try {
    await pg.setViewportSize({ width: 1100, height: 700 });
    const quando = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
    const topo = `<div id="topo-print" style="font:14px Arial;background:#0b1f3a;color:#fff;padding:8px 12px">Rastreio ${escH(r.fonte)} · NF ${escH(nf)} · consultado em ${escH(quando)}</div>`;
    if (r._html) await pg.setContent(`<base href="https://ssw.inf.br/2/">${topo}${r._html.replace(/<script[\s\S]*?<\/script>/gi, "")}`, { waitUntil: "load", timeout: 20000 }).catch(() => {});
    else await pg.setContent(`${topo}<table style="font:15px Arial;border-collapse:collapse;margin:16px" border="1" cellpadding="8">
      <tr><th align="left">Situação</th><td>${escH(r.situacao)}</td></tr><tr><th align="left">Último evento</th><td>${escH(r.evento || "—")}</td></tr>
      <tr><th align="left">Data do evento</th><td>${escH(r.data_evento || "—")}</td></tr><tr><th align="left">Transportadora</th><td>${escH(r.transp || r.fonte)}</td></tr></table>`);
    await pg.waitForTimeout(800);
    // pedido da Brenda (24/11): no print do SSW só do título "Rastreamento pelo …" para baixo (menus e links de cima ficam fora)
    if (r._html) await pg.evaluate(() => {
      const tit = [...document.querySelectorAll("h1,h2,h3,h4,b,strong,font,div,span,td,p")].filter((e) => /^\s*Rastreamento pelo\b/i.test(e.innerText || "") && (e.innerText || "").trim().length < 60).pop();
      const topo = document.getElementById("topo-print"); if (!tit) return;
      for (const el of [...document.body.querySelectorAll("*")]) {
        if (el === topo || topo.contains(el) || el.contains(tit) || tit.contains(el)) continue;
        if (el.compareDocumentPosition(tit) & Node.DOCUMENT_POSITION_FOLLOWING) el.style.display = "none";
      }
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); const tx = []; while (w.nextNode()) tx.push(w.currentNode);
      for (const n of tx) if (!topo.contains(n) && !tit.contains(n) && n.compareDocumentPosition(tit) & Node.DOCUMENT_POSITION_FOLLOWING) n.textContent = "";
    }).catch(() => {});
    return await pg.screenshot({ fullPage: true, clip: undefined, type: "png" });
  } finally { await pg.close(); }
}

// séries 35 e 36 (Brenda 30/11 e 03/12, mesma regra da Conferência SSW / Nota não localizada): DLOG, Zarpelog e TSL fazem só first mile (drop)
const FM = /\bd[\s-]?log\b|zarpe\s*log|\btsl\b/i, FM_SERIE = (s) => s === "35" || s === "36";
const daBase = async (chamar, nf) => (await chamar(`base_pedidos?select=uf,transportadora,rd:extra->>redespacho&nf=eq.${encodeURIComponent(nf)}&limit=1`).catch(() => []))[0] || {};
// CT-e emitido pela DLOG/Zarpelog/TSL nessas séries é a first mile: não vale como rastreio da entrega (exceto TSL entregando no RJ)
async function ajustaFm(chamar, r, x, soma) {
  const serie = String(x.serie || String(x.nf).split("-")[1] || "").replace(/^0+/, "");
  if (!FM_SERIE(serie) || !r || !r.situacao || /^(sem cte|sem nf|sem permissao)$/.test(r.situacao)) return r;
  const q = [r.transp, r.evento, r.fonte].map((t) => String(t || "")).find((t) => FM.test(t)); if (!q) return r;
  const nome = (q.match(FM) || [""])[0].toUpperCase();
  if (nome === "TSL" && String((await daBase(chamar, x.nf)).uf || "").trim().toUpperCase() === "RJ") { r.tsl_rj = true; return r; }
  soma(`${nome} ${serie}: CT-e da first mile descartado`);
  const o = { ...r, situacao: "sem cte", evento: `SÓ CT-E DA ${nome} (FIRST MILE)`, data_evento: null };
  Object.defineProperty(o, "_html", { value: r._html, enumerable: false }); return o;
}

// milk run (Brenda 03/12, mesma regra da Conferência SSW): Dominalog/Tempo Justo/Trans Sua/Transvanio/Rajlog nas séries 25, 34 e 35:
// "entregue" só vale se quem emitiu o CT-e (detalhe do SSW: "transportando a sua mercadoria") é a própria transportadora; CT-e da Rajlog é o milk run
const REGRA_RAJ = (t, serie) => /dominalog|tempo\s*justo|trans\s*sua|transvanio|rajlog/i.test(t || "") && ["25", "34", "35"].includes(String(serie));
function ajustaRaj(r, alvo, x, soma) {
  const serie = String(x.serie || String(x.nf).split("-")[1] || "").replace(/^0+/, "");
  if (!REGRA_RAJ(alvo, serie) || !r || r.situacao !== "entregue") return r;
  if (r.transp && (mesmaTransp(r.transp, alvo) || (/rajlog/i.test(alvo) && /rajlog/i.test(r.transp)))) return r;
  soma(`milk run série ${serie}: entregue de outra transportadora descartado`);
  const o = { ...r, situacao: "nao entregue", evento: txtRepasse(r, alvo), data_evento: null };
  Object.defineProperty(o, "_html", { value: r._html, enumerable: false }); return o;
}

// Brenda 04/12: só vale o rastreio da transportadora que entrega (alvo). Se o SSW mostra que quem está com a mercadoria é OUTRA
// (ex.: a de transferência entregou ao redespacho), não serve: "entregue" vira não entregue e outros status viram "sem CT-e da alvo".
// Brenda 14/12 (série 35, NF 1850-35): "entregue" no rastreio de outra transportadora (first mile) = entregue à transportadora do redespacho, NÃO ao cliente
function txtRepasse(r, alvo) {
  const d = String(r.data_evento || "").match(/^(\d{4})-(\d{2})-(\d{2})/), dt = d ? ` EM ${d[3]}/${d[2]}/${d[1].slice(2)}` : "";
  const nome = (t) => sa(t).replace(/[^A-Z0-9 ]+/g, " ").split(/\s+/).filter((w) => w && !GEN.has(w)).slice(0, 3).join(" ") || "OUTRA";
  return `${nome(r.transp)} ENTREGOU À ${nome(alvo)} (REDESPACHO)${dt} · NÃO FOI ENTREGUE AO CLIENTE`.slice(0, 140);
}
function outraTransp(r, alvo, soma) {
  if (!r || !r.transp || !r.situacao || /^(sem cte|sem nf|sem permissao)$/.test(r.situacao) || r.fonte !== "SSW") return r;
  if (mesmaTransp(r.transp, alvo) !== false) return r;
  soma("rastreio de outra transportadora descartado");
  const o = r.situacao === "entregue"
    ? { ...r, situacao: "nao entregue", evento: txtRepasse(r, alvo), data_evento: null }
    : { ...r, situacao: "sem cte", evento: `SÓ CT-E DA ${String(r.transp).toUpperCase()} (NÃO É A ${String(alvo).toUpperCase()})`.slice(0, 80), data_evento: null };
  Object.defineProperty(o, "_html", { value: r._html, enumerable: false }); return o;
}

export async function conferirBarrar({ chamar, log, ctx, R, limite = 200, subirArquivo }) {
  const L = [];
  const envio0 = ((await chamar("barrar_info?select=enviado_em&limit=1").catch(() => []))[0] || {}).enviado_em || null;
  // Brenda 14/12: feita antes da planilha atual e que voltou na planilha = caso voltou para o Barrar → confere de novo
  const filtroSt = "portal_status=is.null"; void envio0;
  for (let de = 0; ; de += 1000) { const P = await chamar(`barrar_entrega?select=*&na_planilha=eq.true&${filtroSt}&order=ticket_criado.asc.nullslast&limit=1000&offset=${de}`); L.push(...P); if (P.length < 1000) break; }
  // só algumas notas (teste pedido pela Brenda): TRANSP = "h:" + hashes sha256[:16] das NFs, para não expor o número no registro público
  if (/^h:/.test(process.env.TRANSP || "")) { const { createHash } = await import("node:crypto"); const hs = new Set(process.env.TRANSP.slice(2).split(",")); L.splice(0, L.length, ...L.filter((x) => hs.has(createHash("sha256").update(String(x.nf)).digest("hex").slice(0, 16)))); log(`barrar: filtro por hash → ${L.length} nota(s)`); }
  // TRANSP = "segregado": reconfere já, sem esperar 3 h, as notas Dominalog/Flog com anotação de segregado (conferidas antes da regra de 24/11)
  if (process.env.TRANSP === "segregado") { L.splice(0, L.length, ...L.filter((x) => !x.decisao && /SEGREGAD/.test(sa((x.portal || {}).anotacao) + " " + sa((x.rastreio || {}).evento)))); log(`barrar: com segregado na última conferência → ${L.length} nota(s)`); }
  // planilha nova (Brenda 24/11): nota conferida antes do último envio da planilha é conferida de novo, sem esperar 3 h
  const envio = Date.parse(((await chamar("barrar_info?select=enviado_em&limit=1").catch(() => []))[0] || {}).enviado_em || "") || 0;
  // Brenda 04/12: decisão automática do robô de antes da regra do redespacho é reconferida já (sem esperar 3 h)
  const antesRegra = (x) => /^rob/i.test(x.decisao_por || "") && !/Flog/.test(x.decisao_por || "") && (x.rastreio || {}).regra !== "0412";
  const falta = L.filter((x) => antesRegra(x) || /^ENTREGUE POR .*\(N[AÃ]O [EÉ] A /.test(String((x.rastreio || {}).evento || "")) || (/\(N[AÃ]O [EÉ] A /.test(String((x.rastreio || {}).evento || "")) && mesmaTransp((x.rastreio || {}).transp || "", (x.rastreio || {}).alvo || "")) || SEM_NOME.test(String((x.rastreio || {}).alvo || "")) || (envio && x.conferido_em && Date.parse(x.conferido_em) < envio) || process.env.TRANSP === "refazer" || process.env.TRANSP === "segregado" || /^h:/.test(process.env.TRANSP || "") || !x.conferido_em || Date.now() - new Date(x.conferido_em).getTime() > 24 * 3600e3).slice(0, limite);   // Brenda 14/12: não pesar o portal → reconfere só 1x por dia (planilha nova reconfere já)
  log(`barrar: ${L.length} notas na planilha sem ação no portal · ${falta.length} para conferir`);
  if (!falta.length) return;
  await R.carregarSenhasDB();
  const M = await import("./multi360.mjs");
  let m360 = null; if (!SEM_360) { try { m360 = await M.entrarMulti360(ctx, log, CRED_EDU()); } catch (e) { log("barrar: não entrei no 360:", String(e.message).slice(0, 100)); } }
  // 14/12: o portal passou a ter reCAPTCHA no login → o robô NÃO tenta mais entrar (não contornamos captcha).
  // Confere só o rastreio e mantém as anotações da última leitura do portal.
  const SEM_PORTAL = true;
  const p = SEM_PORTAL ? null : await entrarPortal(ctx, log, undefined, true); if (p) await abrirBarrar(p, log);
  if (SEM_PORTAL) log("barrar: portal com reCAPTCHA no login → só rastreio (anotações da última leitura do portal)");
  // 28/11: o campo "Filtrar por nota" não respondia (16 erros de locator.fill Timeout): espera o campo, recarrega se preciso e mostra o que tem na tela
  const SEL_FILTRO = "input[placeholder^='Filtrar por nota'], input[placeholder*='nota' i]";
  const campoOk = async () => { const f = p.locator(SEL_FILTRO).first(); await f.waitFor({ state: "visible", timeout: 20000 }).catch(() => {}); return (await f.count()) && (await f.isEditable().catch(() => false)); };
  for (let t = 0; p && t < 3 && !(await campoOk()); t++) {
    const tela = await p.evaluate(() => ({ url: location.pathname, inputs: [...document.querySelectorAll("input")].map((i) => i.placeholder || i.type), dialogs: [...document.querySelectorAll("[role=dialog],[role=alertdialog]")].map((d) => d.innerText.slice(0, 80)) })).catch(() => ({}));
    log(`barrar-portal: campo de busca não apareceu (tentativa ${t + 1}) · tela ${JSON.stringify(tela).replace(/\d/g, "#").slice(0, 300)}`);
    await p.keyboard.press("Escape").catch(() => {}); await p.reload({ timeout: 30000 }).catch(() => {}); await p.waitForTimeout(3000); await abrirBarrar(p, log).catch(() => {});
  }
  if (p && !(await campoOk())) throw new Error("o campo 'Filtrar por nota' do portal não apareceu");
  const cont = {}; const soma = (k) => (cont[k] = (cont[k] || 0) + 1); let autoN = 0;
  for (const x of falta) {
    try {
      let tk = { transp: null, redesp: null };
      if (m360 && x.ticket) { try { tk = await M.lerTranspTicket(m360, x.ticket); } catch (e) { soma("ticket do 360 não abriu"); } }
      // Brenda 04/12 (ticket 101570, série 7): igual à Conferência SSW, o REDESPACHO da base vale primeiro, em todas as séries;
      // depois o redespacho do ticket; só sem redespacho vale a transportadora (de transferência) do ticket
      const bB = await daBase(chamar, x.nf), rdBase = String(bB.rd || "").trim(), temRdBase = !!rdBase && !/^(sem\b|-$|n\/?a$)/i.test(rdBase);
      // sem 360 (08/12): redespacho da base, senão a transportadora da planilha; nenhuma = erro (verificar à mão)
      // Brenda 14/12 (NF 160548-25): pedido "Não informado" → a transportadora vem do portal (o portal é lido antes do rastreio)
      const pt = p ? await lerPortal(p, x.nf, R) : (() => { const o = { ...(x.portal || {}) }; delete o.print; return o; })();
      const tpPed = String(x.transp_pedido || "").trim(), tpPedOk = tpPed && !SEM_NOME.test(tpPed) ? tpPed : null;
      const tpPortal = String((pt || {}).transp || "").replace(/\s+-\s+filial.*$/i, "").trim() || null;
      let alvo = (temRdBase ? rdBase : null) || tk.redesp || tk.transp || (SEM_360 ? tpPedOk || tpPortal : null) || null, semAlvo = null;
      if (SEM_360 && !tpPedOk && tpPortal) soma("transportadora do pedido não informada → a do portal");
      if (temRdBase && rdBase !== (tk.redesp || tk.transp)) soma("redespacho da base no lugar do ticket");
      // Brenda 03/12: mesma regra da Conferência SSW — séries 35/36: DLOG, Zarpelog e TSL só fazem first mile (drop) → o rastreio delas não vale
      // (exceção TSL com entrega no RJ); usa o redespacho da base; sem redespacho = verificar à mão
      const serie = String(x.serie || String(x.nf).split("-")[1] || "").replace(/^0+/, "");
      if (FM_SERIE(serie) && FM.test(alvo || "")) {
        const b = await daBase(chamar, x.nf), nome = (alvo.match(FM) || [""])[0].toUpperCase();
        if (!(nome === "TSL" && String(b.uf || "").trim().toUpperCase() === "RJ")) {
          const rd = [String(b.rd || "").trim(), x.transp_pedido].find((t) => t && !FM.test(t) && !/^(sem\b|-$)/i.test(t)) || "";
          if (rd) { alvo = rd; soma(`${nome} ${serie} → transportadora da entrega`); }
          else { semAlvo = `${nome} na série ${serie} é só first mile (drop) e não há transportadora de entrega na base: verificar à mão.`; alvo = null; soma(`${nome} ${serie} sem redespacho`); }
        }
      }
      let rastreio = alvo ? await rastrear({ ...x, transp_pedido: alvo }, R) : { situacao: null, fonte: null, sem_transp: true, ...(semAlvo ? { sem_alvo: semAlvo } : {}) };
      if (alvo) rastreio = outraTransp(ajustaRaj(await ajustaFm(chamar, rastreio, x, soma), alvo, x, soma), alvo, soma);
      rastreio.alvo = alvo; rastreio.alvo_e_redesp = !!(temRdBase || tk.redesp); rastreio.alvo_fonte = temRdBase ? "redespacho da base" : tk.redesp ? "redespacho do ticket" : tk.transp ? "transportadora do ticket" : "transportadora da planilha"; rastreio.regra = "0412"; rastreio.transp_ticket = tk.transp; rastreio.redesp_ticket = tk.redesp;
      if (!rastreio.transp && alvo && rastreio.fonte && !/^(sem cte|sem nf|sem permissao)$/.test(rastreio.situacao || "")) rastreio.transp = alvo;
      if (p) await p.waitForTimeout(6000);   // Brenda 14/12: "não pese o portal" → uma consulta a cada ~8 s, uma nota por vez
      let print_path = x.print_path, print_rastreio = x.print_rastreio || null;
      if (rastreio.fonte) { try { print_rastreio = await subirArquivo("barrar", `${encodeURIComponent(x.nf)}-rastreio.png`, await printRastreio(ctx, x.nf, rastreio)); } catch (e) { soma("print do rastreio falhou"); } }
      if (pt.print) { try { print_path = await subirArquivo("barrar", `${encodeURIComponent(x.nf)}.png`, pt.print); } catch (e) { soma("print não subiu"); } delete pt.print; }
      const mesma = mesmaTransp(rastreio.alvo || "", pt.transp || x.transp_pedido);   // transportadora do ticket (redespacho, se tiver) × a do portal
      const s = sugerir({ rastreio, portal: pt });
      // regra (Brenda, 18/11): entregue no rastreio o robô aprova sozinho (não barrado · Entregue) e aplica no fim da rodada
      const auto = ENTREGUE_AUTO && s.sugestao === "nao_barrar" && s.opcao === "Entregue" && !x.decisao && (print_rastreio || (s.flogEntregue && print_path));
      // regra (Brenda, 24/11): Dominalog com anotação "Devolução solicitada, pedido segregado." → o robô marca BARRADO sozinho, com o print da anotação no ticket
      // Flog: por enquanto só sugere barrar (a Brenda aprova) até termos exemplos para testar (Brenda, 24/11 15:52)
      // 26/11 (Brenda): Flog com anotação de mercadoria barrada/cancelada/segregada → o robô aprova sozinho (flogAuto); segregado só no rastreio da Flog continua sugestão
      const autoDom = !SO_CONFERIR && s.dominalog && (s.flogAuto || nomeSeg(rastreio, pt) !== "Flog") && !x.decisao && !!(print_path || print_rastreio);
      const desfaz = !SO_CONFERIR && !auto && !autoDom && /^rob/i.test(x.decisao_por || "") && !/Flog/.test(x.decisao_por || "") && !(s.sugestao === x.decisao && (x.decisao === "barrar" || s.opcao === x.decisao_opcao));
      if (desfaz) soma("aprovação automática de entregue desfeita");
      await chamar(`barrar_entrega?nf=eq.${encodeURIComponent(x.nf)}`, "PATCH", { rastreio, portal: pt, ...(desfaz ? { decisao: null, decisao_opcao: null, decisao_motivo: null, decisao_por: null, decisao_em: null } : {}), mesma_transp: mesma, sugestao: s.sugestao, sugestao_opcao: s.opcao, sugestao_motivo: s.motivo, conferido_em: new Date().toISOString(), print_path, print_rastreio,
        ...(auto ? { decisao: "nao_barrar", decisao_opcao: "Entregue", decisao_motivo: s.motivo, decisao_por: s.flogEntregue ? "robô (Flog: mercadoria entregue)" : "robô (entregue automático)", decisao_em: new Date().toISOString() } : {}),
        ...(autoDom ? { decisao: "barrar", decisao_opcao: null, decisao_motivo: s.motivo, decisao_por: s.flogAuto ? "robô (Flog: mercadoria barrada)" : `robô (${nomeSeg(rastreio, pt)}: pedido segregado)`, decisao_em: new Date().toISOString() } : {}) });
      if (auto) { soma("entregue aprovado pelo robô"); autoN++; }
      if (autoDom) { soma("segregado (Dominalog/Flog) aprovado pelo robô"); autoN++; }
      soma(`sugestão ${s.sugestao}`); if (!pt.achou) soma("não está no portal"); if (mesma === false) soma("transportadora diferente");
    } catch (e) { soma("erro"); log("  erro:", String(e.message).split("\n")[0].replace(/\d{4,}/g, "#").slice(0, 120)); }
  }
  log("barrar: " + Object.entries(cont).map(([k, v]) => `${k} ${v}`).join(" · "));
  if (autoN && !SO_CONFERIR) { log(`barrar: aplicando no portal os ${autoN} caso(s) aprovados pelo robô (entregue ou segregado Dominalog/Flog)`); await aplicarBarrar({ chamar, log, ctx, soAuto: true }); }
}

// Aplica no portal só o que alguém da Logística aprovou no painel (decisao preenchida)
export async function aplicarBarrar({ chamar, log, ctx, soTicket = false, soAuto = false, soLink = false }) {
  if (soTicket && SEM_360) { log("barrar-ticket: o Barrar não comenta mais no 360 (Brenda 08/12)."); return; }
  if (soTicket) {
    // notas que já foram clicadas no portal (feito, ou "continua na lista" que a Brenda confirmou que deu certo) e sem prints no ticket
    const L = await chamar("barrar_entrega?select=nf,ticket,decisao,decisao_opcao,decisao_motivo,decisao_por,print_path,print_rastreio,rastreio,portal_status,portal_msg&na_planilha=eq.true&decisao=in.(barrar,nao_barrar)&portal_status=not.is.null&or=(ticket_status.is.null,ticket_status.eq.erro)&limit=100");
    const alvo = L.filter((x) => x.portal_status === "feito" || /continua na lista/i.test(x.portal_msg || ""));
    log(`barrar-ticket: ${alvo.length} nota(s) para pôr os prints no ticket`);
    const { baixarArquivo } = await import("./supa.mjs"); const M = await import("./multi360.mjs"); const m = alvo.length ? await M.entrarMulti360(ctx, log, CRED_EDU()) : null;
    let ok = 0, er = 0;
    for (const x of alvo) {
      try {
        if (x.portal_status !== "feito") await chamar(`barrar_entrega?nf=eq.${encodeURIComponent(x.nf)}`, "PATCH", { portal_status: "feito", portal_msg: x.decisao === "barrar" ? "Marcada como barrada (✓) no portal." : `Marcada como não barrada (✗): ${x.decisao_opcao || OP_NAO_RECEBEU}.` });
        await comentarTicket(x, m, baixarArquivo, M, chamar); ok++;
      } catch (e) { er++; await chamar(`barrar_entrega?nf=eq.${encodeURIComponent(x.nf)}`, "PATCH", { ticket_status: "erro", ticket_msg: String(e.message).split("\n")[0].slice(0, 200), ticket_em: new Date().toISOString() }).catch(() => {}); log("  erro:", String(e.message).split("\n")[0].replace(/\d{4,}/g, "#").slice(0, 120)); }
    }
    log(`barrar-ticket: prints no ticket ${ok} · erro ${er}`); return;
  }
  const L = await chamar("barrar_entrega?select=nf,ticket,decisao,decisao_opcao,decisao_motivo,decisao_por,print_path,print_rastreio,rastreio&na_planilha=eq.true&portal_status=is.null&decisao=in.(barrar,nao_barrar)&limit=500" + (soAuto ? "&decisao_por=like.rob*" : "") + (soLink ? "&decisao_por=like." + encodeURIComponent("Transportadora pelo link*") : ""));
  // 26/11: notas que deram "não está mais na lista" tentam de novo (a busca do portal às vezes demora e a tabela vinha vazia)
  const COLS_AP = "nf,ticket,decisao,decisao_opcao,decisao_motivo,decisao_por,print_path,print_rastreio,rastreio";
  const deNovo = await chamar(`barrar_entrega?select=${COLS_AP}&na_planilha=eq.true&portal_status=eq.erro&or=(${encodeURIComponent('portal_msg.like."Nota não está mais*"')},portal_msg.like.*Timeout*,${encodeURIComponent('portal_msg.like."O portal não respondeu*"')})&decisao=in.(barrar,nao_barrar)&limit=500` + (soAuto ? "&decisao_por=like.rob*" : "") + (soLink ? "&decisao_por=like." + encodeURIComponent("Transportadora pelo link*") : "")).catch(() => []);
  if (deNovo.length) { log(`barrar-portal: ${deNovo.length} nota(s) com "não está na lista" ou tempo esgotado vão ser tentadas de novo`); L.push(...deNovo); }
  // regra (Brenda, 18/11): sozinho o robô só atua em devolução, entregue ou "não recebeu"; o que uma pessoa escolheu e aprovou no painel ele sempre aplica
  // Brenda 03/12: entregue aprovado pelo robô com rastreio de first mile (DLOG/Zarpelog/TSL, séries 35/36) conferido antes da regra → não aplica
  const fmVelho = (x) => { const r = x.rastreio || {}, se = String(x.serie || String(x.nf).split("-")[1] || "").replace(/^0+/, "");
    if (!/^rob/i.test(x.decisao_por || "") || x.decisao_opcao !== "Entregue" || /Flog/.test(x.decisao_por || "")) return false;
    if (FM_SERIE(se) && !r.tsl_rj && [r.transp, r.evento, r.fonte, r.alvo].some((t) => FM.test(String(t || "")))) return true;
    return REGRA_RAJ(r.alvo, se) && !(r.transp && (mesmaTransp(r.transp, r.alvo) || (/rajlog/i.test(r.alvo) && /rajlog/i.test(r.transp)))); };
  // Brenda 04/12: decisão do robô (entregue/segregado) feita antes da regra do redespacho → não aplica; a reconferência refaz
  const velho = (x) => /^rob/i.test(x.decisao_por || "") && !/Flog/.test(x.decisao_por || "") && (x.rastreio || {}).regra !== "0412";
  const pode = (x) => fmVelho(x) || velho(x) ? false : !/^rob/i.test(x.decisao_por || "") ? true : x.decisao === "barrar" ? (PAL_DEVOLUCAO.test(sa((x.rastreio || {}).evento)) || /segregado|barrada/i.test(x.decisao_por || "")) : (x.decisao_opcao || OP_NAO_RECEBEU) === OP_NAO_RECEBEU || (ENTREGUE_ATUA && x.decisao_opcao === "Entregue" && ((x.rastreio || {}).situacao === "entregue" || /Flog: mercadoria entregue/.test(x.decisao_por || "")));
  { const v = L.filter(velho); if (v.length) { log(`barrar-portal: ${v.length} decisão(ões) do robô de antes da regra do redespacho (04/12) ficam para a reconferência`); L.splice(0, L.length, ...L.filter((x) => !velho(x))); } }
  const fora = L.filter((x) => !pode(x)); if (fora.length) log(`barrar-portal: ${fora.length} aprovada(s) fora da regra do robô (ficam para a Brenda)`);
  for (const x of fora) await chamar(`barrar_entrega?nf=eq.${encodeURIComponent(x.nf)}`, "PATCH", { portal_status: null, portal_msg: "O robô não atua neste caso (só devolução, entregue ou \"não recebeu\"): verificar à mão.", portal_em: new Date().toISOString() }).catch(() => {});
  L.splice(0, L.length, ...L.filter(pode));
  log(`barrar-portal: ${L.length} nota(s) aprovadas para o portal`);
  if (!L.length) return;
  const p = await entrarPortal(ctx, log, undefined, true); await abrirBarrar(p, log);   // Brenda 08/12: o portal pode, o 360 não
  // 28/11: o campo "Filtrar por nota" não respondia (16 erros de locator.fill Timeout): espera o campo, recarrega se preciso e mostra o que tem na tela
  const SEL_FILTRO = "input[placeholder^='Filtrar por nota'], input[placeholder*='nota' i]";
  const campoOk = async () => { const f = p.locator(SEL_FILTRO).first(); await f.waitFor({ state: "visible", timeout: 20000 }).catch(() => {}); return (await f.count()) && (await f.isEditable().catch(() => false)); };
  for (let t = 0; t < 3 && !(await campoOk()); t++) {
    const tela = await p.evaluate(() => ({ url: location.pathname, inputs: [...document.querySelectorAll("input")].map((i) => i.placeholder || i.type), dialogs: [...document.querySelectorAll("[role=dialog],[role=alertdialog]")].map((d) => d.innerText.slice(0, 80)) })).catch(() => ({}));
    log(`barrar-portal: campo de busca não apareceu (tentativa ${t + 1}) · tela ${JSON.stringify(tela).replace(/\d/g, "#").slice(0, 300)}`);
    await p.keyboard.press("Escape").catch(() => {}); await p.reload({ timeout: 30000 }).catch(() => {}); await p.waitForTimeout(3000); await abrirBarrar(p, log).catch(() => {});
  }
  if (!(await campoOk())) throw new Error("o campo 'Filtrar por nota' do portal não apareceu");
  const cont = {}; const soma = (k) => (cont[k] = (cont[k] || 0) + 1);
  const { baixarArquivo } = await import("./supa.mjs");
  const M = await import("./multi360.mjs"); let m360 = null;
  const comentar = async (x) => { if (!m360) m360 = await M.entrarMulti360(ctx2, log, CRED_EDU()); return comentarTicket(x, m360, baixarArquivo, M, chamar); };
  const ctx2 = ctx;
  const paraComentar = [];
  const grava = (nf, st, msg) => chamar(`barrar_entrega?nf=eq.${encodeURIComponent(nf)}`, "PATCH", { portal_status: st, portal_msg: msg, portal_em: new Date().toISOString() });
  for (const x of L) {
    try {
      const filtro = p.locator(SEL_FILTRO).first();
      // espera a tabela mostrar a nota (até ~15 s, digitando de novo na metade): antes eram 2,2 s fixos e a busca às vezes ainda não tinha voltado
      const linhas = p.locator("table tbody tr"); let alvo = null;
      const procura = async () => { for (let i = 0; i < await linhas.count(); i++) { const t = ((await linhas.nth(i).locator("td").first().textContent().catch(() => "")) || "").replace(/\s+/g, ""); if (t === x.nf.replace(/\s+/g, "")) return linhas.nth(i); } return null; };
      for (let tent = 0; tent < 2 && !alvo; tent++) {
        await filtro.fill(""); await p.waitForTimeout(400); await filtro.fill(x.nf);
        for (let w = 0; w < 15 && !alvo; w++) { await p.waitForTimeout(500); alvo = await procura(); }
      }
      if (!alvo) { await grava(x.nf, "erro", "Nota não está mais na lista Barrar Entrega do portal."); soma("não está na lista"); continue; }
      const bts = alvo.locator("td").last().locator("button");
      if (x.decisao === "barrar") {
        await bts.nth(1).click(); await p.waitForTimeout(1500);   // ✓ verde
        const d = p.locator("[role=dialog]").last();
        if (await d.count() && await d.isVisible().catch(() => false)) {   // se o portal pedir confirmação
          const forma = (await d.innerText()).replace(/\d/g, "#").replace(/\s+/g, " ").slice(0, 160); log("  ✓ abriu janela:", forma);
          const ok = d.getByRole("button", { name: /confirmar|salvar|sim|barrar/i }).first();
          if (await ok.count()) { await ok.click(); await p.waitForTimeout(1500); } else { await p.keyboard.press("Escape"); throw new Error("O ✓ abriu uma janela sem botão de confirmar."); }
        }
      } else {
        await bts.nth(0).click(); const d = p.locator("[role=dialog]").last(); await d.waitFor({ timeout: 10000 });   // ✗ vermelho
        await d.locator("[role=combobox]").first().click(); await p.waitForTimeout(600);
        await p.getByRole("option", { name: x.decisao_opcao || OP_NAO_RECEBEU, exact: true }).click(); await p.waitForTimeout(400);
        await d.locator("textarea").first().fill(String(x.decisao_motivo || "").replace(/\s*\bClose\s*$/i, "").slice(0, 500));
        await d.getByRole("button", { name: /salvar/i }).click(); await p.waitForTimeout(2000);
      }
      // conferência: a nota sai da lista Barrar Entrega
      await filtro.fill(""); await filtro.fill(x.nf); await p.waitForTimeout(2200);
      let ainda = false; const l2 = p.locator("table tbody tr");
      for (let i = 0; i < await l2.count(); i++) if (((await l2.nth(i).locator("td").first().textContent().catch(() => "")) || "").trim() === x.nf) {
        // a nota pode ficar na lista com a coluna "Barrado?" preenchida: se os botões ✓/✗ sumiram, o portal registrou
        const ult = l2.nth(i).locator("td").last();
        const nb = await ult.locator("button").count(), tx = ((await ult.innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim().slice(0, 40);
        const desab = await ult.locator("button:disabled").count();
        log("  depois do clique: coluna Barrado? =", JSON.stringify(tx.replace(/\d/g, "#")), "· botões", nb, "· desabilitados", desab);
        // a Brenda confirmou (18/11) que o portal registra mesmo com a nota ainda na lista: não conta como erro
      }
      if (ainda) { await grava(x.nf, "erro", "Cliquei, mas a nota continua na lista Barrar Entrega."); soma("continua na lista"); }
      else {
        await grava(x.nf, "feito", x.decisao === "barrar" ? "Marcada como barrada (✓) no portal." : `Marcada como não barrada (✗): ${x.decisao_opcao || OP_NAO_RECEBEU}.`); soma(`feito ${x.decisao}`);
        paraComentar.push(x);   // prints no ticket só DEPOIS de terminar o portal (26/11: o login do Multi360 no meio atrapalhava a busca do portal)
      }
    } catch (e) { soma("erro"); const m0 = String(e.message).split("\n")[0];
      log("  erro:", m0.replace(/\d{4,}/g, "#").slice(0, 120));
      await grava(x.nf, "erro", /Timeout/i.test(m0) ? "O portal não respondeu (tempo esgotado): tento de novo na próxima rodada." : m0.slice(0, 200)).catch(() => {}); await p.keyboard.press("Escape").catch(() => {});
      if (/Timeout/i.test(m0)) { await p.reload({ timeout: 30000 }).catch(() => {}); await p.waitForTimeout(3000); await abrirBarrar(p, log).catch(() => {}); } }
  }
  if (!SEM_360) for (const x of paraComentar)
    await comentar(x).then(() => soma("prints no ticket")).catch(async (e) => { soma("prints no ticket: erro"); await chamar(`barrar_entrega?nf=eq.${encodeURIComponent(x.nf)}`, "PATCH", { ticket_status: "erro", ticket_msg: String(e.message).split("\n")[0].slice(0, 200), ticket_em: new Date().toISOString() }).catch(() => {}); });
  log("barrar-portal: " + Object.entries(cont).map(([k, v]) => `${k} ${v}`).join(" · "));
}

// diagnóstico do ticket no Multi360 (login da Brenda): abre 1 ticket da lista, olha a tela e cancela
export async function diagBarrar3({ chamar, ctx, log }) {
  const [x] = await chamar("barrar_entrega?select=ticket&na_planilha=eq.true&ticket=not.is.null&order=ticket_criado.asc&limit=1");
  if (!x) { log("diag-barrar 3: nenhuma nota com ticket (envie a planilha no painel)"); return; }
  const M = await import("./multi360.mjs");
  const cred = CRED_EDU();   // Brenda 28/11: usuário do Eduardo
  const p = await M.entrarMulti360(ctx, log, cred);
  await M.diagComentario(p, x.ticket, log);
}

async function comentarTicket(x, m360, baixarArquivo, M, chamar) {
  if (!x.ticket) throw new Error("sem ticket");
  const arquivos = [];
  if (x.print_rastreio) arquivos.push({ name: `rastreio-${x.nf}.png`, mimeType: "image/png", buffer: await baixarArquivo("barrar", x.print_rastreio) });
  if (x.print_path) arquivos.push({ name: `anotacao-${x.nf}.png`, mimeType: "image/png", buffer: await baixarArquivo("barrar", x.print_path) });
  const peloLink = /^Transportadora pelo link/i.test(x.decisao_por || "");
  if (!arquivos.length && !peloLink) throw new Error("sem print para anexar");
  const r = x.rastreio || {};
  // Brenda 28/11: no ticket só o motivo, curto (ex.: "Recusa não pode receber mercadoria"), sem NF nem "prints em anexo"
  const curto = (t) => { let v = String(t || "").replace(/^\s*(motivo|rastreio)[^:]*:\s*/i, "").replace(/^\s*(recebedor|destinat[aá]rio)\s+/i, "").replace(/\s*\/\s*/g, " ").replace(/\bnao\b/gi, "não").replace(/\s+/g, " ").replace(/[.\s]+$/, "").trim().slice(0, 120);
    v = v.toLowerCase(); return v ? v[0].toUpperCase() + v.slice(1) : ""; };
  const texto = peloLink ? "Transportadora confirmou pelo link que segurou a mercadoria (barrar entrega)"
    : x.decisao === "barrar" && /^rob.*(segregado|barrada)/i.test(x.decisao_por || "")
    ? curto(x.decisao_motivo) || "Pedido segregado"
    : x.decisao === "barrar"
    ? curto(r.evento) || "Devolução"
    : curto(x.decisao_motivo) || curto(x.decisao_opcao || OP_NAO_RECEBEU);
  await M.comentarioInterno(m360, x.ticket, texto, arquivos);
  await chamar(`barrar_entrega?nf=eq.${encodeURIComponent(x.nf)}`, "PATCH", { ticket_status: "feito", ticket_msg: arquivos.length ? `Comentário interno com ${arquivos.length} print(s).` : "Comentário interno (confirmado pela transportadora no link).", ticket_em: new Date().toISOString() });
}
