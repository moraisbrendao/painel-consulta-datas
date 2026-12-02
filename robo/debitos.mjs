// Débitos (Brenda 02/12): reposição pré-entrega criada pelo Portal do Transportador, parcial, solicitante que NÃO é da Multimóveis
// → no ticket de débito vinculado: "Executar ação no ticket" → "Será debitado da transportadora?" → NÃO, com o PDF da NF de cobrança.
// Este arquivo, por enquanto, só tem o DIAGNÓSTICO (só lê; abre a caixinha da ação e clica em Cancelar).
// Log público: nunca nome de cliente, CPF, endereço, número de NF ou de ticket; nomes de pessoas só como "equipe"/"outro".
import { createHash } from "node:crypto";
import { entrarMulti360, abrirTicket, diagTicketBarrar } from "./multi360.mjs";

const EQUIPE = /leonardo\s+casagrande|eduardo\s+paulino|gleciane|brenda\s+de\s+morais/i;
const h16 = (v) => createHash("sha256").update(String(v)).digest("hex").slice(0, 16);
const m = (t) => String(t ?? "").replace(/\d{3,}/g, "#").replace(/\s+/g, " ").trim().slice(0, 80);
// valor que pode ser nome de pessoa: só diz se é da equipe
const quem = (v) => (v == null || v === "" ? "—" : EQUIPE.test(String(v)) ? "equipe" : "outro");

function chavesDe(o, pre = "", fora = [], prof = 0) {
  if (!o || typeof o !== "object" || prof > 2) return fora;
  for (const [k, v] of Object.entries(o)) { fora.push(pre + k + (Array.isArray(v) ? "[]" : v && typeof v === "object" ? "{}" : "")); if (v && typeof v === "object" && !Array.isArray(v)) chavesDe(v, pre + k + ".", fora, prof + 1); }
  return fora;
}
// procura campos de "criado via" / "criado por" / vínculo com outro ticket, em qualquer nível
function achar(o, re, pre = "", fora = [], prof = 0) {
  if (!o || typeof o !== "object" || prof > 3) return fora;
  for (const [k, v] of Object.entries(o)) {
    const cam = pre + k;
    if (re.test(k) && (v == null || typeof v !== "object")) fora.push([cam, v]);
    if (v && typeof v === "object") achar(Array.isArray(v) ? v[0] : v, re, cam + ".", fora, prof + 1);
  }
  return fora;
}

export async function diagDebito({ chamar, log, ctx }) {
  const alvos = String(process.env.TRANSP || "").split(/[,\s]+/).map((x) => x.replace(/^h:/, "")).filter((x) => /^[0-9a-f]{16}$/.test(x));
  if (!alvos.length) return log("diag-debito: passe TRANSP com sha256(ticket)[:16] separados por vírgula");
  const ids = [];
  for (let de = 0; ids.length < alvos.length; de += 1000) {
    const b = await chamar(`tk360?select=ticket_id&order=ticket_id.desc&offset=${de}&limit=1000`).catch(() => []); if (!b.length) break;
    b.forEach((x) => { if (alvos.includes(h16(x.ticket_id))) ids.push(String(x.ticket_id)); });
  }
  // ainda não achou (ticket fechado que nunca passou pela tk360): tenta os números vizinhos dos achados
  for (const id of [...ids]) for (let d = -5; d <= 5; d++) { const v = String(+id + d); if (!ids.includes(v) && alvos.includes(h16(v))) ids.push(v); }
  log(`diag-debito: ${ids.length} de ${alvos.length} tickets achados`);

  let auth = null, raiz = null;
  ctx.on("request", (q) => { const h = q.headers(); if (/backend\./.test(q.url()) && /\/tickets/.test(q.url()) && h.authorization) { auth = h.authorization; const u = new URL(q.url()); raiz = u.origin + u.pathname.replace(/\/tickets.*$/, ""); } });
  const p = await entrarMulti360(ctx, log); await p.waitForTimeout(6000);
  if (!auth) { await p.reload().catch(() => {}); await p.waitForTimeout(6000); }
  const get = async (cam) => { const r = await ctx.request.get(raiz + cam, { headers: { authorization: auth, accept: "application/json" }, timeout: 45000 }).catch(() => null); if (!r) return [0, null]; let j = null; try { j = await r.json(); } catch (_) {} return [r.status(), j]; };

  for (const [n, id] of ids.entries()) {
    const tag = `ticket ${n + 1}`;
    const [st, d0] = await get(`/tickets/${id}`); const d = d0 && (d0.ticket || d0);
    if (st !== 200 || !d) { log(`${tag}: API ${st} ${m(JSON.stringify(d0 || {}).slice(0, 160))}`); }
    else {
    log(`${tag}: tipo "${m(d.type && d.type.name)}" · motivo "${m(d.reason && d.reason.name)}" · fila "${m(d.queue && (d.queue.name || d.queue.label))}" · status "${m(d.status && (d.status.label || d.status.value || d.status))}"`);
    log(`${tag}: chaves ${JSON.stringify(chavesDe(d).slice(0, 120))}`);
    const via = achar(d, /via|origin|origem|source|channel|portal|created_by|creator|requester|solicit|user|author|owner/i);
    log(`${tag}: campos via/quem ${JSON.stringify(via.map(([k, v]) => [k, /name|nome|user|author|creator|created_by|requester|solicit|owner/i.test(k) && !/id$/i.test(k) ? quem(v) : m(v)]))}`);
    const lig = achar(d, /parent|child|related|link|vincul|paralel|origin_ticket|ticket_id|main/i);
    log(`${tag}: campos de vínculo ${JSON.stringify(lig.map(([k, v]) => [k, v == null ? null : /ticket/i.test(k) ? (String(v) === id ? "o próprio" : ids.includes(String(v)) ? "o outro ticket do exemplo" : "outro") : m(v)]))}`);
    for (const suf of ["/timeline", "/events", "/comments", "/attachments", "/related", "/children", "/parallel", "/actions"]) {
      const [s, j] = await get(`/tickets/${id}${suf}`);
      const arr = Array.isArray(j) ? j : j && (j.comments || j.data || j.items || j.attachments);
      const um = Array.isArray(arr) ? arr[0] : j;
      let extra = "";
      if (suf === "/timeline" && Array.isArray(arr) && arr.length) { const v0 = arr[0]; extra = ` · 1ª versão via/quem ${JSON.stringify(achar(v0, /via|origin|source|channel|portal|created_by|creator|requester|solicit|user|author/i).map(([k, v]) => [k, /name|nome|user|author|creator|created_by|requester|solicit/i.test(k) && !/id$/i.test(k) ? quem(v) : m(v)]))}`; }
      if (suf === "/events" && Array.isArray(arr)) { extra = ` · tipos ${JSON.stringify([...new Set(arr.map((e) => e.type))].slice(0, 30))}`;
        for (const e of arr) { const x = e.event || {}; log(`${tag} evento ${e.type}: user ${quem(e.user && (e.user.name || e.user))} · chaves ${JSON.stringify(chavesDe(x).slice(0, 30))} · valores ${JSON.stringify(Object.entries(x).filter(([k, v]) => v == null || typeof v !== "object").map(([k, v]) => [k, /ticket/i.test(k) ? (String(v) === id ? "o próprio" : ids.includes(String(v)) ? "o outro ticket do exemplo" : "outro") : /name|user/i.test(k) ? quem(v) : m(v)]))} · volumes ${Array.isArray(x.volumes) ? x.volumes.length : typeof x.volumes} · arquivos ${Array.isArray(x.files) ? x.files.map((f) => String(f.name || f.url || f).split(".").pop().slice(0, 5)).join(",") : "-"}`); } }
      if (suf === "/comments" && Array.isArray(arr)) { const anex = arr.flatMap((c) => c.attachments || c.files || (c.file ? [typeof c.file === "string" ? { name: c.file } : c.file] : []));
        log(`${tag} comentários: ${JSON.stringify(arr.map((c) => [c.event_type || "", quem(c.user && c.user.name), c.file ? String(typeof c.file === "string" ? c.file : c.file.name || c.file.url || "").split("?")[0].split(".").pop().slice(0, 5) : ""]))}`); extra = ` · ${arr.length} comentários · ${anex.length} anexos · tipos ${JSON.stringify([...new Set(anex.map((a) => String(a.name || a.file_name || a.url || "").split(".").pop().toLowerCase().slice(0, 5)))])} · chaves anexo ${JSON.stringify(anex[0] ? Object.keys(anex[0]) : [])}`; }
      log(`${tag} ${suf}: ${s}${Array.isArray(arr) ? ` · ${arr.length} itens` : ""} · chaves ${JSON.stringify(um && typeof um === "object" ? chavesDe(um).slice(0, 40) : [])}${extra}`);
    }
    }
    // tela: botões, anexos e a caixinha "Executar ação" (abre e CANCELA)
    try { await diagTicketBarrar(p, id, (...a) => log(`${tag} tela:`, ...a.map((x) => String(x).replace(/\d{3,}/g, "#")))); }
    catch (e) { log(`${tag} tela: erro ${m(e.message)}`); }
    // texto da Linha do tempo (aba): só os rótulos e "Criado via"
    try {
      await abrirTicket(p, id);
      const ab = p.getByText(/linha do tempo/i).first(); if (await ab.count()) { await ab.click(); await p.waitForTimeout(2000); }
      const lt = await p.evaluate(() => document.body.innerText.split("\n").map((x) => x.trim()).filter((x) => /^(Criado via|Tipo de Ticket|Criado por)\s*:/i.test(x)));
      log(`${tag} linha do tempo: ${JSON.stringify(lt.map((x) => /^Criado por/i.test(x) ? "Criado por: " + (/(leonardo\s+casagrande|eduardo\s+paulino|gleciane|brenda\s+de\s+morais)/i.test(x) ? "equipe" : "outro") : m(x)))}`);
    } catch (e) { log(`${tag} linha do tempo: erro ${m(e.message)}`); }
  }
  log("diag-debito: fim (nada foi gravado nem clicado em Sim/Não)");
}
