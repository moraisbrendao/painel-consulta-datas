// Lê o export de pedidos do Anymarket (result_exportation.xlsx, aba Dados) em segundo plano.
// Só sai daqui: ID Anymarket, código do pedido, marketplace, status, chave da NF, datas e transportadora.
// Nome, CPF, telefone, e-mail e endereço do cliente NÃO saem do arquivo.
/* global XLSX */
importScripts("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js");
const norm = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
const texto = (c) => (!c || c.v === undefined || c.v === null ? "" : c.t === "n" ? String(Number.isInteger(c.v) ? c.v : c.v).replace(/\.0+$/, "") : String(c.w ?? c.v).trim());
self.onmessage = (e) => {
  try {
    self.postMessage({ etapa: "Abrindo o arquivo do Anymarket… (arquivo grande, pode levar 1 minuto)" });
    const wb = XLSX.read(e.data, { type: "array", dense: true, cellDates: false, cellNF: false, cellText: false, sheets: ["Dados"] });
    const ws = wb.Sheets["Dados"] || wb.Sheets[wb.SheetNames[0]];
    const linhas = ws["!data"] || (Array.isArray(ws) ? ws : []);
    self.postMessage({ etapa: "Separando os pedidos…" });
    let rCab = -1, cab = [];
    for (let r = 0; r < Math.min(linhas.length, 10); r++) { const l = (linhas[r] || []).map((c) => norm(texto(c))); if (l.includes("ID ANYMARKET") && l.includes("STATUS")) { rCab = r; cab = l; break; } }
    if (rCab < 0) throw new Error('Não achei as colunas "ID ANYMARKET" e "STATUS". Confira se é o export de pedidos do Anymarket.');
    const c = (n) => cab.indexOf(n);
    const C = { id: c("ID ANYMARKET"), cod: c("CODIGO PEDIDO"), mk: c("MARKETPLACE"), st: c("STATUS"), dped: c("DATA PEDIDO"), chave: c("CHAVE DE ACESSO NF"), tr: c("TRANSPORTADORA"),
      dent: c("DATA ENTREGA"), prev: c("PREVISAO ENTREGA"), stmk: c("STATUS NO MARKETPLACE"), conta: c("CONTA") };
    const out = []; let total = 0; const porSt = {};
    for (let r = rCab + 1; r < linhas.length; r++) {
      const l = linhas[r]; if (!l) continue; const id = texto(l[C.id]); if (!id) continue; total++;
      const st = texto(l[C.st]); porSt[st] = (porSt[st] || 0) + 1;
      out.push([id, texto(l[C.cod]), texto(l[C.mk]), st, texto(l[C.dped]).slice(0, 10), texto(l[C.chave]).replace(/\D/g, ""), texto(l[C.tr]), texto(l[C.dent]).slice(0, 10), texto(l[C.prev]).slice(0, 10), C.stmk >= 0 ? texto(l[C.stmk]) : "", C.conta >= 0 ? texto(l[C.conta]) : ""]);
    }
    self.postMessage({ fim: true, total, porSt, linhas: out });
  } catch (err) { self.postMessage({ erro: err.message || String(err) }); }
};
