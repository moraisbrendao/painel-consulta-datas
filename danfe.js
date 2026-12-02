// DANFE no navegador (cópia do leitor de XML e do PDF da aba Gerar XML, documentos.js) para o link das transportadoras.
// window.Danfe = { lerXml(texto) → dados | null, montarPdf(dados) → Blob }. Nada vai para o banco.
(function () {
  const sem0 = (t) => String(t ?? "").trim().replace(/\.0+$/, "").replace(/^0+(?=\d)/, "");
  const chaveFmt = (c) => (c || "").replace(/(\d{4})(?=\d)/g, "$1 ");
  const LIBS = { jspdf: "https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js", barcode: "https://cdn.jsdelivr.net/npm/jsbarcode@3.11.6/dist/JsBarcode.all.min.js" };
  const carregadas = {};
  const lib = (k) => carregadas[k] || (carregadas[k] = new Promise((ok, erro) => { const s = document.createElement("script"); s.src = LIBS[k]; s.onload = ok; s.onerror = () => { delete carregadas[k]; erro(new Error("Não consegui carregar o gerador de PDF. Atualize a página.")); }; document.head.appendChild(s); }));
  const tag = (el, nome) => (el ? el.getElementsByTagNameNS("*", nome)[0] || null : null);
  const tx = (el, nome) => { const t = tag(el, nome); return t ? t.textContent.trim() : ""; };
  function lerXml(texto) {
    const doc = new DOMParser().parseFromString(texto, "application/xml");
    const inf = tag(doc, "infNFe"); if (!inf) return null;
    const chave = (inf.getAttribute("Id") || "").replace(/\D/g, "") || tx(doc, "chNFe");
    if (chave.length !== 44) return null;
    const ide = tag(inf, "ide"), emit = tag(inf, "emit"), dest = tag(inf, "dest"), tot = tag(inf, "ICMSTot"), transp = tag(inf, "transp"), prot = tag(doc, "infProt");
    const end = (e) => { const x = tag(e, "enderEmit") || tag(e, "enderDest"); return x ? { lgr: [tx(x, "xLgr"), tx(x, "nro"), tx(x, "xCpl")].filter(Boolean).join(", "), bairro: tx(x, "xBairro"), mun: tx(x, "xMun"), uf: tx(x, "UF"), cep: tx(x, "CEP"), fone: tx(x, "fone") } : {}; };
    const itens = [...inf.getElementsByTagNameNS("*", "det")].map((d) => { const p = tag(d, "prod"); return { cod: tx(p, "cProd"), desc: tx(p, "xProd"), ncm: tx(p, "NCM"), cfop: tx(p, "CFOP"), un: tx(p, "uCom"), q: tx(p, "qCom"), vu: tx(p, "vUnCom"), vt: tx(p, "vProd") }; });
    const vol = tag(transp, "vol"), tr = tag(transp, "transporta");
    return {
      chave, num: sem0(tx(ide, "nNF")), serie: sem0(tx(ide, "serie")), natOp: tx(ide, "natOp"), dhEmi: tx(ide, "dhEmi") || tx(ide, "dEmi"), tpNF: tx(ide, "tpNF"),
      emit: { nome: tx(emit, "xNome"), fant: tx(emit, "xFant"), doc: tx(emit, "CNPJ") || tx(emit, "CPF"), ie: tx(emit, "IE"), ...end(emit) },
      dest: { nome: tx(dest, "xNome"), doc: tx(dest, "CNPJ") || tx(dest, "CPF"), ie: tx(dest, "IE"), ...end(dest) },
      tot: { vBC: tx(tot, "vBC"), vICMS: tx(tot, "vICMS"), vBCST: tx(tot, "vBCST"), vST: tx(tot, "vST"), vProd: tx(tot, "vProd"), vFrete: tx(tot, "vFrete"), vSeg: tx(tot, "vSeg"), vDesc: tx(tot, "vDesc"), vOutro: tx(tot, "vOutro"), vIPI: tx(tot, "vIPI"), vNF: tx(tot, "vNF") },
      transp: { mod: tx(transp, "modFrete"), nome: tx(tr, "xNome"), doc: tx(tr, "CNPJ") || tx(tr, "CPF"), ie: tx(tr, "IE"), end: tx(tr, "xEnder"), mun: tx(tr, "xMun"), uf: tx(tr, "UF"), qVol: tx(vol, "qVol"), esp: tx(vol, "esp"), pesoL: tx(vol, "pesoL"), pesoB: tx(vol, "pesoB") },
      prot: prot ? `${tx(prot, "nProt")} ${tx(prot, "dhRecbto").replace("T", " ").slice(0, 19)}` : "",
      infCpl: tx(tag(inf, "infAdic"), "infCpl"), itens,
    };
  }
  // ---------- DANFE (PDF montado a partir do XML) ----------
  const moeda = (v) => (v === "" || v == null ? "" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const qtd = (v) => (v === "" || v == null ? "" : Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 4 }));
  const docFmt = (d) => (d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : d.length === 11 ? d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4") : d);
  const dataBr = (s) => (s ? s.slice(0, 10).split("-").reverse().join("/") : "");
  const MODFRETE = { 0: "0 - Por conta do emitente", 1: "1 - Por conta do destinatário", 2: "2 - Por conta de terceiros", 3: "3 - Próprio (remetente)", 4: "4 - Próprio (destinatário)", 9: "9 - Sem frete" };
  async function montarPdf(d) {
    await lib("jspdf"); await lib("barcode");
    const { jsPDF } = window.jspdf, pdf = new jsPDF({ unit: "mm", format: "a4" });
    const M = 6, W = 210 - 2 * M;
    const caixa = (x, y, w, h, rot, val, op = {}) => { pdf.setDrawColor(0); pdf.setLineWidth(0.2); pdf.rect(x, y, w, h);
      pdf.setFont("helvetica", "normal"); pdf.setFontSize(5.5); pdf.text(rot.toUpperCase(), x + 1, y + 2.3);
      pdf.setFont("helvetica", op.negrito ? "bold" : "normal"); pdf.setFontSize(op.fs || 8);
      const linhasV = pdf.splitTextToSize(String(val ?? ""), w - 2); pdf.text(linhasV.slice(0, op.max || 1), op.dir ? x + w - 1 : x + 1, y + 5.6, op.dir ? { align: "right" } : undefined); };
    const titulo = (y, t) => { pdf.setFont("helvetica", "bold"); pdf.setFontSize(7); pdf.text(t, M, y - 0.8); };
    let y = M;
    // canhoto
    caixa(M, y, W - 40, 10, "Recebemos de " + (d.emit.nome || "") + " os produtos constantes da nota fiscal indicada ao lado", "Data de recebimento / Identificação e assinatura do recebedor", { fs: 6 });
    caixa(M + W - 40, y, 40, 10, "NF-e", `Nº ${d.num}  Série ${d.serie}`, { negrito: true }); y += 13;
    // cabeçalho
    pdf.rect(M, y, 80, 32); pdf.setFont("helvetica", "bold"); pdf.setFontSize(9);
    pdf.text(pdf.splitTextToSize(d.emit.nome || "", 76).slice(0, 2), M + 2, y + 6);
    pdf.setFont("helvetica", "normal"); pdf.setFontSize(7);
    pdf.text(pdf.splitTextToSize([d.emit.lgr, d.emit.bairro, `${d.emit.mun} - ${d.emit.uf}`, d.emit.cep ? "CEP " + d.emit.cep : "", d.emit.fone ? "Fone " + d.emit.fone : ""].filter(Boolean).join(" · "), 76).slice(0, 4), M + 2, y + 15);
    pdf.rect(M + 80, y, 32, 32); pdf.setFont("helvetica", "bold"); pdf.setFontSize(12); pdf.text("DANFE", M + 96, y + 6, { align: "center" });
    pdf.setFont("helvetica", "normal"); pdf.setFontSize(6); pdf.text(["Documento Auxiliar da", "Nota Fiscal Eletrônica"], M + 96, y + 9.5, { align: "center" });
    pdf.setFontSize(7); pdf.text(`${d.tpNF === "0" ? "[0] Entrada" : "[1] Saída"}`, M + 96, y + 17, { align: "center" });
    pdf.setFont("helvetica", "bold"); pdf.setFontSize(8); pdf.text([`Nº ${d.num}`, `Série ${d.serie}`], M + 96, y + 23, { align: "center" });
    const cv = document.createElement("canvas"); JsBarcode(cv, d.chave, { format: "CODE128C", displayValue: false, margin: 0, height: 60, width: 2 });
    pdf.rect(M + 112, y, W - 112, 32); pdf.addImage(cv.toDataURL("image/png"), "PNG", M + 114, y + 2, W - 116, 11);
    pdf.setFont("helvetica", "normal"); pdf.setFontSize(5.5); pdf.text("CHAVE DE ACESSO", M + 114, y + 16);
    pdf.setFont("helvetica", "bold"); pdf.setFontSize(7.5); pdf.text(chaveFmt(d.chave), M + 114, y + 19.5);
    pdf.setFont("helvetica", "normal"); pdf.setFontSize(6); pdf.text(pdf.splitTextToSize("Consulta de autenticidade no portal nacional da NF-e www.nfe.fazenda.gov.br/portal ou no site da Sefaz Autorizadora", W - 116), M + 114, y + 24);
    y += 32;
    caixa(M, y, 112, 8, "Natureza da operação", d.natOp); caixa(M + 112, y, W - 112, 8, "Protocolo de autorização de uso", d.prot); y += 8;
    caixa(M, y, 70, 8, "Inscrição estadual", d.emit.ie); caixa(M + 70, y, 70, 8, "Inscrição estadual do subst. trib.", ""); caixa(M + 140, y, W - 140, 8, "CNPJ", docFmt(d.emit.doc)); y += 11;
    titulo(y, "DESTINATÁRIO / REMETENTE");
    caixa(M, y, 120, 8, "Nome / razão social", d.dest.nome); caixa(M + 120, y, 45, 8, "CNPJ / CPF", docFmt(d.dest.doc)); caixa(M + 165, y, W - 165, 8, "Data da emissão", dataBr(d.dhEmi)); y += 8;
    caixa(M, y, 100, 8, "Endereço", d.dest.lgr); caixa(M + 100, y, 45, 8, "Bairro / distrito", d.dest.bairro); caixa(M + 145, y, W - 145, 8, "CEP", d.dest.cep); y += 8;
    caixa(M, y, 80, 8, "Município", d.dest.mun); caixa(M + 80, y, 15, 8, "UF", d.dest.uf); caixa(M + 95, y, 45, 8, "Fone / fax", d.dest.fone); caixa(M + 140, y, W - 140, 8, "Inscrição estadual", d.dest.ie); y += 11;
    titulo(y, "CÁLCULO DO IMPOSTO");
    const t = d.tot, w5 = W / 5;
    [["Base de cálculo do ICMS", t.vBC], ["Valor do ICMS", t.vICMS], ["Base de cálc. ICMS S.T.", t.vBCST], ["Valor do ICMS subst.", t.vST], ["Valor total dos produtos", t.vProd]].forEach(([r, v], i) => caixa(M + i * w5, y, w5, 8, r, moeda(v), { dir: true })); y += 8;
    [["Valor do frete", t.vFrete], ["Valor do seguro", t.vSeg], ["Desconto", t.vDesc], ["Outras despesas", t.vOutro], ["Valor total da nota", t.vNF]].forEach(([r, v], i) => caixa(M + i * w5, y, w5, 8, r, moeda(v), { dir: true, negrito: i === 4 })); y += 11;
    titulo(y, "TRANSPORTADOR / VOLUMES TRANSPORTADOS");
    const tr = d.transp;
    caixa(M, y, 85, 8, "Nome / razão social", tr.nome); caixa(M + 85, y, 45, 8, "Frete por conta", MODFRETE[tr.mod] || tr.mod, { fs: 6.5 }); caixa(M + 130, y, W - 130, 8, "CNPJ / CPF", docFmt(tr.doc)); y += 8;
    caixa(M, y, 85, 8, "Endereço", tr.end); caixa(M + 85, y, 50, 8, "Município", tr.mun); caixa(M + 135, y, 12, 8, "UF", tr.uf); caixa(M + 147, y, W - 147, 8, "Inscrição estadual", tr.ie); y += 8;
    caixa(M, y, 40, 8, "Quantidade", tr.qVol); caixa(M + 40, y, 50, 8, "Espécie", tr.esp); caixa(M + 90, y, 50, 8, "Peso bruto", qtd(tr.pesoB), { dir: true }); caixa(M + 140, y, W - 140, 8, "Peso líquido", qtd(tr.pesoL), { dir: true }); y += 11;
    // produtos
    const cols = [["Código", 22], ["Descrição do produto / serviço", 78], ["NCM", 15], ["CFOP", 10], ["Un", 9], ["Qtd", 18], ["V. unit.", 22], ["V. total", W - 174]];
    const cabProd = () => { titulo(y, "DADOS DO PRODUTO / SERVIÇO"); let x = M; pdf.setFont("helvetica", "bold"); pdf.setFontSize(6); cols.forEach(([n, w]) => { pdf.rect(x, y, w, 5); pdf.text(n.toUpperCase(), x + 1, y + 3.4); x += w; }); y += 5; };
    cabProd();
    pdf.setFont("helvetica", "normal"); pdf.setFontSize(6.5);
    for (const it of d.itens) {
      const desc = pdf.splitTextToSize(it.desc, 76), h = Math.max(4.5, desc.length * 2.8 + 1.6);
      if (y + h > 297 - M - 30) { pdf.addPage(); y = M + 4; cabProd(); pdf.setFont("helvetica", "normal"); pdf.setFontSize(6.5); }
      let x = M; const v = [it.cod, desc, it.ncm, it.cfop, it.un, qtd(it.q), moeda(it.vu), moeda(it.vt)];
      cols.forEach(([, w], i) => { pdf.rect(x, y, w, h); const dir = i >= 5; pdf.text(v[i], dir ? x + w - 1 : x + 1, y + 3, dir ? { align: "right" } : undefined); x += w; }); y += h;
    }
    y += 4; if (y > 297 - M - 28) { pdf.addPage(); y = M + 4; }
    titulo(y, "DADOS ADICIONAIS");
    pdf.rect(M, y, W, 26); pdf.setFont("helvetica", "normal"); pdf.setFontSize(5.5); pdf.text("INFORMAÇÕES COMPLEMENTARES", M + 1, y + 2.3);
    pdf.setFontSize(6.5); pdf.text(pdf.splitTextToSize(d.infCpl || "", W - 2).slice(0, 9), M + 1, y + 5.5);
    pdf.setFontSize(5.5); pdf.text("DANFE montado no E-loggia a partir do XML autorizado da NF-e.", M, 297 - 3);
    return pdf.output("blob");
  }
  window.Danfe = { lerXml, montarPdf, chaveFmt };
})();
