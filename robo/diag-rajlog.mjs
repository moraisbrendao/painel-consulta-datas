// Diagnóstico do rastreio da Rajlog (migmaone.com.br, Brenda 22/12): login 1 vez (segredos RAJLOG_USUARIO/SENHA),
// estrutura da tela e chamadas de rede (caminhos mascarados) — nunca dados de cliente nos logs.
import { chromium } from "playwright";
import { entrarSupabase, chamar } from "./supa.mjs";
const masc = (x) => String(x).replace(/\d{3,}/g, "#").replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "<email>").replace(/[0-9a-f]{8}-[0-9a-f-]{20,}/gi, "<id>");
const log = (...a) => console.log(...a.map(masc));
const { RAJLOG_USUARIO: US, RAJLOG_SENHA: SE } = process.env;
if (!US || !SE) { log("faltam os segredos RAJLOG_USUARIO / RAJLOG_SENHA"); process.exit(0); }
await entrarSupabase();
let T = await chamar("conferencia_ssw?select=nf&transportadora=ilike.*rajlog*&situacao=eq.entregue&nf=not.is.null&limit=3").catch((e) => { log("base erro", e.message.slice(0, 80)); return []; });
log("NFs Rajlog entregues na base para testar:", T.length);
const nav = await chromium.launch(); const ctx = await nav.newContext(); const pg = await ctx.newPage();
const rede = new Map(), urlsDeliv = [];
pg.on("request", (q) => { if (/\/api\/tower\//.test(q.url())) urlsDeliv.push(q.url()); });
pg.on("response", (r) => { const q = r.request(); if (!["xhr", "fetch", "document"].includes(q.resourceType())) return; let u; try { u = new URL(r.url()); } catch (_) { return; }
  const k = `${q.method()} ${u.host}${u.pathname.replace(/\/\d+/g, "/#").replace(/\/[0-9a-f-]{20,}/gi, "/<id>")} → ${r.status()} ${(r.headers()["content-type"] || "").split(";")[0]}`; rede.set(k, (rede.get(k) || 0) + 1); });
await pg.goto("https://migmaone.com.br/tower/entregas", { waitUntil: "networkidle", timeout: 60000 }).catch((e) => log("abrir erro:", e.message.slice(0, 80)));
log("url inicial:", new URL(pg.url()).pathname);
log("campos:", (await pg.$$eval("input,button,select", (es) => es.map((e) => `${e.tagName}[${e.type || ""}] name=${e.name || ""} id=${e.id || ""} ph=${(e.placeholder || "").slice(0, 30)} txt=${(e.textContent || e.value || "").trim().slice(0, 20)}`))).join(" | ").slice(0, 1500));
log("captcha?", await pg.locator("iframe[src*=recaptcha], iframe[src*=hcaptcha], .g-recaptcha, .h-captcha, [class*=turnstile], iframe[src*=turnstile]").count());
const senha = pg.locator("input[type=password]");
if (await senha.count()) {
  const user = pg.locator("input[type=email], input[name*=user i], input[name*=login i], input[name*=email i], input[type=text]").first();
  await user.fill(US); await senha.first().fill(SE);
  const bt = pg.locator("button[type=submit], input[type=submit]").first();
  await Promise.all([pg.waitForLoadState("networkidle").catch(() => {}), (await bt.count()) ? bt.click() : senha.first().press("Enter")]);
  await pg.waitForTimeout(5000);
  log("depois do login:", new URL(pg.url()).pathname, "· ainda tem senha na tela:", (await pg.locator("input[type=password]:visible").count()) ? "sim" : "não");
  log("mensagens:", (await pg.locator("[role=alert], .error, .alert, .toast").allInnerTexts().catch(() => [])).join(" | ").slice(0, 200));
}
for (const caminho of ["/tower/entregas", "/tower/rastreio"]) {
  await pg.goto("https://migmaone.com.br" + caminho, { waitUntil: "networkidle", timeout: 60000 }).catch(() => {});
  log(caminho, "→", new URL(pg.url()).pathname, "· inputs:", (await pg.$$eval("input", (es) => es.map((e) => `${e.type}|${(e.placeholder || "").slice(0, 40)}`))).join(" ; "));
}
// Rastreio por NF: procura o link no menu
const lk = await pg.$$eval("a[href]", (as) => as.map((a) => `${a.textContent.trim().slice(0, 25)}=${a.getAttribute("href")}`)); log("links do menu:", lk.slice(0, 30).join(" | "));
const rastreio = lk.map((x) => x.split("=")).find(([t]) => /rastreio por nf/i.test(t));
if (rastreio) await pg.goto(new URL(rastreio[1], "https://migmaone.com.br").href, { waitUntil: "networkidle" }).catch(() => {});
log("tela de rastreio:", new URL(pg.url()).pathname);
// amostra pela tabela da tela Entregas (NF em azul + situação)
await pg.goto("https://migmaone.com.br/tower/entregas", { waitUntil: "networkidle", timeout: 60000 }).catch(() => {}); await pg.waitForTimeout(3000);
const linhas = await pg.$$eval("table tr", (trs) => trs.map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent.trim())).filter((c) => c.length >= 7));
const ix = linhas.length ? linhas[0].findIndex((c, i) => i > 3 && /tr[aâ]nsito|entregue|pend|agend|expedi|ct-?e/i.test(c)) : -1;
log("tabela Entregas: linhas", linhas.length, "· situações:", JSON.stringify(linhas.reduce((m, c) => { const k = (c.find((y) => /^(entregue|em tr[aâ]nsito|.*agend.*|sem ct-?e|expedid.*|saiu.*)$/i.test(y)) || "?"); m[k] = (m[k] || 0) + 1; return m; }, {})));
const entL = linhas.filter((c) => c.some((y) => /^entregue$/i.test(y)));
let T2 = entL.slice(0, 2).map((c) => ({ nf: c[0].replace(/\D/g, "") }));
if (!T2.length) { await pg.locator("button:has-text('Mês passado')").first().click().catch(() => {}); await pg.waitForTimeout(4000);
  const l2 = await pg.$$eval("table tr", (trs) => trs.map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent.trim())).filter((c) => c.length >= 7));
  T2 = l2.filter((c) => c.some((y) => /^entregue$/i.test(y))).slice(0, 2).map((c) => ({ nf: c[0].replace(/\D/g, "") })); log("mês passado: linhas", l2.length, "· entregues", T2.length); }
log("parâmetros do deliveries:", [...new Set(urlsDeliv.map((u) => [...new URL(u).searchParams.keys()].join("&")))].join(" || "));
await pg.goto("https://migmaone.com.br/tower/rastreio", { waitUntil: "networkidle", timeout: 60000 }).catch(() => {});
// amostra pela própria lista da Rajlog (api/tower/deliveries): só a estrutura nos logs
const api = await pg.evaluate(async () => { const r = await fetch("/api/tower/deliveries"); return { st: r.status, j: await r.json().catch(() => null) }; }).catch((e) => ({ st: String(e.message).slice(0, 60) }));
const arr = api.j ? (Array.isArray(api.j) ? api.j : Object.values(api.j).find(Array.isArray) || []) : [];
log("deliveries:", api.st, "· topo:", api.j && !Array.isArray(api.j) ? Object.keys(api.j).join(",") : "array", "· itens:", arr.length, "· campos:", arr[0] ? Object.keys(arr[0]).join(",") : "");
const entregues = arr.filter((x) => /entreg|deliver/i.test(JSON.stringify(Object.values(x).filter((v) => typeof v === "string" && v.length < 30))));
log("itens com cara de entregue:", entregues.length);
const nfDe = (x) => { const k = Object.keys(x).find((k) => /^(nf|nota|numero_?nf|invoice|numeroNota|nf_numero)$/i.test(k)); return k ? String(x[k]) : null; };
T = T2.filter((x) => x.nf);
log("NFs da lista para testar:", T.length);
for (const t of T.slice(0, 2)) {
  const num = String(t.nf).split("-")[0].trim();
  const campo = pg.locator("input[placeholder*=NF i], input[placeholder*=chave i]").first();
  if (!(await campo.count())) { log("sem campo de NF na tela"); break; }
  await campo.fill(num); await Promise.all([pg.waitForLoadState("networkidle").catch(() => {}), pg.locator("button:has-text('Rastrear'), button:has-text('Buscar')").first().click().catch(() => campo.press("Enter"))]);
  await pg.waitForTimeout(4000);
  const txt = await pg.locator("body").innerText();
  log("resultado: entregue?", /entregue/i.test(txt) ? "sim" : "não", "· 'Comprovante de entrega'?", /comprovante de entrega/i.test(txt) ? "sim" : "não", "· não encontrada?", /n[ãa]o (foi )?encontrad|nenhum/i.test(txt) ? "sim" : "não");
  log("imagens:", (await pg.$$eval("img", (es) => es.map((e) => `${(e.getAttribute("src") || "").replace(/^data:([^;,]+).*/, "data:$1").slice(0, 90)} ${e.naturalWidth}x${e.naturalHeight}`))).join(" | "));
  log("api depois da busca:", [...new Set(urlsDeliv.slice(-6).map((u) => { const x = new URL(u); return x.pathname.replace(/\/\d+/g, "/#") + "?" + [...x.searchParams.keys()].join("&"); }))].join(" || "));
  log("chamadas depois da busca:", [...rede.keys()].filter((k) => /api\//.test(k)).slice(-8).join(" || "));
  // detalhe pela API que a própria tela usa: estrutura das chaves + campos com cara de comprovante
  const detU = [...urlsDeliv].reverse().find((u) => /\/api\/tower\/deliveries\/[^/?]+\?/.test(u) && !/lookup/.test(u));
  if (detU) { const j = await pg.evaluate(async (u) => { const r = await fetch(u); return { st: r.status, j: await r.json().catch(() => null) }; }, detU).catch(() => null);
    const chaves = []; const anda = (o, p, n) => { if (n > 4 || !o || typeof o !== "object") return; for (const [k, v] of Object.entries(o)) { const q = p ? p + "." + k : k;
        if (v && typeof v === "object") { chaves.push(q + (Array.isArray(v) ? "[]" : "{}")); anda(Array.isArray(v) ? v[0] : v, q + (Array.isArray(v) ? "[0]" : ""), n + 1); } else chaves.push(q + ":" + typeof v); } };
    anda(j && j.j, "", 0);
    log("detalhe:", j && j.st, "· chaves:", chaves.join(",").slice(0, 2500));
    const fotos = []; const acha = (o, p, n) => { if (n > 5 || !o || typeof o !== "object") return; for (const [k, v] of Object.entries(o)) { const q = p ? p + "." + k : k;
        if (typeof v === "string" && (/comprov|pod|foto|imag|canhot|anexo|arquivo|url|file|assin/i.test(k) || /^(https?:|\/api\/|data:image)/.test(v))) fotos.push(`${q}=${v.replace(/^data:([^;,]+).*/, "data:$1 (" + v.length + " chars)").replace(/[0-9a-f]{8,}/gi, "<id>").replace(/\d{3,}/g, "#").slice(0, 120)}`);
        else if (v && typeof v === "object") acha(v, q, n + 1); } };
    acha(j && j.j, "", 0); log("campos de comprovante:", fotos.join(" | ") || "nenhum"); }
  log("todos os botões:", (await pg.$$eval("a, button, [role=button]", (es) => es.map((e) => (e.textContent || "").trim().slice(0, 30)).filter(Boolean))).slice(0, 40).join(" | "));
  log("botões/links do comprovante:", (await pg.$$eval("a, button", (es) => es.filter((e) => /comprovante|baixar|download|ver/i.test(e.textContent)).map((e) => `${e.tagName}|${e.textContent.trim().slice(0, 30)}|${(e.getAttribute("href") || "").slice(0, 90)}`))).join(" | "));
}
// procura entregas com comprovante (delivery.proof / ssw.proofUrl) entre as entregues da tabela, pela API da tela
{ const lk = urlsDeliv.find((u) => /deliveries\/lookup/.test(u)); const emp = lk ? new URL(lk).searchParams.get("empresa") : null; let com = 0, sem = 0;
  for (const c of entL.slice(0, 15)) { const q = c[0].replace(/\D/g, ""); if (!q || !emp) break;
    const j = await pg.evaluate(async ([emp, q]) => { const r = await fetch(`/api/tower/deliveries/lookup?empresa=${encodeURIComponent(emp)}&q=${encodeURIComponent(q)}`); const a = await r.json().catch(() => null);
      const lista = Array.isArray(a) ? a : a && (a.items || a.results || a.deliveries || (a.delivery ? [a.delivery] : a.id ? [a] : [])) || [];
      const id = lista[0] && (lista[0].id || lista[0].key); if (!id) return { lk: a ? Object.keys(a).join(",") : "?" };
      const d = await (await fetch(`/api/tower/deliveries/${encodeURIComponent(id)}?empresa=${encodeURIComponent(emp)}`)).json().catch(() => null); return { d }; }, [emp, q]).catch((e) => ({ err: String(e.message).slice(0, 60) }));
    if (!j.d) { log("lookup sem id:", j.lk || j.err); continue; }
    const pr = j.d.delivery && j.d.delivery.proof, su = j.d.delivery && j.d.delivery.ssw && j.d.delivery.ssw.proofUrl;
    if (!pr && !su) { sem++; continue; } com++;
    const forma = (v) => typeof v === "string" ? v.replace(/^data:([^;,]+).*/, "data:$1").replace(/[0-9a-f]{8,}/gi, "<id>").replace(/\d{3,}/g, "#").slice(0, 120) : typeof v;
    log("COM comprovante · campos do proof:", pr && typeof pr === "object" ? Object.entries(pr).map(([k, v]) => `${k}:${typeof v}${k === "hasPhoto" ? "=" + v : ""}`).join(" , ") : typeof pr, "· ssw.proofUrl:", typeof su);
    if (pr && pr.hasPhoto) { const imgs = []; const h = (r) => { const t = r.request().resourceType(); if (["image", "xhr", "fetch"].includes(t)) imgs.push(`${t} ${r.request().method()} ${new URL(r.url()).pathname.replace(/[0-9a-f]{8,}/gi, "<id>").replace(/\d{3,}/g, "#")} → ${r.status()} ${(r.headers()["content-type"] || "").split(";")[0]} ${r.headers()["content-length"] || ""}`); };
      pg.on("response", h); const campo = pg.locator("input[placeholder*=NF i], input[placeholder*=chave i]").first();
      await campo.fill(q); await Promise.all([pg.waitForLoadState("networkidle").catch(() => {}), pg.locator("button:has-text('Rastrear')").first().click().catch(() => campo.press("Enter"))]); await pg.waitForTimeout(5000);
      log("  imagens na tela:", (await pg.$$eval("img", (es) => es.map((e) => `${(e.getAttribute("src") || "").replace(/^data:([^;,]+).*/, "data:$1").replace(/[0-9a-f]{8,}/gi, "<id>").replace(/\d{3,}/g, "#").slice(0, 100)} ${e.naturalWidth}x${e.naturalHeight}`))).join(" | "));
      const ver = pg.locator("a:has-text('Ver comprovante'), button:has-text('Ver comprovante')").first();
      if (await ver.count()) { log("  botão Ver comprovante: href", ((await ver.getAttribute("href")) || "").replace(/[0-9a-f]{8,}/gi, "<id>").replace(/\d{3,}/g, "#").slice(0, 100)); }
      log("  rede da tela:", imgs.slice(-15).join(" || ")); pg.off("response", h); }
    if (com >= 2) break; await pg.waitForTimeout(800); }
  log(`entregues olhadas: com comprovante ${com} · sem ${sem}`); }
log("rede (chamadas):"); [...rede].slice(0, 40).forEach(([k, v]) => log("  ", v, "×", k));
await nav.close();
