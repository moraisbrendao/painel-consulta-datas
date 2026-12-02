// Reposição: itens/volumes de cada ticket com nova NF (pedido da Brenda, 18/11/2026).
// Pós-entrega: Multi360 > ticket > Eventos > quadro "Reposição" (código do volume, qtd, Parcial/Total, Antes/Depois da entrega).
// Pré-entrega: PDF da nota anexado no chat do ticket (volumes "NNNNN.NNNN - DESCRIÇÃO" e razão social do destinatário:
// se for uma transportadora, a reposição saiu com cobrança para ela).
// Registro público: nunca nome, CPF, endereço ou o PDF. Só contagens e "sim/não".
import { entrarMulti360 } from "./multi360.mjs";

const BASE = (process.env.MULTI360_URL || "https://appv2.360multi.com").replace(/\/$/, "");
export const RE_VOL = /(\d{5}\.\d{4})\s*[-–]\s*([^\n]{3,120})/g;

export async function abrir(p, ticket) {
  await p.goto(`${BASE}/tickets/${encodeURIComponent(ticket)}`, { waitUntil: "domcontentloaded" });
  await p.getByRole("button", { name: /executar a[cç][aã]o no ticket/i }).first().waitFor({ timeout: 60000 });
  await p.waitForTimeout(1500);
}

// quadro "Reposição" da aba Eventos
export async function lerEventos(p) {
  const bt = p.getByText(/^\s*Eventos\s*$/).first();
  if (!(await bt.count())) return { erro: "sem botão Eventos" };
  await bt.click(); await p.waitForTimeout(2500);
  return p.evaluate(() => {
    const vis = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
    const tits = [...document.querySelectorAll("body *")].filter((e) => vis(e) && e.children.length === 0 && /^\s*Reposi[cç][aã]o\s*$/i.test(e.textContent || ""));
    const cards = [];
    for (const t of tits) {
      let d = t; for (let i = 0; i < 10 && d && !/\d{5}\.\d{4}/.test(d.innerText || ""); i++) d = d.parentElement;
      if (!d || !/\d{5}\.\d{4}/.test(d.innerText || "")) { d = t; for (let i = 0; i < 6 && d && !/volume/i.test(d.innerText || ""); i++) d = d.parentElement; }
      if (!d) continue;
      const txt = d.innerText || "";
      const codigos = [...txt.matchAll(/\b(\d{5}\.\d{4})\b/g)].map((m) => m[1]);
      cards.push({ volumes: (txt.match(/(\d+)\s*Volumes?/i) || [])[1] || null, parcial: /parcial/i.test(txt) ? "Parcial" : /total/i.test(txt) ? "Total" : null,
        quando: (txt.match(/(antes|depois|ap[oó]s)\s+da\s+entrega/i) || [])[0] || null, codigos,
        forma: txt.replace(/\d/g, "#").replace(/\s+/g, " ").slice(0, 160) });
    }
    return { cards, titulos: tits.length };
  });
}

// estrutura (mascarada) de onde podem estar os anexos e o código do volume
export async function sondar(p) {
  return p.evaluate(() => {
    const m = (x) => String(x || "").replace(/\d/g, "#").replace(/\s+/g, " ").trim().slice(0, 60);
    const cand = [...document.querySelectorAll("button,a,[role=button],[title],[aria-label],[download]")]
      .filter((e) => /anexo|baixar|download|pdf|arquivo|attach/i.test([e.getAttribute("aria-label"), e.getAttribute("title"), e.getAttribute("href"), e.textContent].join(" ")));
    const abas = [...document.querySelectorAll("button,[role=tab],a")].map((e) => (e.textContent || "").trim()).filter((t) => t && t.length < 25 && !/\d{3}/.test(t));
    return { anexos: cand.slice(0, 15).map((e) => `${e.tagName}|aria=${m(e.getAttribute("aria-label"))}|title=${m(e.getAttribute("title"))}|txt=${m(e.textContent)}|href=${/\.pdf/i.test(e.getAttribute("href") || "") ? "pdf" : e.getAttribute("href") ? "sim" : ""}`),
      abas: [...new Set(abas)].slice(0, 40), codigosNaPagina: (document.body.innerText.match(/\b\d{5}\.\d{4}\b/g) || []).length };
  });
}

// PDFs anexados no chat: baixa cada um (só na memória) e devolve o texto
export async function lerPdfs(p, max = 3) {
  // os anexos do chat são links <a href="...pdf">Baixar anexo</a>: baixa pelo próprio navegador logado (só na memória)
  const hrefs = await p.evaluate(() => [...document.querySelectorAll("a[href]")]
    .filter((a) => /\.pdf(\?|#|$)/i.test(a.getAttribute("href") || "") || /baixar anexo/i.test(a.textContent || ""))
    .map((a) => a.href));
  const out = [];
  for (const h of [...new Set(hrefs)].reverse()) {   // do mais novo para o mais velho
    if (out.length >= max) break;
    try {
      const r = await p.context().request.get(h, { timeout: 30000 });
      if (!r.ok()) continue;
      const buf = await r.body();
      if (buf.slice(0, 4).toString() !== "%PDF") continue;
      out.push(await textoPdf(buf));
    } catch (_) { /* anexo que não baixou: segue */ }
  }
  return { anexos: hrefs.length, pdfs: out };
}

export async function textoPdf(buf) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: true, isEvalSupported: false }).promise;
  const itens = []; let txt = "";
  for (let i = 1; i <= doc.numPages; i++) {
    const pg = await doc.getPage(i); const c = await pg.getTextContent();
    const its = c.items.filter((it) => (it.str || "").trim()).map((it) => ({ s: it.str.trim(), x: it.transform[4], y: it.transform[5], w: it.width || 0, p: i }));
    itens.push(...its);
    // linhas na ordem de leitura: de cima para baixo, da esquerda para a direita
    its.sort((a, b) => b.y - a.y || a.x - b.x);
    let lin = [], y = null;
    const fecha = () => { if (lin.length) txt += lin.sort((a, b) => a.x - b.x).map((t) => t.s).join(" ") + "\n"; lin = []; };
    for (const it of its) { if (y !== null && Math.abs(it.y - y) > 2.5) fecha(); lin.push(it); y = it.y; }
    fecha();
  }
  return { txt, itens };
}

// valor logo abaixo de um rótulo da DANFE (mesma coluna)
function abaixo(itens, rot) {
  const v = itens.filter((t) => t.p === rot.p && t.y < rot.y - 1 && t.y > rot.y - 16 && t.x > rot.x - 8 && t.x < rot.x + 260 && t !== rot);
  v.sort((a, b) => b.y - a.y || Math.abs(a.x - rot.x) - Math.abs(b.x - rot.x));
  return v[0] || null;
}

// do texto da DANFE: volumes (código + descrição), quantidade de volumes e a razão social do destinatário (só para comparar)
export function lerDanfe({ txt, itens }) {
  const vols = [...txt.matchAll(RE_VOL)].map((m) => ({ codigo: m[1], descricao: m[2].replace(/\s+/g, " ").trim() }));
  const codigos = [...new Set(txt.match(/\b\d{5}\.\d{4}\b/g) || [])];
  // bloco DESTINATÁRIO / REMETENTE: rótulos "NOME / RAZÃO SOCIAL" e "CNPJ / CPF" logo abaixo do título
  const tit = itens.find((t) => /DESTINAT[AÁ]RIO\s*\/\s*REMETENTE/i.test(t.s));
  const perto = (re) => tit ? itens.filter((t) => t.p === tit.p && re.test(t.s) && t.y <= tit.y + 2 && t.y > tit.y - 40).sort((a, b) => b.y - a.y)[0] : null;
  const rNome = perto(/^NOME\s*\/?\s*RAZ/i), rDoc = perto(/^CNPJ\s*\/\s*CPF/i);
  const vNome = rNome ? abaixo(itens, rNome) : null, vDoc = rDoc ? abaixo(itens, rDoc) : null;
  const dtxt = vDoc ? vDoc.s : "";
  const doc = /\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}/.test(dtxt) ? "cnpj" : /\d{3}\.?\d{3}\.?\d{3}-?\d{2}/.test(dtxt) ? "cpf" : null;
  const cnpj = doc === "cnpj" ? dtxt.replace(/\D/g, "").slice(0, 14) : null;
  const qVol = itens.find((t) => /^QUANTIDADE$/i.test(t.s)); const vq = qVol ? abaixo(itens, qVol) : null;
  return { vols, codigos, qtd: vq && /^\d+$/.test(vq.s) ? vq.s : null, doc, cnpj, razao: vNome ? vNome.s : "",
    achou: { titulo: !!tit, rotNome: !!rNome, rotDoc: !!rDoc } };
}

const semAc = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
// transportadora pela razão social: chave de busca / apelido / nome cadastrados em Alterar pedidos › TP divergente
export function qualTransp(razao, apelidos) {
  const r = semAc(razao); if (!r) return null;
  for (const a of apelidos) for (const k of [a.chave, a.apelido]) { const kk = semAc(k); if (kk.length >= 4 && r.includes(kk)) return a.apelido || a.chave; }
  return /TRANSP|LOGIST|CARGAS|EXPRESS/.test(r) ? "?" : null;
}

export async function diagRepo({ chamar, log, ctx }) {
  const APEL = await chamar("apelidos_transp?select=apelido,chave").catch(() => []);
  // fila pela tabela de acompanhamento (mais atual); nova NF pelo detalhamento
  const T = await chamar("reposicoes_tk?select=ticket,tipo,fila,status&fila=ilike.*aguardando*entrega*&limit=1000");
  const ids = T.map((x) => `"${x.ticket}"`).join(",");
  const A = ids ? await chamar(`repo_atual?select=ticket,nfs_novas&nfs_novas=not.is.null&ticket=in.(${encodeURIComponent(ids)})`) : [];
  const comNf = new Set(A.map((x) => String(x.ticket)));
  const L = T.filter((x) => comNf.has(String(x.ticket)) && !/^(RESOLVID|ENCERRAD|FINALIZAD)/i.test((x.status || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")));
  const sem = (t) => (t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  const pos = L.find((x) => /pos/i.test(sem(x.tipo)));
  const pre = L.find((x) => /^reposicao$/i.test(sem(x.tipo)));
  log(`diag-repo: ${T.length} tickets em Aguardando entrega · ${L.length} com nova NF e em aberto · pós ${pos ? "achei" : "não"} · pré ${pre ? "achei" : "não"}`);
  const p = await entrarMulti360(ctx, log);
  for (const [rot, x] of [["PÓS", pos], ["PRÉ", pre]]) {
    if (!x) continue;
    try {
      await abrir(p, x.ticket);
      const ev = await lerEventos(p);
      const so2 = await sondar(p); log(`${rot}: depois de Eventos, códigos NNNNN.NNNN na página=${so2.codigosNaPagina}`);
      log(`${rot}: Eventos → quadros Reposição: ${ev.titulos ?? 0} · ` + (ev.cards || []).map((c) => `volumes=${c.volumes} ${c.parcial || "?"} ${c.quando || "?"} códigos=${c.codigos.length} forma="${c.forma}"`).join(" | ") + (ev.erro ? " · " + ev.erro : ""));
      await abrir(p, x.ticket);
      const so = await sondar(p);
      log(`${rot}: códigos NNNNN.NNNN na página=${so.codigosNaPagina} · abas/botões: ${so.abas.join(" / ")}`);
      so.anexos.forEach((a) => log(`  anexo? ${a}`));
      const an = await lerPdfs(p);
      log(`${rot}: anexos=${an.anexos} · PDFs lidos=${an.pdfs.length}`);
      an.pdfs.forEach((t, i) => { const d = lerDanfe(t);
        log(`  PDF ${i + 1}: ${t.txt.length} letras · rótulos ${JSON.stringify(d.achou)} · códigos ${d.codigos.length} · razão (forma)="${d.razao.replace(/\d/g, "#").replace(/[A-Za-zÀ-ÿ]+/g, (w) => /^(LTDA|EIRELI|ME|SA|S\/A|TRANSPORTES?|LOG[IÍ]STICA|LOG|CARGAS|EXPRESS|E)$/i.test(w) ? w : "w")}" · volumes com código=${d.vols.length} · qtd volumes=${d.qtd ?? "?"} · doc destinatário=${d.doc || "?"} · razão social achada=${d.razao ? "sim" : "não"} · transportadora=${(() => { const q = qualTransp(d.razao, APEL); return q === null ? "não" : q === "?" ? "parece, sem cadastro" : q; })()} · parece empresa=${/LTDA|EIRELI|S\.?A\.?\b|TRANSP|LOG[IÍ]ST/i.test(d.razao) ? "sim" : "não"}`); });
      if (an.pdfs[0]) {   // forma das linhas: números viram #, palavras que não são rótulos da DANFE viram "w" (nenhum dado de cliente)
        const ROT = /^(DANFE|DOCUMENTO|AUXILIAR|NOTA|FISCAL|ELETR[OÔ]NICA|DESTINAT[AÁ]RIO|REMETENTE|NOME|RAZ[AÃ]O|SOCIAL|CNPJ|CPF|ENDERE[CÇ]O|BAIRRO|CEP|MUNIC[IÍ]PIO|UF|FONE|FAX|INSCRI[CÇ][AÃ]O|ESTADUAL|DATA|EMISS[AÃ]O|SA[IÍ]DA|ENTRADA|HORA|TRANSPORTADOR|VOLUMES?|TRANSPORTADOS|QUANTIDADE|ESP[EÉ]CIE|MARCA|NUMERA[CÇ][AÃ]O|PESO|BRUTO|L[IÍ]QUIDO|DADOS|PRODUTOS?|SERVI[CÇ]OS?|C[OÓ]DIGO|DESCRI[CÇ][AÃ]O|NCM|SH|CST|CFOP|UNID|QUANT|VALOR|UNIT|TOTAL|DESC|BC|ICMS|IPI|AL[IÍ]Q|ADICIONAIS|INFORMA[CÇ][OÕ]ES|COMPLEMENTARES|FRETE|CONTA|S[EÉ]RIE|FOLHA|CHAVE|ACESSO|PROTOCOLO|AUTORIZA[CÇ][AÃ]O|NATUREZA|OPERA[CÇ][AÃ]O|DE|DA|DO|POR|E|VOL|ANTT|PLACA|VE[IÍ]CULO|C[AÁ]LCULO|IMPOSTO|BASE|FATURA|DUPLICATA|RECEBEMOS|IDENTIFICA[CÇ][AÃ]O|ASSINATURA|RECEBEDOR)$/i;
        an.pdfs[0].txt.split("\n").slice(0, 90).forEach((l, k) => { const f = l.replace(/\d/g, "#").replace(/[A-Za-zÀ-ÿ]+/g, (w) => ROT.test(w) ? w : "w").replace(/\s+/g, " ").trim(); if (f) log(`  L${k}: ${f.slice(0, 140)}`); });
      }
    } catch (e) { log(`${rot}: erro ${String(e.message).split("\n")[0].slice(0, 120)}`); }
  }
}

// modo "repo-itens": lê os tickets de reposição em Aguardando entrega que ainda não foram lidos (só contagens no log)
export async function rodarRepo({ chamar, log, ctx, limite = 80 }) {
  const sem = (t) => (t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
  const APEL = await chamar("apelidos_transp?select=apelido,chave").catch(() => []);
  // todos os tickets de reposição (pré e pós): Eventos dá Parcial/Total em qualquer fila;
  // o PDF da nota (cobrança) só no pré-entrega quando chega em Aguardando entrega com nova NF
  const T = [];
  for (let de = 0; ; de += 1000) { const P = await chamar(`reposicoes_tk?select=ticket,tipo,fila,status&order=ticket&limit=1000&offset=${de}`); T.push(...P); if (P.length < 1000) break; }
  const L0 = T.filter((x) => /pos/i.test(sem(x.tipo)) || /^reposicao$/i.test(sem(x.tipo)));
  const ehAE = (x) => /aguardando\s*entrega/i.test(sem(x.fila)) && !/^(RESOLVID|ENCERRAD|FINALIZAD)/i.test(sem(x.status).toUpperCase());
  const AE = L0.filter(ehAE), comNf = new Set();
  for (let i = 0; i < AE.length; i += 150) {
    const ids = AE.slice(i, i + 150).map((x) => `"${x.ticket}"`).join(",");
    (await chamar(`repo_atual?select=ticket&nfs_novas=not.is.null&ticket=in.(${encodeURIComponent(ids)})`)).forEach((x) => comNf.add(String(x.ticket)));
  }
  const lidos = new Map(); for (let de = 0; ; de += 1000) { const P = await chamar(`repo_itens_tk?select=ticket,eventos_ok,pdf_ok,lido_em&order=ticket&limit=1000&offset=${de}`); P.forEach((x) => lidos.set(String(x.ticket), x)); if (P.length < 1000) break; }
  const pre = (x) => /^reposicao$/i.test(sem(x.tipo));
  const querPdf = (x) => pre(x) && ehAE(x) && comNf.has(String(x.ticket));
  const velho = (l) => Date.now() - new Date(l.lido_em).getTime() > 20 * 3600e3;   // falhou: tenta de novo no dia seguinte
  const falta = L0.filter((x) => {
    const l = lidos.get(String(x.ticket)); if (!l) return true;
    if (!l.eventos_ok) return velho(l);
    if (querPdf(x) && !l.pdf_ok) return l.pdf_ok === null || velho(l);   // chegou agora em Aguardando entrega: lê a nota
    return false;
  }).sort((a, b) => Number(querPdf(b)) - Number(querPdf(a)));   // primeiro os que precisam da nota
  log(`repo-itens: ${L0.length} reposições (pré e pós) · ${AE.length} em Aguardando entrega · ${comNf.size} com nova NF · ${falta.length} para ler (limite ${limite})`);
  if (!falta.length) return;
  const p = await entrarMulti360(ctx, log);
  const cont = { lidos: 0, eventos: 0, pdf: 0, cobrado: 0, cpf: 0, erro: 0 };
  for (const x of falta.slice(0, limite)) {
    const reg = { ticket: String(x.ticket), lido_em: new Date().toISOString(), fila: x.fila, eventos_ok: false, volumes: null, parcial: null, quando: null, pdf_ok: null, dest_doc: null, cobrado_transp: null, erro: null };
    let cods = [];
    try {
      await p.goto("about:blank"); await abrir(p, x.ticket);
      const ev = await lerEventos(p);
      const c = (ev.cards || [])[0];
      if (c) { reg.eventos_ok = true; reg.volumes = c.volumes ? Number(c.volumes) : null; reg.parcial = c.parcial; reg.quando = c.quando; cods = [...new Set(ev.cards.flatMap((k) => k.codigos))].map((codigo) => ({ codigo, fonte: "eventos" })); cont.eventos++; }
      if (querPdf(x)) {
        await p.goto("about:blank"); await abrir(p, x.ticket);
        const an = await lerPdfs(p);
        const ds = an.pdfs.map(lerDanfe).filter((d) => d.achou.titulo && d.doc);
        const d = ds.find((k) => k.codigos.some((cc) => cods.some((o) => o.codigo === cc))) || ds[0];
        reg.pdf_ok = !!d;
        if (d) {
          cont.pdf++; reg.dest_doc = d.doc;
          if (d.doc === "cpf") cont.cpf++;
          else { const q = qualTransp(d.razao, APEL); if (q) { reg.cobrado_transp = q === "?" ? d.razao.replace(/\s+/g, " ").trim().slice(0, 80) : q; cont.cobrado++; } }
          if (!cods.length) cods = d.codigos.map((codigo) => ({ codigo, fonte: "pdf" }));
        }
      }
    } catch (e) { reg.erro = String(e.message).split("\n")[0].slice(0, 120); cont.erro++; }
    try {
      await chamar(`repo_itens_tk?ticket=eq.${encodeURIComponent(reg.ticket)}`, "DELETE");
      await chamar("repo_itens_tk", "POST", reg);
      await chamar(`repo_itens?ticket=eq.${encodeURIComponent(reg.ticket)}`, "DELETE");
      if (cods.length) await chamar("repo_itens", "POST", cods.map((k) => ({ ticket: reg.ticket, ...k })));
    } catch (e) { log("gravar: " + String(e.message).split("\n")[0].slice(0, 120)); cont.erro++; }
    cont.lidos++;
  }
  log(`repo-itens: lidos ${cont.lidos} · com quadro Reposição ${cont.eventos} · PDF da nota lido ${cont.pdf} · cobrados da transportadora ${cont.cobrado} · CPF (sem cobrança) ${cont.cpf} · erros ${cont.erro}`);
}

// diagnóstico: tickets (por hash do número no input) com "Nota não lida": anexos, PDFs baixados e o que achou em cada um (só sim/não e contagens)
export async function diagRepo2({ chamar, log, ctx, hashes }) {
  const { createHash } = await import("node:crypto"); const hs = new Set(hashes);
  const T = []; for (let de = 0; ; de += 1000) { const P = await chamar(`reposicoes_tk?select=ticket,tipo,fila&order=ticket&limit=1000&offset=${de}`); P.forEach((x) => { if (hs.has(createHash("sha256").update(String(x.ticket)).digest("hex").slice(0, 16))) T.push(x); }); if (P.length < 1000) break; }
  log("achei", T.length, "de", hs.size);
  const sem = (t) => (t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  for (const x of T) { const a = await chamar(`repo_atual?select=ticket,nfs_novas&ticket=eq.${encodeURIComponent(x.ticket)}`).catch((e) => "erro " + e.message.slice(0, 60));
    const s2 = await chamar(`reposicoes_tk?select=status,tipo&ticket=eq.${encodeURIComponent(x.ticket)}`).catch(() => []);
    log(`   tipo pre=${/^reposicao$/i.test(sem(x.tipo))} (${sem(x.tipo).replace(/[a-z]/gi, "x").length} letras) · status=${(s2[0] || {}).status} · repo_atual: ${Array.isArray(a) ? a.length + " linha(s), nova NF " + (a[0] && a[0].nfs_novas ? "sim" : "não") + " · tipo ticket " + typeof (a[0] || {}).ticket : a}`); }
  { // simula a escolha do rodarRepo
    const TT = []; for (let de = 0; ; de += 1000) { const P = await chamar(`reposicoes_tk?select=ticket,tipo,fila,status&order=ticket&limit=1000&offset=${de}`); TT.push(...P); if (P.length < 1000) break; }
    const L0 = TT.filter((x) => /pos/i.test(sem(x.tipo)) || /^reposicao$/i.test(sem(x.tipo)));
    const ehAE = (x) => /aguardando\s*entrega/i.test(sem(x.fila)) && !/^(RESOLVID|ENCERRAD|FINALIZAD)/i.test(sem(x.status).toUpperCase());
    const AE = L0.filter(ehAE), comNf = new Set();
    for (let i = 0; i < AE.length; i += 150) { const ids = AE.slice(i, i + 150).map((x) => `"${x.ticket}"`).join(","); (await chamar(`repo_atual?select=ticket&nfs_novas=not.is.null&ticket=in.(${encodeURIComponent(ids)})`)).forEach((x) => comNf.add(String(x.ticket))); }
    const lidos = new Map(); for (let de = 0; ; de += 1000) { const P = await chamar(`repo_itens_tk?select=ticket,eventos_ok,pdf_ok,lido_em&order=ticket&limit=1000&offset=${de}`); P.forEach((x) => lidos.set(String(x.ticket), x)); if (P.length < 1000) break; }
    const querPdf = (x) => /^reposicao$/i.test(sem(x.tipo)) && ehAE(x) && comNf.has(String(x.ticket));
    const velho = (l) => Date.now() - new Date(l.lido_em).getTime() > 20 * 3600e3;
    const falta = L0.filter((x) => { const l = lidos.get(String(x.ticket)); if (!l) return true; if (!l.eventos_ok) return velho(l); if (querPdf(x) && !l.pdf_ok) return l.pdf_ok === null || velho(l); return false; }).sort((a, b) => Number(querPdf(b)) - Number(querPdf(a)));
    log(`simulação: L0 ${L0.length} · AE ${AE.length} · comNf ${comNf.size} · lidos ${lidos.size} · falta ${falta.length} · querPdf na fila ${falta.filter(querPdf).length}`);
    for (const x of T) { const l = lidos.get(String(x.ticket)); log(`   alvo: em L0 ${L0.some((y) => y.ticket === x.ticket)} · AE ${ehAE(x)} · comNf ${comNf.has(String(x.ticket))} · querPdf ${querPdf(x)} · lido ${!!l} pdf_ok ${l && l.pdf_ok} · posição na fila ${falta.findIndex((y) => y.ticket === x.ticket)}`); }
  }
  if (process.env.SO_DADOS) return;
  const p = await entrarMulti360(ctx, log);
  for (const [i, x] of T.entries()) {
    const it = (await chamar(`repo_itens_tk?select=eventos_ok,pdf_ok,dest_doc,erro,lido_em&ticket=eq.${encodeURIComponent(x.ticket)}`).catch(() => []))[0] || {};
    log(`[${i + 1}] fila ${x.fila} · gravado: pdf_ok=${it.pdf_ok} eventos_ok=${it.eventos_ok} doc=${it.dest_doc} lido ${String(it.lido_em || "").slice(0, 16)} erro=${(it.erro || "").replace(/\d{4,}/g, "#")}`);
    try {
      await abrir(p, x.ticket);
      const an = await lerPdfs(p, 8);
      log(`   anexos ${an.anexos} · PDFs lidos ${an.pdfs.length}`);
      an.pdfs.forEach((pd, j) => { const d = lerDanfe(pd); log(`   pdf ${j + 1}: ${pd.txt.length} letras · DANFE ${/DANFE/i.test(pd.txt) ? "sim" : "não"} · título dest ${d.achou.titulo} · rot nome ${d.achou.rotNome} · rot doc ${d.achou.rotDoc} · doc ${d.doc} · volumes ${d.codigos.length}`); });
      const outros = await p.evaluate(() => [...document.querySelectorAll("a[href]")].map((a) => (a.getAttribute("href") || "").split("?")[0].split(".").pop().toLowerCase()).filter((e) => /^(pdf|xml|jpg|jpeg|png|zip)$/.test(e)));
      log(`   links com extensão: ${JSON.stringify(outros.reduce((o, e) => ((o[e] = (o[e] || 0) + 1), o), {}))}`);
    } catch (e) { log("   erro:", String(e.message).split("\n")[0].slice(0, 100)); }
  }
}

// SLA do ticket (quadro "Situação do Ticket" › "Ticket SLA" + balão "Detalhes do SLA" no ?): pedido da Brenda 24/11
const dataBR = (t) => { const m = String(t || "").match(/(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?/); return m ? `${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:${m[6] || "00"}-03:00` : null; };
export async function lerSla(p) {
  const rot = p.getByText(/^\s*Ticket SLA:?\s*$/i).first();
  if (!(await rot.count())) return { erro: "sem Ticket SLA" };
  const info = await rot.evaluate((el) => {
    let d = el; for (let i = 0; i < 4 && d && !/Ticket SLA:?[\s\S]*\S/i.test((d.innerText || "").replace(/Ticket SLA:?/i, "").trim() ? d.innerText : ""); i++) d = d.parentElement;
    const box = d || el.parentElement; const t = (box.innerText || "").replace(/\s+/g, " ");
    const sit = (t.match(/Ticket SLA:?\s*([A-ZÀ-Ú][A-ZÀ-Ú ]{2,30}?)(?=\s*(?:\?|$|[a-zà-ú]))/) || [])[1] || "";
    const icone = box.querySelector("svg, i, [class*=question], [class*=help], [class*=tooltip], button");
    if (icone) icone.setAttribute("data-sla-ic", "1");
    return { sit: sit.trim(), temIcone: !!icone };
  });
  let det = "";
  const ic = p.locator("[data-sla-ic]").first();
  const achaDet = () => p.evaluate(() => { const el = [...document.querySelectorAll("body *")].find((e) => e.children.length < 12 && /Detalhes do SLA/i.test(e.innerText || "") && /In[ií]cio/i.test(e.innerText || ""));
      return el ? el.innerText.replace(/\s+/g, " ") : ""; });
  if (await ic.count()) { await ic.hover().catch(() => {}); await p.waitForTimeout(800); det = await achaDet();
    if (!det) { await ic.click({ force: true }).catch(() => {}); await p.waitForTimeout(1200); det = await achaDet(); }
    if (!det) { await ic.dispatchEvent("mouseenter").catch(() => {}); await ic.dispatchEvent("mouseover").catch(() => {}); await p.waitForTimeout(800); det = await achaDet(); }
    if (det) await p.keyboard.press("Escape").catch(() => {});
    if (!det) det = await p.evaluate(() => { const el = [...document.querySelectorAll("body *")].find((e) => e.children.length < 12 && /Detalhes do SLA/i.test(e.innerText || "") && /In[ií]cio/i.test(e.innerText || ""));
      return el ? el.innerText.replace(/\s+/g, " ") : ""; }); }
  const pega = (re) => (det.match(re) || [])[1] || "";
  const horas = pega(/Horas SLA:\s*([\d.,]+)/i);
  return { situacao: info.sit || null, inicio: dataBR(pega(/In[ií]cio:\s*([\d/]+\s+[\d:]+)/i)), prazo: dataBR(pega(/Prazo SLA:\s*([\d/]+\s+[\d:]+)/i)),
    horas: horas ? Number(horas.replace(",", ".")) : null, restante: pega(/Horas Restantes:\s*([^\n]+?)(?:$|\s{2})/i).slice(0, 40) || null, achouDetalhe: !!det, temIcone: info.temIcone };
}
export async function diagSla({ chamar, log, ctx, n = 3 }) {
  const T = await chamar("reposicoes_tk?select=ticket,status&status=not.in.(Resolvido,Encerrado)&order=ticket.desc&limit=" + n);
  const p = await entrarMulti360(ctx, log);
  for (const [i, x] of T.entries()) {
    try { await abrir(p, x.ticket); const r = await lerSla(p);
      log(`[${i + 1}] status ${x.status} · SLA: ${JSON.stringify(r)}`);
      if (!r.achouDetalhe) { const t = await p.evaluate(() => { const el = [...document.querySelectorAll("body *")].find((e) => e.children.length === 0 && /Ticket SLA/i.test(e.textContent || "")); let d = el; for (let k = 0; k < 3 && d; k++) d = d.parentElement; return d ? d.outerHTML.replace(/>[^<]+</g, (z) => z.replace(/[A-Za-zÀ-ú]{4,}/g, (w) => /ticket|sla|situa|prioridade|detalhes|inicio|prazo|horas/i.test(w) ? w : "x")).replace(/\d{5,}/g, "#").slice(0, 1500) : "nada"; }); log("   html:", t); }
    } catch (e) { log(`[${i + 1}] erro`, String(e.message).split("\n")[0].slice(0, 100)); }
  }
}

// todos os tickets de reposição em aberto: lê o SLA e grava (atual + histórico)
export async function rodarSla({ chamar, log, ctx, limite = 600 }) {
  const sem = (t) => (t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
  const T = []; for (let de = 0; ; de += 1000) { const P = await chamar(`reposicoes_tk?select=ticket,tipo,fila,status&order=ticket&limit=1000&offset=${de}`); T.push(...P); if (P.length < 1000) break; }
  const ab = T.filter((x) => (/pos/i.test(sem(x.tipo)) || /^reposicao$/i.test(sem(x.tipo))) && !/^(RESOLVID|ENCERRAD|FINALIZAD)/i.test(sem(x.status).toUpperCase()));
  log(`repo-sla: ${ab.length} tickets de reposição em aberto (limite ${limite})`);
  if (!ab.length) return;
  const p = await entrarMulti360(ctx, log);
  const cont = {}; let erros = 0, n = 0;
  for (const x of ab.slice(0, limite)) {
    const reg = { ticket: String(x.ticket), fila: x.fila || null, lido_em: new Date().toISOString(), situacao: null, inicio: null, prazo_360: null, horas: null, restante: null, erro: null };
    try { await p.goto("about:blank"); await abrir(p, x.ticket); const r = await lerSla(p);
      if (r.erro) reg.erro = r.erro; else Object.assign(reg, { situacao: r.situacao, inicio: r.inicio, prazo_360: r.prazo, horas: r.horas, restante: r.restante });
    } catch (e) { reg.erro = String(e.message).split("\n")[0].slice(0, 120); }
    if (reg.erro) erros++; else cont[reg.situacao || "?"] = (cont[reg.situacao || "?"] || 0) + 1;
    try {
      await chamar("repo_sla?on_conflict=ticket", "POST", reg, { Prefer: "resolution=merge-duplicates" });
      if (!reg.erro) await chamar("repo_sla_hist", "POST", { ticket: reg.ticket, fila: reg.fila, situacao: reg.situacao, inicio: reg.inicio, prazo_360: reg.prazo_360, horas: reg.horas, lido_em: reg.lido_em });
    } catch (e) { log("gravar: " + String(e.message).split("\n")[0].slice(0, 120)); erros++; }
    n++;
  }
  log(`repo-sla: lidos ${n} · ${Object.entries(cont).map(([k, v]) => `${k} ${v}`).join(" · ")} · erros ${erros}`);
}

// ===== diag-at (Brenda 27/11): onde o 360 mostra a peça de um ticket de Assistência Técnica. Só formato/contagens no log. =====
// só palavras de tela (rótulos) passam; qualquer outra palavra vira "w" (nunca nome de cliente no log público)
const UI_OK = /^(pe[cç]as?|itens?|produtos?|volumes?|c[oó]digos?|quantidade|qtde?|descri[cç][aã]o|assist[eê]ncia|t[eé]cnica|AT|eventos?|reposi[cç][aã]o|nota|fiscal|NF|data|status|fila|motivo|tipo|defeito|avaria|montagem|pedido|ticket|chat|anexos?|detalhes|hist[oó]rico|sla|grupo|respons[aá]vel|cliente|transportadora|envio|emitida|sa[ií]da|parcial|total|antes|depois|da|de|do|entrega|modelo|sku|cor|lado|direito|esquerdo|porta|gaveta|tampo|lateral|prateleira|kit|ferragens|fundo|frente|base|coment[aá]rio|interno|p[uú]blico|executar|a[cç][aã]o|no|eventos|informa[cç][oõ]es|solicita[cç][aã]o|observa[cç][aã]o|solicitante|criado|em|por|e|com|sem|para)$/i;
const ui = (t) => String(t || "").split(/\s+/).map((w) => (/^[#.,:\/()\-–]+$/.test(w) || UI_OK.test(w.replace(/[.,:()]/g, "")) ? w : "w")).join(" ");
export async function diagAt({ chamar, log, ctx, n = 3 }) {
  const T = await chamar("tk_saida?select=ticket,nf_nova,data_saida&origem=eq.AT&order=data_emissao.desc.nullslast&limit=400");
  const com = T.filter((x) => x.nf_nova), sem = T.filter((x) => !x.nf_nova);
  log(`diag-at: ${T.length} tickets de AT guardados (parte 76) · ${com.length} com Nota AT · ${sem.length} sem`);
  const alvo = [...com.slice(0, n), ...sem.slice(0, 1)];
  const p = await entrarMulti360(ctx, log);
  let k = 0;
  for (const x of alvo) {
    k++;
    try {
      await abrir(p, x.ticket);
      const so = await sondar(p);
      const forma = await p.evaluate(() => {
        const m = (t) => String(t || "").replace(/\d/g, "#").replace(/\s+/g, " ").trim();
        const vis = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
        const tit = [...document.querySelectorAll("h1,h2,h3,h4,h5,h6,strong,b,label,dt,th")].filter(vis).map((e) => m(e.textContent)).filter((t) => t && t.length < 40);
        const pecas = (document.body.innerText.match(/pe[cç]a|item|produto|volume|c[oó]digo|sku|modelo/gi) || []).map((w) => w.toLowerCase());
        return { tit: [...new Set(tit)].slice(0, 50), pecas: pecas.reduce((a, w) => ((a[w] = (a[w] || 0) + 1), a), {}) };
      });
      log(`AT${k} (${x.nf_nova ? "com" : "sem"} Nota AT): códigos NNNNN.NNNN=${so.codigosNaPagina} · palavras ${JSON.stringify(forma.pecas)}`);
      log(`  abas/botões: ${so.abas.map(ui).join(" / ").slice(0, 400)}`);
      log(`  títulos: ${forma.tit.map(ui).join(" | ").slice(0, 600)}`);
      const ev = await lerEventos(p);
      const so2 = await sondar(p);
      const forma2 = await p.evaluate(() => [...new Set([...document.querySelectorAll("h1,h2,h3,h4,h5,h6,strong,b,label,dt,th,span")].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && e.children.length === 0; })
        .map((e) => String(e.textContent || "").replace(/\d/g, "#").replace(/\s+/g, " ").trim()).filter((t) => t && t.length < 40 && /[A-Za-zÀ-ÿ]{3}/.test(t)))].slice(0, 80));
      log(`  Eventos: quadros Reposição=${ev.titulos ?? 0} ${ev.erro || ""} · códigos depois=${so2.codigosNaPagina}`);
      log(`  textos curtos em Eventos: ${[...new Set(forma2.map(ui))].join(" | ").slice(0, 900)}`);
      await abrir(p, x.ticket);
      const an = await lerPdfs(p, 3);
      log(`  anexos=${an.anexos} · PDFs lidos=${an.pdfs.length}` + an.pdfs.map((t, i) => { const d = lerDanfe(t); return ` · PDF${i + 1}: ${t.txt.length} letras, códigos de volume ${d.codigos.length}`; }).join(""));
    } catch (e) { log(`AT${k}: erro ${String(e.message).split("\n")[0].replace(/\d{4,}/g, "#").slice(0, 140)}`); }
  }
}

// ===== diag-360lista (Brenda 27/11): dá para tirar do 360 o que vem no detalhamento, sem upload? Só formato no log, nada de dados =====
export async function diag360Lista({ log, ctx }) {
  const { entrarMulti360 } = await import("./multi360.mjs");
  const api = new Map();   // chamadas da tela (método + caminho mascarado) → tamanho
  const mascara = (u) => { try { const x = new URL(u); return x.host + x.pathname.replace(/\d{3,}/g, "#") + (x.search ? " ?" + [...x.searchParams.keys()].join("&") : ""); } catch (_) { return "?"; } };
  ctx.on("response", async (r) => { const t = r.request().resourceType(); if (!["xhr", "fetch"].includes(t)) return; const k = r.request().method() + " " + mascara(r.url());
    let n = 0, chaves = ""; try { const j = await r.json(); n = JSON.stringify(j).length; const a = Array.isArray(j) ? j : j && (j.data || j.items || j.results || j.tickets || j.rows); chaves = (Array.isArray(a) && a[0] ? `lista ${a.length} · campos ${Object.keys(a[0]).slice(0, 40).join(",")}` : j && typeof j === "object" ? "obj " + Object.keys(j).slice(0, 15).join(",") : ""); } catch (_) {}
    if (!api.has(k)) api.set(k, `${r.status()} ${n}b ${chaves}`); });
  const p = await entrarMulti360(ctx, log);
  await p.waitForTimeout(6000);
  const ui = (t) => String(t || "").replace(/\s+/g, " ").trim().replace(/\d{3,}/g, "#").slice(0, 40);
  log(`lista: url ${new URL(p.url()).pathname}`);
  log(`  colunas da tabela: ${JSON.stringify((await p.locator("table thead th, [role=columnheader]").allInnerTexts().catch(() => [])).map(ui))}`);
  log(`  linhas visíveis: ${await p.locator("table tbody tr, [role=row]").count()}`);
  log(`  botões: ${JSON.stringify([...new Set((await p.locator("button").allInnerTexts().catch(() => [])).map(ui).filter(Boolean))].slice(0, 40))}`);
  log(`  menu/links: ${JSON.stringify([...new Set((await p.locator("nav a, aside a, [role=navigation] a").allInnerTexts().catch(() => [])).map(ui).filter(Boolean))].slice(0, 40))}`);
  log(`  textos com total/página: ${JSON.stringify((await p.evaluate(() => document.body.innerText.split("\n").filter((l) => /p[aá]gina|total|resultado|registros|de \d+/i.test(l) && l.length < 80).slice(0, 8))).map(ui))}`);
  for (const [k, v] of api) log(`  API ${k} → ${v}`);
  // relatórios do 360?
  for (const cam of ["/reports", "/relatorios", "/dashboard"]) { api.clear(); await p.goto("https://appv2.360multi.com" + cam, { waitUntil: "domcontentloaded" }).catch(() => {}); await p.waitForTimeout(5000);
    log(`${cam}: url ${new URL(p.url()).pathname} · títulos ${JSON.stringify((await p.locator("h1,h2,h3").allInnerTexts().catch(() => [])).map(ui).slice(0, 15))} · botões ${JSON.stringify([...new Set((await p.locator("button").allInnerTexts().catch(() => [])).map(ui).filter(Boolean))].slice(0, 20))}`);
    for (const [k, v] of api) log(`  API ${k} → ${v}`); }
}

// ===== diag-360api (27/11): parâmetros da API de tickets (filtros, paginação) e APIs da tela do ticket. Só formato. =====
export async function diag360Api({ chamar, log, ctx }) {
  const { entrarMulti360 } = await import("./multi360.mjs");
  const vistos = [];
  const mascaraQ = (u) => { try { const x = new URL(u); return x.pathname.replace(/\d{3,}/g, "#") + " ?" + [...x.searchParams.entries()].map(([k, v]) => `${k}=${/^\d{4,}$/.test(v) ? "#" : v.slice(0, 30)}`).join("&"); } catch (_) { return "?"; } };
  ctx.on("response", async (r) => { if (!["xhr", "fetch"].includes(r.request().resourceType()) || !/backend\./.test(r.url())) return;
    let info = ""; try { const j = await r.json(); const top = j && typeof j === "object" && !Array.isArray(j) ? Object.keys(j) : []; const a = Array.isArray(j) ? j : top.map((k) => j[k]).find(Array.isArray);
      const meta = top.filter((k) => !Array.isArray(j[k]) && typeof j[k] !== "object").map((k) => `${k}=${String(j[k]).slice(0, 12)}`).join(" ");
      const obj = top.filter((k) => j[k] && typeof j[k] === "object" && !Array.isArray(j[k])).map((k) => `${k}{${Object.keys(j[k]).slice(0, 25).join(",")}}`).join(" ");
      info = `topo [${top.join(",")}] ${meta} ${obj.slice(0, 600)} ${a ? `· lista ${a.length}` + (a[0] && typeof a[0] === "object" ? ` campos ${Object.keys(a[0]).join(",")}` : "") : ""}`; } catch (_) {}
    vistos.push(`${r.request().method()} ${mascaraQ(r.url())} → ${r.status()} ${info}`.replace(/\d{5,}/g, "#")); });
  const p = await entrarMulti360(ctx, log); await p.waitForTimeout(5000);
  const solta = (t) => { log(`== ${t}`); vistos.splice(0).filter((v) => /tickets|queue|group|history|timeline|chat|message|event|sla|piece|part|item/i.test(v)).forEach((v) => log("  " + v.slice(0, 1500))); };
  solta("lista inicial");
  // filtra pela fila Aguardando entrega (AT) e muda de página
  const bq = p.getByRole("button", { name: /^\s*Aguardando entrega \(AT\)/ }).first(); if (await bq.count()) { await bq.click().catch(() => {}); await p.waitForTimeout(4000); } solta("clique na fila Aguardando entrega (AT)");
  const prox = p.getByRole("button", { name: /next|pr[óo]xima|›|»/i }).first(); if (await prox.count()) { await prox.click().catch(() => {}); await p.waitForTimeout(3000); } solta("próxima página");
  // um ticket de AT conhecido: telas Chat, Linha do tempo, Eventos
  const t = (await chamar("at_tk?select=ticket&na_planilha=eq.true&limit=1"))[0];
  if (t) { await p.goto(`https://appv2.360multi.com/tickets/${encodeURIComponent(t.ticket)}`, { waitUntil: "domcontentloaded" }); await p.waitForTimeout(6000); solta("ticket aberto (chat)");
    for (const aba of [/Linha do tempo/i, /Eventos/i]) { const b = p.getByText(aba).first(); if (await b.count()) { await b.click().catch(() => {}); await p.waitForTimeout(3500); } solta("aba " + aba.source); } }
}

// ===== diag-360api2 (27/11): chama a API de tickets do 360 direto (token da sessão) e testa paginação/filtros. Só tamanhos no log. =====
export async function diag360Api2({ log, ctx }) {
  const { entrarMulti360 } = await import("./multi360.mjs");
  let auth = null, base = null;
  ctx.on("request", (q) => { const h = q.headers(); if (/backend\./.test(q.url()) && /\/tickets/.test(q.url()) && h.authorization && !auth) { auth = h.authorization; base = new URL(q.url()); } });
  const p = await entrarMulti360(ctx, log); await p.waitForTimeout(6000);
  if (!auth) { log("não vi a chamada de tickets com autorização"); return; }
  const raiz = base.origin + base.pathname.replace(/\/tickets.*$/, "");
  log(`API: ${base.host.replace(/360\w+/, "360***")} caminho ${base.pathname.replace(/\d{3,}/g, "#")} · auth ${auth.split(" ")[0]} · query original ${[...base.searchParams.keys()].join("&")}`);
  const get = async (q) => { const r = await ctx.request.get(raiz + "/tickets" + q, { headers: { authorization: auth, accept: "application/json" } }); let j = null; try { j = await r.json(); } catch (_) {}
    const top = j && !Array.isArray(j) ? Object.keys(j) : []; const a = Array.isArray(j) ? j : top.map((k) => j[k]).find(Array.isArray) || [];
    const meta = top.filter((k) => j[k] == null || typeof j[k] !== "object").map((k) => `${k}=${String(j[k]).slice(0, 10)}`).join(" ");
    return { st: r.status(), n: a.length, meta, a, top }; };
  const r0 = await get("?page=1"); log(`?page=1 → ${r0.st} · ${r0.n} itens · topo [${r0.top}] ${r0.meta}`);
  if (r0.a[0]) log(`  1º item: ${JSON.stringify(Object.fromEntries(Object.entries(r0.a[0]).map(([k, v]) => [k, v && typeof v === "object" ? "{" + Object.keys(v).join(",") + "}" : String(v ?? "").replace(/\d/g, "9").replace(/[A-Za-zÀ-ÿ]/g, "a").slice(0, 16)])))}`);
  for (const q of ["?page=2", "?page=1&per_page=100", "?page=1&limit=100", "?page=1&page_size=100", "?page=1&size=100", "?page=1&perPage=100"]) { const r = await get(q); log(`${q} → ${r.st} · ${r.n} itens ${r.meta}`); }
  const filas = await ctx.request.get(raiz + "/parameters/queues", { headers: { authorization: auth } }).then((r) => r.json()).catch(() => []);
  const at = (filas || []).find((f) => /aguardando entrega \(at\)/i.test(f.label || f.value || "")) || {};
  log(`fila AT id ${at.id} grupo ${at.id_group}`);
  for (const q of [`?page=1&queue=${at.id}`, `?page=1&queue_id=${at.id}`, `?page=1&queues=${at.id}`, `?page=1&group=${at.id_group}`, `?page=1&group_id=${at.id_group}`, "?page=1&status=on_going", "?page=1&status=open", "?page=1&type=assistencia_tecnica"]) {
    const r = await get(q); const filasR = [...new Set(r.a.map((x) => (x.queue && (x.queue.name || x.queue.label)) || x.queue))].slice(0, 4); log(`${q} → ${r.st} · ${r.n} itens ${r.meta} · filas ${JSON.stringify(filasR).replace(/\d{3,}/g, "#")}`); }
  const tbg = await ctx.request.get(raiz + "/tickets-by-groups", { headers: { authorization: auth } }).then((r) => r.json()).catch(() => []);
  log(`tickets-by-groups: ${JSON.stringify((tbg || []).map((g) => ({ g: g.label, n: g.count })))}`);
}

// ===== diag-360at (27/11): o detalhe do ticket de AT pela API tem a Nota AT e a saída? Só formato. =====
export async function diag360At({ chamar, log, ctx }) {
  const { entrarMulti360 } = await import("./multi360.mjs");
  let auth = null, raiz = null;
  ctx.on("request", (q) => { const h = q.headers(); if (/backend\./.test(q.url()) && /\/tickets/.test(q.url()) && h.authorization && !auth) { auth = h.authorization; const u = new URL(q.url()); raiz = u.origin + u.pathname.replace(/\/tickets.*$/, ""); } });
  await entrarMulti360(ctx, log); await new Promise((r) => setTimeout(r, 6000));
  const forma = (v, d = 0) => v == null ? "null" : Array.isArray(v) ? `[${v.length}${v[0] !== undefined ? ":" + forma(v[0], d + 1) : ""}]` : typeof v === "object" ? (d > 2 ? "{…}" : "{" + Object.entries(v).map(([k, x]) => k + ":" + forma(x, d + 1)).join(",") + "}") : String(v).replace(/\d/g, "9").replace(/[A-Za-zÀ-ÿ]/g, "a").slice(0, 14);
  const tks = await chamar("at_tk?select=ticket,nota_at,data_saida&na_planilha=eq.true&nota_at=not.is.null&data_saida=not.is.null&limit=2");
  for (const t of tks) {
    for (const s of ["", "/events", "/timeline", "/comments", "/sla"]) {
      const id = String(t.ticket).replace(/\D/g, ""); const r = await ctx.request.get(s === "/sla" ? `${raiz}/tickets/ticket-sla/${id}` : `${raiz}/tickets/${id}${s}`, { headers: { authorization: auth } }); let j = null; try { j = await r.json(); } catch (_) {}
      const txt = JSON.stringify(j || ""); const na = String(t.nota_at).split("-")[0].replace(/^0+/, ""); const ds = String(t.data_saida || "").slice(0, 10); const dsBr = ds.split("-").reverse().join("/");
      if (r.status() >= 400) log(`  erro: ${txt.replace(/\d{3,}/g, "#").slice(0, 300)}`);
      log(`ticket AT ${s || "(detalhe)"} → ${r.status()} · tem a Nota AT no texto: ${txt.includes(na)} · tem a data de saída: ${txt.includes(ds) || txt.includes(dsBr)}`);
      if (!s) { const { customer, address, ...resto } = j || {}; log(`  formato: ${forma(resto).slice(0, 2500)}`); }
      else log(`  formato: ${forma(Array.isArray(j) ? j.slice(0, 2) : j).slice(0, 800)}`);
      if (txt.includes(na)) { const onde = []; const busca = (o, cam) => { if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) busca(v, cam + "." + k); else if (String(o).includes(na)) onde.push(cam); }; busca(j, ""); log(`  Nota AT aparece em: ${onde.slice(0, 5).join(" | ")}`); }
    }
  }
  // 2ª parte: em quais comentários/eventos estão a Nota AT e a saída (texto mascarado: só palavras minúsculas comuns ficam)
  const masc = (m) => String(m || "").replace(/\d/g, "9").split(/(\s+)/).map((w) => /^[a-zà-ÿ:.,()\-\/]{1,14}$/.test(w) || /^(NF|AT|CT-e|CTe|NF-e|Nota|Data|Saída|Emitida|Emissão|Pedido|Série)[:.]?$/i.test(w) || /^[9\-\/.:]+$/.test(w) || /^\s+$/.test(w) ? w : "X").join("").slice(0, 160);
  const mais = await chamar("at_tk?select=ticket,nota_at,data_saida&na_planilha=eq.true&nota_at=not.is.null&limit=8");
  const tiposEv = {};
  for (const t of mais) {
    const id = String(t.ticket).replace(/\D/g, ""); const na = String(t.nota_at).split("-")[0].replace(/^0+/, "");
    const ds = String(t.data_saida || "").slice(0, 10); const dsBr = ds.split("-").reverse().join("/");
    const cm = await ctx.request.get(`${raiz}/tickets/${id}/comments`, { headers: { authorization: auth } }).then((r) => r.json()).catch(() => ({}));
    for (const c of (cm.comments || [])) { const m = String(c.message || ""); const temN = na && m.includes(na), temD = ds && (m.includes(ds) || m.includes(dsBr));
      if (temN || temD) log(`  comentário ${temN ? "c/ Nota AT" : ""}${temD ? " c/ saída" : ""} · tipo ${c.event_type} · autor ${/integra|sistema|robo|bot|api|erp|promob/i.test(JSON.stringify(c.user || "")) ? "sistema" : "pessoa"} · data igual à saída: ${String(c.datetime || "").slice(0, 10) === ds} · texto "${masc(m)}"`); }
    const ev = await ctx.request.get(`${raiz}/tickets/${id}/events`, { headers: { authorization: auth } }).then((r) => r.json()).catch(() => []);
    for (const e of (Array.isArray(ev) ? ev : [])) { const k = `${e.type} {${Object.keys(e.event || {}).join(",")}}`; tiposEv[k] = (tiposEv[k] || 0) + 1;
      if (/part/i.test(k) && !tiposEv._p) { tiposEv._p = 1; const pt = (e.event.parts || [])[0] || {}; log(`  evento com peças: campos da peça {${Object.keys(pt).join(",")}} · totals {${Object.keys(e.event.totals || {}).join(",")}}`); } }
  }
  delete tiposEv._p; log(`tipos de evento: ${JSON.stringify(tiposEv)}`);
}

// ===== diag-360hist (28/11): onde está o histórico de filas do ticket na API? Só formato e tipos (sem dados de cliente). =====
export async function diag360Hist({ chamar, log, ctx }) {
  const { entrarMulti360 } = await import("./multi360.mjs");
  let auth = null, raiz = null;
  ctx.on("request", (q) => { const h = q.headers(); if (/backend\./.test(q.url()) && /\/tickets/.test(q.url()) && h.authorization && !auth) { auth = h.authorization; const u = new URL(q.url()); raiz = u.origin + u.pathname.replace(/\/tickets.*$/, ""); } });
  const p = await entrarMulti360(ctx, log); await new Promise((r) => setTimeout(r, 6000));
  for (let k = 0; k < 2 && !auth; k++) { await p.goto("https://appv2.360multi.com/tickets", { waitUntil: "domcontentloaded" }).catch(() => {}); await p.waitForTimeout(8000); }
  if (!auth) { log("sem auth"); return; }
  const forma = (v, d = 0) => v == null ? "null" : Array.isArray(v) ? `[${v.length}${v[0] !== undefined ? ":" + forma(v[0], d + 1) : ""}]` : typeof v === "object" ? (d > 2 ? "{…}" : "{" + Object.entries(v).map(([k, x]) => k + ":" + forma(x, d + 1)).join(",") + "}") : typeof v;
  const tks = await chamar("tk360?select=ticket_id,tipo,fila&detalhe_em=not.is.null&order=criado.asc&limit=6");   // os mais antigos: passaram por mais filas
  const tiposEv = {}, tiposTl = {};
  for (const t of tks) {
    for (const s of ["/events", "/timeline", "/history", "/logs", "/queues", "/transfers", "/queue-history", "/activities", "/movements"]) {
      const r = await ctx.request.get(`${raiz}/tickets/${t.ticket_id}${s}`, { headers: { authorization: auth } }); let j = null; try { j = await r.json(); } catch (_) {}
      if (r.status() !== 200) { if (t === tks[0]) log(`${s} → ${r.status()}`); continue; }
      const arr = Array.isArray(j) ? j : (j && Object.values(j).find(Array.isArray)) || [];
      if (s === "/events") arr.forEach((e) => { tiposEv[e.type] = (tiposEv[e.type] || 0) + 1; if (/queue|fila|transfer|group|status/i.test(e.type || "") && !tiposEv["_f_" + e.type]) { tiposEv["_f_" + e.type] = 1; log(`  evento ${e.type}: ${forma(e.event).slice(0, 400)} · msg ${String(e.message || "").replace(/\d/g, "9").slice(0, 80)}`); } });
      else if (s === "/timeline") arr.forEach((e) => Object.keys(e).forEach((k) => (tiposTl[k] = 1)));
      else if (t === tks[0]) log(`${s} → 200 · ${forma(j).slice(0, 600)}`);
    }
  }
  log(`tickets olhados: ${tks.length} (${[...new Set(tks.map((t) => t.tipo))].join(", ")}) · tipos de evento: ${JSON.stringify(tiposEv)} · campos timeline: ${Object.keys(tiposTl).join(",")}`);
}
