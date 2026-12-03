// Débitos (Brenda 02/12): reposição pré-entrega criada pelo Portal do Transportador, parcial, solicitante que NÃO é da Multimóveis
// → no ticket de débito vinculado: "Executar ação no ticket" → "Será debitado da transportadora?" → NÃO, com o PDF da NF de cobrança.
// Este arquivo, por enquanto, só tem o DIAGNÓSTICO (só lê; abre a caixinha da ação e clica em Cancelar).
// Log público: nunca nome de cliente, CPF, endereço, número de NF ou de ticket; nomes de pessoas só como "equipe"/"outro".
import { createHash } from "node:crypto";
import { entrarMulti360, abrirTicket, diagTicketBarrar } from "./multi360.mjs";

const EQUIPE = /leonardo[\s._-]+casagrande|eduardo[\s._-]+paulino|gleciane|brenda[\s._-]+(de[\s._-]+)?morais/i;   // nome ou usuário (ex.: "eduardo.paulino")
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

// ---------- lista (só leitura no 360; grava na tabela debitos, parte 120) ----------
async function apiMulti360(ctx, log) {
  let auth = null, raiz = null, origem = null;
  ctx.on("request", (q) => { const h = q.headers(); if (/backend\./.test(q.url()) && /\/tickets/.test(q.url()) && h.authorization) { auth = h.authorization; const u = new URL(q.url()); origem = u.origin; raiz = u.origin + u.pathname.replace(/\/tickets.*$/, ""); } });
  const p = await entrarMulti360(ctx, log);
  // o acesso vem da 1ª chamada da tela à API de tickets; às vezes a tela inicial demora ou não chama (02/12): espera mais e abre a lista de tickets
  const espera = async (s) => { for (let k = 0; k < s * 2 && !auth; k++) await p.waitForTimeout(500); };
  await espera(10);
  for (let t = 0; t < 3 && !auth; t++) { await p.goto(new URL("/tickets", p.url()).href, { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => {}); await espera(15); if (!auth) { await p.reload().catch(() => {}); await espera(10); } }
  if (!auth) throw new Error("não peguei o acesso da API do 360 (tentei 3 vezes)");
  const get = async (cam, t = 0) => {
    const r = await ctx.request.get(/^https?:/.test(cam) ? cam : raiz + cam, { headers: { authorization: auth, accept: "application/json" }, timeout: 45000 }).catch(() => null);
    const st = r ? r.status() : 0;
    if (st === 401 && t < 2) { const a = auth; await p.reload().catch(() => {}); for (let k = 0; k < 30 && auth === a; k++) await p.waitForTimeout(500); return get(cam, t + 1); }
    if ((st === 0 || st === 429 || st >= 500) && t < 3) { await new Promise((ok) => setTimeout(ok, 2500 * (t + 1))); return get(cam, t + 1); }
    if (st !== 200) throw new Error("API " + st);
    return r.json();
  };
  return { p, get, auth: () => auth, origem: () => origem };
}
export async function listarDebitos({ chamar, log, ctx }) {
  // 03/12: banco lento (statement timeout) → cada leitura tenta de novo até 4 vezes
  const chamar0 = chamar; chamar = async (u, ...r) => { for (let t = 0; ; t++) { try { return await chamar0(u, ...r); } catch (e) { if (t >= 3 || !/timeout|50[0234]/i.test(e.message)) throw e; log(`debitos: banco demorou (${t + 1}ª), tento de novo`); await new Promise((ok) => setTimeout(ok, 8000 * (t + 1))); } } };
  const rep = [];
  for (let de = 0; ; de += 1000) { const b = await chamar(`tk360?select=ticket_id,nf,transp,fila,status,criado&tipo=ilike.Reposi*&na_lista=eq.true&order=ticket_id&offset=${de}&limit=1000`); rep.push(...b); if (b.length < 1000) break; }
  log(`debitos: ${rep.length} tickets de Reposição em aberto (tk360)`);
  const { p: pg0, get, auth, origem } = await apiMulti360(ctx, log);
  const linhas = [], agora = new Date().toISOString(); let erros = 0;
  const cont = { portal: 0, parcial: 0, foraEquipe: 0, comDebito: 0 }; const vias = {};
  let i = 0;
  const lerRep = async (t) => {
    const r = { ticket_rep: Number(t.ticket_id), nf: t.nf || null, transportadora: t.transp || null, fila_rep: t.fila || null, status_rep: t.status || null, criado: t.criado || null, visto_em: agora, na_lista: true,
      via: null, tipo_rep: null, motivo_rep: null, solicitante: null, criado_por: null, ticket_deb: null };
    try {
      const [tl, ev] = await Promise.all([get(`/tickets/${t.ticket_id}/timeline`).catch(() => []), get(`/tickets/${t.ticket_id}/events`).catch(() => [])]);
      const tla = Array.isArray(tl) ? tl : [], v0 = tla[0] || {};
      r.via = (tla.find((v) => v.via) || {}).via || null; vias[String(r.via)] = (vias[String(r.via)] || 0) + 1; r.criado_por = v0.ticket_created_by && (v0.ticket_created_by.name || v0.ticket_created_by) || null;
      for (const e of Array.isArray(ev) ? ev : []) { const x = e.event || {};
        if (e.type === "reposition" && !r.tipo_rep) { r.tipo_rep = x.type || null; r.motivo_rep = x.reason != null ? String(x.reason) : null; r.solicitante = e.user && (e.user.name || e.user) || null; }
        if (e.type === "create_side_ticket" && x.side_ticket && !r.ticket_deb) r.ticket_deb = Number(x.side_ticket); }
      if (typeof r.criado_por === "object") r.criado_por = null; if (typeof r.solicitante === "object") r.solicitante = null;
      if (r.via === "ccp") cont.portal++; if (/parcial/i.test(r.tipo_rep || "")) cont.parcial++; if (r.solicitante && !EQUIPE.test(r.solicitante)) cont.foraEquipe++; if (r.ticket_deb) cont.comDebito++;
    } catch (e) { erros++; }
    return r; };
  await Promise.all(Array.from({ length: 6 }, async () => { while (i < rep.length) { const t = rep[i++]; linhas.push(await lerRep(t)); } }));
  // Brenda 02/12: tudo começa na fila "Análise de débitos" (579 lá) — débitos abertos cuja reposição já FECHOU não vinham pela lista de reposições.
  // Acha a reposição pelo pedido da NF: /orders/?invoice=<nº> → /orders/<id>/tickets → reposição cujo evento create_side_ticket = esse débito.
  const DEBQ = /an[aá]lise\s+de\s+d[eé]bitos|dados\s+de\s+cobran/i;
  const debTk = []; for (let de = 0; ; de += 1000) { const b = await chamar(`tk360?select=ticket_id,nf,transp,fila,status,criado,tipo&na_lista=eq.true&tipo=ilike.*bito*&order=ticket_id&offset=${de}&limit=1000`); debTk.push(...b); if (b.length < 1000) break; }
  // Brenda 02/12: o número tem que bater com a fila do 360 → lê AGORA a lista de tickets em aberto do 360 (a tk360 é cópia de até 2 h)
  const vivo = new Map(); let vivoOk = false;
  try { const t0 = Date.now(), p1 = await get("/tickets?page=1"), pags = p1.total_pages || 1, lst = [...(p1.tickets || [])]; let ip = 2, falhas = 0;
    await Promise.all(Array.from({ length: 6 }, async () => { while (ip <= pags) { const n = ip++; try { lst.push(...((await get(`/tickets?page=${n}`)).tickets || [])); } catch (_) { falhas++; } } }));
    lst.forEach((t) => vivo.set(Number(t.ticket_id), { ticket_id: Number(t.ticket_id), fila: t.queue && (t.queue.name || t.queue.label) || null, status: t.status && (t.status.label || t.status.value) || null,
      transp: t.carrier || null, nf: t.erp_invoice_number ? `${t.erp_invoice_number}-${t.erp_invoice_serie ?? ""}` : null, criado: t.created_date || null }));
    vivoOk = !falhas && vivo.size >= (p1.count || 0) * 0.98;
    log(`debitos: lista do 360 agora ${vivo.size} tickets em aberto (${pags} páginas, ${Math.round((Date.now() - t0) / 1000)} s${falhas ? `, ${falhas} páginas falharam` : ""}) · na fila Análise de débitos ${[...vivo.values()].filter((t) => /an[aá]lise\s+de\s+d[eé]bitos/i.test(t.fila || "")).length}${vivoOk ? "" : " · INCOMPLETA: uso a cópia tk360"}`);
  } catch (e) { log(`debitos: não li a lista do 360 agora (${String(e.message).slice(0, 60)}) · uso a cópia tk360`); }
  const tipoTk = new Map(debTk.map((d) => [Number(d.ticket_id), d]));
  const debAb = vivoOk ? [...vivo.values()].filter((t) => DEBQ.test(t.fila || "")).map((t) => { const k = tipoTk.get(t.ticket_id) || {}; return { ...t, nf: t.nf || k.nf || null, transp: t.transp || k.transp || null, tipo: k.tipo || null }; }) : debTk;
  const jaDeb = new Set(linhas.map((r) => r.ticket_deb).filter(Boolean));
  const tiposDeb = {}; debAb.filter((d) => DEBQ.test(d.fila || "")).forEach((d) => { tiposDeb[d.tipo] = (tiposDeb[d.tipo] || 0) + 1; });
  log(`debitos: tipos dos débitos em Análise/Dados de cobrança ${JSON.stringify(tiposDeb)}`);
  // só débitos de REPOSIÇÃO (os de Cancelamento ficam de fora)
  // (todos os da fila entram na lista; só os de reposição — ou de tipo ainda não lido — procuram a reposição pelo pedido)
  const orf = debAb.filter((d) => DEBQ.test(d.fila || "") && !jaDeb.has(Number(d.ticket_id)));
  const cOrf = { semNf: 0, achou: 0, naoAchou: 0, erro: 0, semPedido: 0, semRepNoPedido: 0 }, tiposVistos = {}; let io = 0;
  // Brenda 03/12: a reposição costuma ser o ticket logo antes do débito (ex.: 100377 → 100378); confere os 5 anteriores pelo evento create_side_ticket
  const vizinho = async (deb) => { for (let k = 1; k <= 5; k++) { const id = deb - k;
      const ev = await get(`/tickets/${id}/events`).catch(() => []);
      if (!(Array.isArray(ev) ? ev : []).some((e) => e.type === "create_side_ticket" && Number((e.event || {}).side_ticket) === deb)) continue;
      const t = await get(`/tickets/${id}`).catch(() => null) || {}, q = t.queue || {}, st = t.status || {};
      return { ticket_id: id, queue: { label: q.name || q.label || null }, status: typeof st === "string" ? st : st.value || st.label || null }; }
    return null; };
  const achouRep = async (d, achou) => { const r = await lerRep({ ticket_id: achou.ticket_id, nf: d.nf, transp: d.transp, fila: achou.queue && achou.queue.label || null, status: achou.status || null, criado: null });
    r.ticket_deb = Number(d.ticket_id);
    if (linhas.some((x) => x.ticket_rep === r.ticket_rep)) { r.ticket_rep = -Number(d.ticket_id); r.status_rep = "reposição com 2 débitos"; }
    linhas.push(r); cOrf.achou++; };
  await Promise.all(Array.from({ length: 6 }, async () => { while (io < orf.length) { const d = orf[io++]; const num = String(d.nf || "").split("-")[0].replace(/\D/g, "");
    if (d.tipo && !/reposi/i.test(d.tipo)) { linhas.push({ ticket_rep: -Number(d.ticket_id), nf: d.nf || null, transportadora: d.transp || null, fila_rep: null, status_rep: "débito de " + String(d.tipo).toLowerCase(), criado: d.criado || null, visto_em: agora, na_lista: true,
        via: null, tipo_rep: null, motivo_rep: null, solicitante: null, criado_por: null, ticket_deb: Number(d.ticket_id) }); cOrf.outroTipo = (cOrf.outroTipo || 0) + 1; continue; }
    try { const vz = await vizinho(Number(d.ticket_id)); if (vz) { cOrf.vizinho = (cOrf.vizinho || 0) + 1; await achouRep(d, vz); continue; } } catch (_) {}
    if (!num) { cOrf.semNf++; linhas.push({ ticket_rep: -Number(d.ticket_id), nf: d.nf || null, transportadora: d.transp || null, fila_rep: null, status_rep: "sem reposição achada", criado: d.criado || null, visto_em: agora, na_lista: true,
        via: null, tipo_rep: null, motivo_rep: null, solicitante: null, criado_por: null, ticket_deb: Number(d.ticket_id) }); continue; }
    try { let o = await get(`${origem()}/orders/?page=1&invoice=${encodeURIComponent(num)}`);
      if (!(o.orders || []).length && String(d.nf || "").trim() !== num) { o = await get(`${origem()}/orders/?page=1&invoice=${encodeURIComponent(String(d.nf).trim())}`).catch(() => ({})); if ((o.orders || []).length) cOrf.nfCompleta = (cOrf.nfCompleta || 0) + 1; }
      let achou = null, nOrd = 0, nRep = 0;
      for (const od of (o.orders || []).slice(0, 5)) {
        const tks = await get(`/orders/${od.anymarket_id}/tickets`).catch(() => []); nOrd++;
        for (const t of tks || []) { const lb = (t.type && t.type.label || "?").slice(0, 40); tiposVistos[lb] = (tiposVistos[lb] || 0) + 1; if (/reposi/i.test(lb) && !/d[eé]bito/i.test(lb)) nRep++; }
        for (const t of (tks || []).filter((t) => /reposi/i.test(t.type && t.type.label || "") && !/d[eé]bito/i.test(t.type && t.type.label || ""))) {
          const ev = await get(`/tickets/${t.ticket_id}/events`).catch(() => []);
          if ((Array.isArray(ev) ? ev : []).some((e) => e.type === "create_side_ticket" && Number((e.event || {}).side_ticket) === Number(d.ticket_id))) { achou = t; break; } }
        if (achou) break; }
      if (!achou) { linhas.push({ ticket_rep: -Number(d.ticket_id), nf: d.nf || null, transportadora: d.transp || null, fila_rep: null, status_rep: "sem reposição achada", criado: d.criado || null, visto_em: agora, na_lista: true,
          via: null, tipo_rep: null, motivo_rep: null, solicitante: null, criado_por: null, ticket_deb: Number(d.ticket_id) });
        cOrf.naoAchou++; if (!nOrd) { cOrf.semPedido++; const f = (o.orders || []).length ? "pedido com outra NF" : "nenhum pedido"; cOrf[f] = (cOrf[f] || 0) + 1; } else if (!nRep) cOrf.semRepNoPedido++; continue; }
      const r = await lerRep({ ticket_id: achou.ticket_id, nf: d.nf, transp: d.transp, fila: achou.queue && achou.queue.label || null, status: achou.status || null, criado: null });
      r.ticket_deb = Number(d.ticket_id); // a reposição pode ter mais de um ticket lateral: vale o débito da fila
      if (linhas.some((x) => x.ticket_rep === r.ticket_rep)) { r.ticket_rep = -Number(d.ticket_id); r.status_rep = "reposição com 2 débitos"; }
      linhas.push(r); cOrf.achou++;
    } catch (e) { cOrf.erro++; linhas.push({ ticket_rep: -Number(d.ticket_id), nf: d.nf || null, transportadora: d.transp || null, fila_rep: null, status_rep: "sem reposição achada", criado: d.criado || null, visto_em: agora, na_lista: true,
        via: null, tipo_rep: null, motivo_rep: null, solicitante: null, criado_por: null, ticket_deb: Number(d.ticket_id) }); } } }));
  log(`debitos: débitos em Análise/Dados de cobrança ${debAb.filter((d) => DEBQ.test(d.fila || "")).length} · sem reposição aberta ${orf.length} → reposição achada ${cOrf.achou} · não achada ${cOrf.naoAchou} · achada pelo ticket vizinho ${cOrf.vizinho || 0} · outro tipo de débito ${cOrf.outroTipo || 0} · achados com a NF completa ${cOrf.nfCompleta || 0} · sem NF ${cOrf.semNf} · erro ${cOrf.erro} · (não achada: sem pedido ${cOrf.semPedido} [nenhum pedido ${cOrf["nenhum pedido"] || 0}, pedido com outra NF ${cOrf["pedido com outra NF"] || 0}], pedido sem reposição ${cOrf.semRepNoPedido})`);
  log(`debitos: tipos de ticket vistos nos pedidos ${JSON.stringify(tiposVistos)}`);
  { const vis = new Set(); for (let k = linhas.length - 1; k >= 0; k--) { if (vis.has(linhas[k].ticket_rep)) linhas.splice(k, 1); else vis.add(linhas[k].ticket_rep); } }
  // fila do ticket de débito (pela tk360; fora dela = fechado ou ainda não lido)
  const debs = [...new Set(linhas.map((r) => r.ticket_deb).filter(Boolean))], fila = new Map();
  for (let k = 0; k < debs.length; k += 150) (await chamar(`tk360?select=ticket_id,fila,status,na_lista&ticket_id=in.(${debs.slice(k, k + 150).join(",")})`).catch(() => [])).forEach((x) => fila.set(Number(x.ticket_id), x));
  linhas.forEach((r) => { const f = r.ticket_deb ? fila.get(r.ticket_deb) : null; r.fila_deb = f ? f.fila : null; r.status_deb = f ? (f.na_lista ? f.status : "fechado") : (r.ticket_deb ? "não lido" : null); });
  // lista do 360 lida agora: vale ela (fora da lista de abertos = fechado)
  if (vivoOk) linhas.forEach((r) => { if (!r.ticket_deb) return; const v = vivo.get(r.ticket_deb); if (v) { r.fila_deb = v.fila; r.status_deb = v.status; } else { r.status_deb = "fechado"; } });
  // Brenda 02/12: a tk360 só atualiza a cada 2 h — fila do débito AGORA pelo pedido da NF (/orders/?invoice → /orders/<id>/tickets)
  const daRegra = vivoOk ? [] : linhas.filter((r) => r.ticket_rep > 0 && r.ticket_deb && r.via === "ccp" && /parcial/i.test(r.tipo_rep || "") && r.solicitante && !EQUIPE.test(r.solicitante));
  let iq = 0; const cFila = { lidas: 0, mudou: 0, semPedido: 0 };
  await Promise.all(Array.from({ length: 6 }, async () => { while (iq < daRegra.length) { const r = daRegra[iq++]; const num = String(r.nf || "").split("-")[0].replace(/\D/g, ""); if (!num) continue;
    try { const o = await get(`${origem()}/orders/?page=1&invoice=${encodeURIComponent(num)}`); let achou = false;
      for (const od of (o.orders || []).slice(0, 5)) { const tks = await get(`/orders/${od.anymarket_id}/tickets`).catch(() => []);
        const t = (tks || []).find((x) => Number(x.ticket_id) === Number(r.ticket_deb));
        if (t) { const f = t.queue && t.queue.label || null; if (f !== r.fila_deb) cFila.mudou++; r.fila_deb = f; r.status_deb = /^(solved|closed)/i.test(t.status || "") ? "fechado" : t.status || r.status_deb; achou = true; cFila.lidas++; break; } }
      if (!achou) cFila.semPedido++;
    } catch (_) {} } }));
  log(`debitos: fila do débito lida agora no 360 — ${cFila.lidas} de ${daRegra.length} (diferente da cópia de 2 h: ${cFila.mudou}; não achada pelo pedido: ${cFila.semPedido})`);
  // NF de cobrança já anexada? (só nos que entram na regra; quem já tem fica com a guardada)
  let temCli = true; await chamar("debitos?select=nf_cli&limit=1").catch(() => { temCli = false; });
  const ant = new Map((await chamar(`debitos?select=ticket_rep,nf_cob,acao_status,acao_msg${temCli ? ",nf_cli" : ""}&limit=5000`).catch(() => [])).map((x) => [Number(x.ticket_rep), x]));
  const APEL = await chamar("apelidos_transp?select=apelido,chave").catch(() => []);
  const cand = linhas.filter((r) => { const a = ant.get(r.ticket_rep) || {}; r.nf_cob = a.nf_cob || null; if (temCli) r.nf_cli = a.nf_cli || null;
    // Brenda 03/12: confere os anexos de TODA reposição parcial com débito (o card "em nome do cliente" vale mesmo fora da regra)
    return !r.nf_cob && /parcial/i.test(r.tipo_rep || "") && r.ticket_deb && /an[aá]lise\s+de\s+d[eé]bitos|dados\s+de\s+cobran/i.test(r.fila_deb || "") && !(a.acao_status === "feito" && !/^SIM com/.test(a.acao_msg || "")); });
  let j2 = 0, comNF = 0, comCli = 0, nUrls = 0, formaCm = ""; const chavesFile = {};
  // sem NF pela API → abre o ticket na tela (o "Baixar anexo" às vezes não vem nos comentários da API, ex. 99835)
  const pgs = [pg0]; for (let k = 1; k < 3; k++) pgs.push(await ctx.newPage()); let pelaTela = 0;
  const linksTela = (pg) => pg.evaluate(() => [...document.querySelectorAll("a[href]")].filter((a) => /\.pdf(\?|#|$)/i.test(a.getAttribute("href") || "") || /baixar anexo/i.test(a.textContent || "")).map((a) => a.href));
  await Promise.all(pgs.map(async (pg) => { while (j2 < cand.length) { const r = cand[j2++];
    try { const [cm, ev] = await Promise.all([get(`/tickets/${r.ticket_rep}/comments`).catch(() => []), get(`/tickets/${r.ticket_rep}/events`).catch(() => [])]);
      const arr = (x) => Array.isArray(x) ? x : x && (x.comments || x.data || x.items) || [];
      const us = [...urlsDe(arr(cm)), ...urlsDe(arr(ev))]; nUrls += us.length;
      if (!formaCm) formaCm = `${Array.isArray(cm) ? "lista" : JSON.stringify(Object.keys(cm || {}).slice(0, 15))} · itens ${arr(cm).length} · chaves item ${JSON.stringify(Object.keys(arr(cm)[0] || {}).slice(0, 20))} · ${JSON.stringify(Object.entries(cm && !Array.isArray(cm) ? cm : {}).filter(([k, v]) => typeof v === "number" || typeof v === "boolean" || v === null).slice(0, 8))}`;
      for (const c of arr(cm)) if (c.file && typeof c.file === "object") Object.keys(c.file).forEach((k) => { chavesFile[k] = (chavesFile[k] || 0) + 1; }); else if (typeof c.file === "string") { const f = c.file; const k = (/^https?:\/\//.test(f) ? new URL(f).host.replace(/^[^.]+\./, "*.") : "relativo:" + f.split("/")[0].slice(0, 12)) + " ." + (f.split("?")[0].split(".").pop() || "").toLowerCase().slice(0, 5); chavesFile[k] = (chavesFile[k] || 0) + 1; }
      let { achados, clientes } = await escolherNF(ctx, us, r.nf, auth(), APEL);
      if (!achados.size) { await abrirTicket(pg, r.ticket_rep); let hs = await linksTela(pg); for (let k = 0; k < 2 && !hs.length; k++) { await pg.waitForTimeout(3000); hs = await linksTela(pg); }
        const t2 = await escolherNF(ctx, hs.filter((h) => !us.includes(h)), r.nf, auth(), APEL); if (t2.achados.size) { achados = t2.achados; pelaTela++; } t2.clientes.forEach((n) => clientes.add(n)); }
      if (temCli) r.nf_cli = !achados.size && clientes.size ? [...clientes].join(",") : null; if (r.nf_cli) comCli++;
      if (achados.size === 1) { r.nf_cob = String([...achados.keys()][0]); comNF++; }
    } catch (_) {} } }));
  log(`debitos: NF de cobrança (em nome da TP) — conferidos ${cand.length}, com NF ${comNF} (pela tela ${pelaTela}) · NF de reposição em nome do cliente ${comCli}${temCli ? "" : " (falta a parte 123)"} · anexos (não foto) pela API ${nUrls} · formato do campo file ${JSON.stringify(chavesFile)} · downloads ${JSON.stringify(escolherNF.st)}`); log(`debitos: forma de /comments: ${formaCm}`);
  try { await chamar("debitos?select=nf_cob&limit=1"); } catch (_) { log("debitos: falta a coluna nf_cob (parte 122) — gravo sem ela"); linhas.forEach((r) => delete r.nf_cob); }
  for (let k = 0; k < linhas.length; k += 200) await chamar("debitos", "POST", linhas.slice(k, k + 200), { Prefer: "resolution=merge-duplicates,return=minimal" });
  // o que saiu da lista do 360 (fechado) fica guardado, marcado fora da lista
  const ids = new Set(linhas.map((r) => r.ticket_rep));
  const antigos = await chamar("debitos?select=ticket_rep&na_lista=eq.true&limit=5000").catch(() => []);
  const sair = antigos.map((x) => x.ticket_rep).filter((x) => !ids.has(Number(x)));
  for (let k = 0; k < sair.length; k += 150) await chamar(`debitos?ticket_rep=in.(${sair.slice(k, k + 150).join(",")})`, "PATCH", { na_lista: false });
  log(`debitos: valores de "via" ${JSON.stringify(vias)}`);
  log(`debitos: ${linhas.length} lidos · via portal ${cont.portal} · parcial ${cont.parcial} · solicitante fora da equipe ${cont.foraEquipe} · com débito ${cont.comDebito} · erros ${erros} · saíram ${sair.length}`);
}

// ---------- ação no débito (Brenda 02/12): "Será debitado da transportadora?" → PDF da NF de cobrança → SIM ----------
// teste = faz tudo e clica em Cancelar. Só pega: na lista, via portal, parcial, solicitante fora da equipe, débito na fila "Análise de débitos".
const CRED_REPO = () => (process.env.MULTI360_EMAIL_EDUARDO && process.env.MULTI360_SENHA_EDUARDO ? { email: process.env.MULTI360_EMAIL_EDUARDO, senha: process.env.MULTI360_SENHA_EDUARDO, nome: "Eduardo (reposições)" } : undefined);
export const PERGUNTA = /ser[aá]\s+debitado\s+da\s+transportadora\s*\?/i;
const FILA_DEB = /an[aá]lise\s+de\s+d[eé]bitos/i;
const FILA_DADOS = /d[eé]bitos\s*-?\s*dados\s+de\s+cobran/i;
// 1ª ação (SIM) já feita: "sim_feito" (ou o "feito" antigo do 1º teste, mensagem "SIM com o PDF")
const passou1 = (d) => d.acao_status === "sim_feito" || (d.acao_status === "feito" && /^SIM com/.test(d.acao_msg || ""));
const terminou = (d) => d.acao_status === "feito" && !passou1(d);
const repFechada = (d) => /^(solved|closed|resolv|encerr|finaliz|cancel)/i.test(d.status_rep || "");
export const elegivel = (d) => d.na_lista && !repFechada(d) && d.via === "ccp" && /parcial/i.test(d.tipo_rep || "") && d.solicitante && !EQUIPE.test(d.solicitante) && d.ticket_deb && !terminou(d)
  && (FILA_DEB.test(d.fila_deb || "") || FILA_DADOS.test(d.fila_deb || "") || passou1(d));
const semAc = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
const VAZIAS = /^(TRANSPORTES?|TRANSPORTADORA|LOGISTICA|LTDA|EIRELI|ME|EPP|SA|S|A|E|DE|DA|DO|DOS|DAS|CARGAS|EXPRESS|ARMAZENS?|ARMA|COMERCIO|SERVICOS?)$/;
const chaves = (t) => semAc(t).split(" ").filter((w) => w.length >= 2 && !VAZIAS.test(w));
// o que digitar na busca de transportadora: 2 primeiras palavras da razão social, apelido cadastrado, e VM ↔ Tempo Justo (mesma transportadora)
function buscasTransp(razao, apel) {
  const r = semAc(razao), k = chaves(razao), out = [];
  if (k.length) out.push(k.slice(0, 2).join(" "), k[0]);
  for (const a of apel || []) { const kk = semAc(a.chave); if (kk.length >= 4 && r.includes(kk) && a.apelido) out.push(a.apelido); }
  if (/TEMPO JUSTO/.test(r)) out.push("VM"); if (/\bVM\b/.test(r)) out.push("TEMPO JUSTO");
  return [...new Set(out.filter(Boolean))].slice(0, 5);
}
// opção bate se tem as 2 primeiras palavras-chave da razão social (ou é o termo buscado inteiro, ex. apelido / VM)
function bateTransp(op, razao, termo) {
  const o = semAc(op), k = chaves(razao).slice(0, 2);
  if (k.length && k.every((w) => new RegExp(`\\b${w}\\b`).test(o))) return true;
  const t = semAc(termo); return t.length >= 2 && new RegExp(`(^|\\s)${t}(\\s|$)`).test(o);
}
const filaDe = async (p) => { for (let k = 0; k < 6; k++) { const f = await p.evaluate(() => (document.body.innerText.match(/Atribu[ií]do Fila:\s*([^\n]+)/i) || [])[1] || "").then((x) => x.trim()).catch(() => ""); if (f) return f; await p.waitForTimeout(2500); } return ""; };

// PDF da NF de cobrança no ticket de reposição: um PDF de NF-e cuja nota é diferente da NF original. Mais de uma diferente → conferir à mão.
async function pdfCobranca(p, nfOriginal, tk, avisa) {
  const { textoPdf } = await import("./repo-itens.mjs");
  const orig = Number(String(nfOriginal || "").split("-")[0].replace(/\D/g, "")) || -1;
  const pega = () => p.evaluate(() => [...document.querySelectorAll("a[href]")].filter((a) => /\.pdf(\?|#|$)/i.test(a.getAttribute("href") || "") || /baixar anexo/i.test(a.textContent || "")).map((a) => a.href));
  let hrefs = await pega();
  for (let k = 0; k < 2 && !hrefs.length; k++) { await p.waitForTimeout(4000); hrefs = await pega(); }
  const nTela = hrefs.length;
  // também pela API do 360: arquivos dos comentários e dos eventos do ticket
  const api = pdfCobranca.api;
  if (api && api.auth && tk) for (const suf of ["/comments", "/events"]) {
    const r = await p.context().request.get(`${api.raiz}/tickets/${tk}${suf}`, { headers: { authorization: api.auth, accept: "application/json" }, timeout: 45000 }).catch(() => null);
    let j = null; try { j = r && r.ok() ? await r.json() : null; } catch (_) {}
    const arr = Array.isArray(j) ? j : j && (j.comments || j.data || j.items) || [];
    const urls = []; const junta = (f) => { if (!f) return; if (Array.isArray(f)) return f.forEach(junta); if (typeof f === "string") return urls.push(f); for (const k of ["url", "link", "path", "location", "file"]) if (typeof f[k] === "string") return urls.push(f[k]); };
    for (const c of arr) { junta(c.file); junta(c.files); junta(c.attachments); if (c.event) { junta(c.event.files); junta(c.event.file); } }
    hrefs.push(...urls.filter((u) => /^https?:/.test(u) && !/\.(jpe?g|png|gif|webp|heic|heif|bmp|mp4|mov|avi|3gp|xml|txt|zip)$/i.test(u.split("?")[0])));
  }
  const { achados, fora, clientes } = await escolherNF(p.context(), hrefs, nfOriginal, api && api.auth, pdfCobranca.apel);
  if (avisa && pdfCobranca.diagFonte) { const soApi = await escolherNF(p.context(), hrefs.slice(nTela), nfOriginal, api && api.auth, pdfCobranca.apel); avisa(`links na tela ${nTela} · pela API ${hrefs.length - nTela} · NF achada só com a API: ${soApi.achados.size} · com tudo: ${achados.size}`); }
  if (achados.size === 1) return { buf: [...achados.values()][0], num: [...achados.keys()][0] };
  if (!achados.size && avisa) avisa(`links de PDF no ticket: ${new Set(hrefs).size} · sem transportadora no destinatário: ${fora.destinatario}`);
  return { buf: null, clientes: [...(clientes || [])], motivo: achados.size ? `${achados.size} NFs em nome de transportadora no ticket (conferir qual é a de cobrança)`
    : fora.serie || fora.destinatario ? `nenhuma NF em nome de transportadora no ticket (${fora.destinatario} com outro destinatário)` : "sem PDF de NF no ticket de reposição" };
}

// NF de cobrança a partir de uma lista de links (baixa com/sem a autorização da API): qualquer série, número ≠ NF original, destinatário transportadora
export async function escolherNF(ctx, urls, nfOriginal, auth, apel) {
  escolherNF.st = escolherNF.st || {};
  const { textoPdf, qualTransp } = await import("./repo-itens.mjs");
  const orig = Number(String(nfOriginal || "").split("-")[0].replace(/\D/g, "")) || -1;
  const achados = new Map(), fora = { serie: 0, destinatario: 0 }, clientes = new Set();   // clientes: NFs (≠ original) com destinatário que não é transportadora
  for (const h of [...new Set(urls)].reverse()) {
    try { let r = await ctx.request.get(h, { timeout: 30000 }).catch(() => null);
      if ((!r || !r.ok()) && auth) r = await ctx.request.get(h, { headers: { authorization: auth }, timeout: 30000 }).catch(() => null);
      if (!r || !r.ok()) { escolherNF.st[`http ${r ? r.status() : 0}`] = (escolherNF.st[`http ${r ? r.status() : 0}`] || 0) + 1; continue; }
      const buf = await r.body(); if (buf.slice(0, 4).toString() !== "%PDF") { escolherNF.st["não é PDF"] = (escolherNF.st["não é PDF"] || 0) + 1; continue; }
      escolherNF.st.pdf = (escolherNF.st.pdf || 0) + 1;
      const t = ((await textoPdf(buf)).txt || "").replace(/[ .]/g, "");
      for (const c of new Set(t.match(/\d{44}/g) || [])) {
        const num = Number(c.slice(25, 34)), serie = Number(c.slice(22, 25));
        if (!num || num === orig || achados.has(num)) continue;
        // Brenda 02/12 15:53: a NF de cobrança pode sair em qualquer série; vale a que está em nome da transportadora
        const nfd = await dadosNF(buf).catch(() => ({}));
        if (nfd.doc !== "cnpj" || !qualTransp(nfd.razao, apel || [])) { fora.destinatario++; clientes.add(num); continue; }
        achados.set(num, buf);
      }
    } catch (_) {}
  }
  return { achados, fora, clientes };
}
const urlsDe = (arr) => { const urls = []; const junta = (f) => { if (!f) return; if (Array.isArray(f)) return f.forEach(junta); if (typeof f === "string") return urls.push(f); for (const k of ["url", "link", "path", "location", "file"]) if (typeof f[k] === "string") return urls.push(f[k]); };
  for (const c of Array.isArray(arr) ? arr : []) { junta(c.file); junta(c.files); junta(c.attachments); if (c.event) { junta(c.event.files); junta(c.event.file); } }
  // qualquer anexo que não seja foto/vídeo (o "Baixar anexo" pode vir sem extensão .pdf); quem decide é o começo "%PDF" do arquivo
  return urls.filter((u) => /^https?:/.test(u) && !/\.(jpe?g|png|gif|webp|heic|heif|bmp|mp4|mov|avi|3gp|xml|txt|zip)$/i.test(u.split("?")[0])); };

// valor total e destinatário (a transportadora) da DANFE da NF de cobrança
export async function dadosNF(buf) {
  const { textoPdf, lerDanfe } = await import("./repo-itens.mjs");
  const tp = await textoPdf(buf); const dn = lerDanfe(tp); const it = tp.itens;
  // rótulo "VALOR TOTAL DA NOTA" (às vezes quebrado em 2 itens) → número logo abaixo, na MESMA célula (mais perto do centro do rótulo)
  const num = (t) => /^[\d.]+,\d{2}$/.test(t.s);
  const rot = it.find((t) => /V(ALOR|\.|L\.?)\s*TOTAL\s+DA\s+NOTA/i.test(t.s)) || it.find((t) => /TOTAL\s+DA\s+NOTA/i.test(t.s));
  let valor = null, cand = [];
  if (rot) {
    const cx = rot.x + (rot.w || 0) / 2;
    cand = it.filter((t) => t.p === rot.p && num(t) && t.y < rot.y - 1 && t.y > rot.y - 18).map((t) => ({ s: t.s, d: Math.abs(t.x + (t.w || 0) / 2 - cx), dentro: t.x + (t.w || 0) >= rot.x - 2 && t.x <= rot.x + (rot.w || 0) + 40 }));
    cand.sort((a, b) => b.dentro - a.dentro || a.d - b.d);
    if (cand[0] && cand[0].dentro) valor = cand[0].s;
  }
  // conferência: o total da nota é o maior valor do quadro de totais (linha do rótulo e a de cima)
  const v2n = (x) => Number(String(x).replace(/\./g, "").replace(",", "."));
  const bloco = rot ? it.filter((t) => t.p === rot.p && num(t) && t.y < rot.y + 30 && t.y > rot.y - 18) : [];
  const maior = bloco.reduce((m, t) => Math.max(m, v2n(t.s)), 0);
  const confere = valor != null && v2n(valor) >= maior - 0.005;
  return { razao: dn.razao, doc: dn.doc, cnpj: dn.cnpj, valor: confere ? valor : null, valorLido: valor, maior, rotulo: rot ? rot.s.slice(0, 40) : null, cand: cand.slice(0, 4) };
}

export async function rodarDebitos({ chamar, log, ctx, teste = true, limite = 20 }) {
  const { writeFileSync, mkdtempSync } = await import("node:fs"); const { tmpdir } = await import("node:os"); const { join } = await import("node:path");
  const diag = /^diag/i.test(String(process.env.TRANSP || "")); if (diag) teste = true; pdfCobranca.diagFonte = diag;
  const alvo = String(process.env.TRANSP || "").replace(/^diag:?/i, "").replace(/^(teste|real):?/, "").replace(/^h:/, "");
  const todos = await chamar("debitos?select=*&na_lista=eq.true&order=ticket_rep&limit=5000");
  let L = todos.filter(elegivel);
  if (/^[0-9a-f]{16}$/.test(alvo)) {
    const um = todos.filter((d) => h16(d.ticket_rep) === alvo || (d.ticket_deb && h16(d.ticket_deb) === alvo));
    if (!um.length) { log("debitos-acao: esse ticket não está na lista (rode debitos-lista antes)"); return; }
    const d = um[0]; log(`debitos-acao: caso pedido · via ${d.via} · tipo ${d.tipo_rep} · solicitante ${d.solicitante ? (EQUIPE.test(d.solicitante) ? "equipe" : "fora da equipe") : "vazio"} · tem débito ${!!d.ticket_deb} · fila do débito ${m(d.fila_deb)} · elegível ${elegivel(d)}`);
    L = teste ? um.filter((d) => d.ticket_deb) : um.filter(elegivel);
  }
  if (!/^[0-9a-f]{16}$/.test(alvo)) L = L.filter((d) => d.nf_cob || passou1(d));   // rodada normal: só quem já tem a NF de cobrança (card A fazer)
  L = L.sort((a, b) => (!a.nf_cob) - (!b.nf_cob) || (a.acao_status === "erro") - (b.acao_status === "erro")).slice(0, limite);
  log(`debitos-acao${teste ? " (TESTE: clica em Cancelar)" : ""}: ${L.length} caso(s)`);
  if (!L.length) return;
  const APEL = await chamar("apelidos_transp?select=apelido,chave").catch(() => []);
  const api = { auth: null, raiz: null, tk: null }; pdfCobranca.api = api; pdfCobranca.apel = APEL;
  ctx.on("request", (q) => { const h = q.headers(); if (/backend\./.test(q.url()) && /\/tickets/.test(q.url()) && h.authorization) { api.auth = h.authorization; const u = new URL(q.url()); api.raiz = u.origin + u.pathname.replace(/\/tickets.*$/, ""); } });
  const p = await entrarMulti360(ctx, log, CRED_REPO());
  const pasta = mkdtempSync(join(tmpdir(), "deb-"));
  const cont = { ok: 0, erro: 0 };
  // até 3 abas ao mesmo tempo (mesmo login), cada uma pega o próximo caso
  const abas = [p]; for (let k = 1; k < Math.min(diag ? 1 : 3, L.length); k++) abas.push(await ctx.newPage());
  let prox = 0;
  await Promise.all(abas.map(async (p) => { while (prox < L.length) { const n = prox++, d = L[n];
    const tag = `caso ${n + 1}`, marca = async (st, msg) => { if (diag) return; await chamar(`debitos?ticket_rep=eq.${d.ticket_rep}`, "PATCH", { acao_status: st, acao_msg: String(msg || "").slice(0, 300), acao_em: new Date().toISOString(), acao_por: "robô" }).catch(() => {}); };
    try {
      await abrirTicket(p, d.ticket_rep);
      const pdf = await pdfCobranca(p, d.nf, d.ticket_rep, (x) => log(`${tag}: ${x}`));
      if (!pdf.buf) { cont.espera = (cont.espera || 0) + 1; log(`${tag}: ainda sem NF de cobrança · ${pdf.motivo}`); await marca(/NFs em nome/.test(pdf.motivo) ? "erro" : "sem_nf", pdf.motivo);
        // Brenda 03/12: NF de reposição em nome do cliente → card "Reposição parcial em nome do cliente"
        if (!diag && pdf.clientes && pdf.clientes.length) await chamar(`debitos?ticket_rep=eq.${d.ticket_rep}`, "PATCH", { nf_cli: pdf.clientes.join(",") }).catch(() => {});
        continue; }
      const arq = join(pasta, `NF_cobranca_${n + 1}.pdf`); writeFileSync(arq, pdf.buf);
      if (!diag && String(d.nf_cob || "") !== String(pdf.num)) await chamar(`debitos?ticket_rep=eq.${d.ticket_rep}`, "PATCH", { nf_cob: String(pdf.num) }).catch(() => {});
      const nfd = await dadosNF(pdf.buf).catch((e) => ({ erro: m(e.message) }));
      if (diag || nfd.erro) log(`${tag}: NF de cobrança · destinatário ${nfd.razao ? (nfd.doc === "cnpj" ? m(nfd.razao) : "(não é CNPJ)") : "não li"} · valor total ${nfd.valor || "não confere"} (lido ${nfd.valorLido} · maior do quadro ${nfd.maior} · rótulo "${nfd.rotulo}" · candidatos ${JSON.stringify(nfd.cand)}) ${nfd.erro || ""}`);
      await abrirTicket(p, d.ticket_deb);
      const fila = await filaDe(p);
      // etapa pela fila em que o débito está AGORA: Análise de débitos → SIM + PDF; Débitos - Dados de cobrança → valor total + transportadora da NF
      const etapa = FILA_DEB.test(fila) ? 1 : FILA_DADOS.test(fila) ? 2 : 0;
      if (!etapa) { cont.erro++; const m2 = `o débito está na fila "${fila}", não em Análise de débitos nem em Débitos - Dados de cobrança`; log(`${tag}: ${m(m2)}`); await marca("erro", m2); continue; }
      if (etapa === 1 && passou1(d) && !diag) { log(`${tag}: a 1ª ação já foi feita, mas o débito ainda está em Análise de débitos (pulo)`); continue; }
      if (etapa === 2 && !nfd.valor) { cont.erro++; const m2 = `não consegui ler o valor total da NF de cobrança com segurança (lido ${nfd.valorLido}, maior valor do quadro ${nfd.maior})`; log(`${tag}: ${m2}`); await marca("erro", m2); continue; }
      // o que a tela mostra (só textos curtos de botões/rótulos, sem números e sem nomes)
      const estrutura = (onde) => p.evaluate((onde) => { const raiz = onde ? (document.querySelector("[role=dialog], .modal.show, .modal-dialog, .v-dialog--active, .el-dialog") || document.body) : document.body;
        const vis = (e) => e.getBoundingClientRect().width > 0;
        const tx = (sel) => [...new Set([...raiz.querySelectorAll(sel)].filter(vis).map((e) => (e.innerText || e.value || "").trim().replace(/\s+/g, " ")).filter((t) => t && t.length <= 45 && !/\bpor\s+[A-ZÁÉÍÓÚ]/.test(t)))].slice(0, 40);
        const campos = [...raiz.querySelectorAll("input, select, textarea, [role=combobox]")].filter((e) => vis(e) || e.type === "file").map((e) => ({ tag: e.tagName.toLowerCase(), tipo: e.type || "", ph: (e.getAttribute("placeholder") || "").slice(0, 40), nome: (e.name || e.id || "").slice(0, 30) })).slice(0, 20);
        return { dialogo: raiz !== document.body, botoes: tx("button, [role=button], a.btn"), rotulos: tx("label, legend, h1, h2, h3, h4, h5, .modal-title, [role=radio]"), campos }; }, onde).then((o) => JSON.stringify(o).replace(/\d{3,}/g, "#")).catch((e) => "erro " + m(e.message));
      const botao = p.getByRole("button", { name: /executar a[cç][aã]o/i }).first();
      if (!(await botao.count()) || !(await botao.isVisible().catch(() => false))) { log(`${tag}: sem botão "Executar ação" · tela ${await estrutura(false)}`); cont.erro++; await marca("erro", "o débito não tem o botão Executar ação"); continue; }
      await botao.click(); await p.waitForTimeout(2500);
      if (diag) log(`${tag}: etapa ${etapa} · caixinha ${await estrutura(true)}`);
      const cancelar = async () => { const c = p.getByRole("button", { name: /^\s*cancelar\s*$/i }).last(); if (await c.count()) await c.click().catch(() => {}); else await p.keyboard.press("Escape").catch(() => {}); };
      const ancora = etapa === 1 ? p.getByText(PERGUNTA).last() : p.locator('input[name="additionalInfo.value"]').last();
      try { await ancora.waitFor({ timeout: 20000 }); }
      catch { log(`${tag}: a caixinha não é a esperada · ${await estrutura(true)}`); await cancelar(); cont.erro++; await marca("erro", etapa === 1 ? `não apareceu a pergunta "Será debitado da transportadora?"` : "não apareceram os campos Valor e Transportadora"); continue; }
      const caixa = ancora.locator("xpath=ancestor::*[.//textarea and count(.//button) >= 2][1]");
      let tpEscolhida = "";
      if (etapa === 2) {
        // Valor: o total da NF (campo com máscara R$): digita e confere os dígitos
        const val = caixa.locator('input[name="additionalInfo.value"]').first();
        await val.click(); await val.press("Control+A"); await val.press("Backspace"); await val.pressSequentially(nfd.valor, { delay: 40 });
        const dig = (x) => String(x || "").replace(/\D/g, "").replace(/^0+/, "");
        if (dig(await val.inputValue()) !== dig(nfd.valor)) { await val.press("Control+A"); await val.press("Backspace"); await val.pressSequentially(dig(nfd.valor), { delay: 40 }); }
        if (dig(await val.inputValue()) !== dig(nfd.valor)) { log(`${tag}: o campo Valor não aceitou o valor da NF`); await cancelar(); cont.erro++; await marca("erro", "o campo Valor não aceitou o valor da NF"); continue; }
        // Transportadora: a do destinatário da NF de cobrança (react-select: digita e escolhe a opção que bate)
        const sel = caixa.locator("input[id^='react-select'], input.react-select__input, .react-select__input input").first();
        const termos = buscasTransp(nfd.razao, APEL);
        let escolha = null, vistas = [];
        for (const tm of termos) {
          await sel.click(); await sel.press("Control+A"); await sel.press("Backspace"); await sel.pressSequentially(tm, { delay: 60 }); await p.waitForTimeout(1800);
          const ops = (await p.locator(".react-select__option, [id*='react-select'][id*='-option-']").allInnerTexts().catch(() => [])).map((x) => x.trim()).filter(Boolean);
          vistas.push(`${tm} → ${ops.slice(0, 6).join(" | ") || "nada"}`);
          const ok = ops.filter((o) => bateTransp(o, nfd.razao, tm));
          // mesma transportadora com MATRIZ e Filial: o CNPJ do destinatário decide (…/0001-.. = matriz; outro = filial)
          let ok2 = ok;
          if (ok.length > 1 && nfd.cnpj && nfd.cnpj.length === 14) { const matriz = nfd.cnpj.slice(8, 12) === "0001"; ok2 = ok.filter((o) => matriz ? /\bMATRIZ\b/i.test(semAc(o)) : /\bFILIAL\b/i.test(semAc(o)));
            if (matriz && !ok2.length) ok2 = ok.filter((o) => !/\bFILIAL\b/i.test(semAc(o)));   /* sem "MATRIZ" na lista: a que não é filial (ex.: "… Standard") */ if (diag) log(`${tag}: CNPJ da NF é de ${matriz ? "MATRIZ" : "FILIAL"} → ${ok2.length} opção(ões)`); }
          if (ok2.length === 1 || (ok2.length > 1 && ok2.every((o) => semAc(o) === semAc(ok2[0])))) { escolha = ok2[0]; break; }
        }
        if (diag || !escolha) log(`${tag}: transportadora da NF "${m(nfd.razao)}" · opções ${m(vistas.join(" ; ")).slice(0, 80)}${vistas.join(" ; ").length > 80 ? "…" : ""}`);
        if (diag) log(`${tag}: opções vistas: ${vistas.map((v) => v.replace(/\d{3,}/g, "#").slice(0, 160)).join(" ; ")}`);
        if (!escolha) { await cancelar(); cont.erro++; const m2 = `não achei a transportadora "${nfd.razao}" na lista (ou achei mais de uma)`; await marca("erro", m2); continue; }
        await p.locator(".react-select__option, [id*='react-select'][id*='-option-']").filter({ hasText: escolha }).first().click();
        tpEscolhida = escolha; await p.waitForTimeout(800);
      }
      await caixa.locator("input[type=file]").first().setInputFiles(arq); await p.waitForTimeout(3000);
      const txt = caixa.locator("textarea").first(); if (await txt.count()) await txt.fill("Segue em anexo o PDF da NF de cobrança em nome da transportadora.");
      const resumo = etapa === 1 ? `SIM com o PDF da NF ${pdf.num}` : `valor ${nfd.valor} + transportadora ${tpEscolhida} + PDF da NF ${pdf.num}`;
      if (teste) { await cancelar(); cont.ok++; log(`${tag}: teste ok etapa ${etapa} (${etapa === 1 ? "pergunta certa, PDF anexado" : `valor conferido, transportadora "${m(tpEscolhida)}", PDF anexado`}; cliquei Cancelar)`); await marca("teste_ok", `teste ok: ${resumo}`); continue; }
      await caixa.getByRole("button", { name: etapa === 1 ? /^\s*sim\s*$/i : /^\s*atualizar\s*$/i }).first().click();
      await p.waitForTimeout(6000);
      await abrirTicket(p, d.ticket_deb).catch(() => {});
      const depois = await filaDe(p).catch(() => "");
      cont.ok++; log(`${tag}: etapa ${etapa} feita · fila agora "${m(depois)}"`);
      await chamar(`debitos?ticket_rep=eq.${d.ticket_rep}`, "PATCH", { acao_status: etapa === 1 ? "sim_feito" : "feito", acao_msg: `${resumo} · fila agora: ${depois}`.slice(0, 300), acao_em: new Date().toISOString(), acao_por: "robô", fila_deb: depois || d.fila_deb }).catch(() => {});
    } catch (e) { cont.erro++; const m2 = String(e.message || e).split("\n")[0].slice(0, 200); log(`${tag}: erro ${m(m2)}`); await marca("erro", m2); }
  } }));
  log(`debitos-acao: ${cont.ok} ok · ${cont.espera || 0} esperando a NF de cobrança · ${cont.erro} com problema`);
}
