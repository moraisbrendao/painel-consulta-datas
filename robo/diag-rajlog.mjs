// Diagnóstico do rastreio da Rajlog (migmaone.com.br, Brenda 22/12): login 1 vez (segredos RAJLOG_USUARIO/SENHA),
// estrutura da tela e chamadas de rede (caminhos mascarados) — nunca dados de cliente nos logs.
import { chromium } from "playwright";
import { entrarSupabase, chamar } from "./supa.mjs";
const masc = (x) => String(x).replace(/\d{3,}/g, "#").replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "<email>").replace(/[0-9a-f]{8}-[0-9a-f-]{20,}/gi, "<id>");
const log = (...a) => console.log(...a.map(masc));
const { RAJLOG_USUARIO: US, RAJLOG_SENHA: SE } = process.env;
if (!US || !SE) { log("faltam os segredos RAJLOG_USUARIO / RAJLOG_SENHA"); process.exit(0); }
await entrarSupabase();
const T = await chamar("base_pedidos?select=nf,status_intelipost&transportadora=ilike.*rajlog*&status_intelipost=ilike.entreg*&nf=not.is.null&order=data_entrega.desc.nullslast&limit=3").catch((e) => { log("base erro", e.message.slice(0, 80)); return []; });
log("NFs Rajlog entregues na base para testar:", T.length);
const nav = await chromium.launch(); const ctx = await nav.newContext(); const pg = await ctx.newPage();
const rede = new Map();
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
for (const t of T.slice(0, 2)) {
  const num = String(t.nf).split("-")[0].trim();
  const campo = pg.locator("input[placeholder*=NF i], input[placeholder*=chave i]").first();
  if (!(await campo.count())) { log("sem campo de NF na tela"); break; }
  await campo.fill(num); await Promise.all([pg.waitForLoadState("networkidle").catch(() => {}), pg.locator("button:has-text('Rastrear'), button:has-text('Buscar')").first().click().catch(() => campo.press("Enter"))]);
  await pg.waitForTimeout(4000);
  const txt = await pg.locator("body").innerText();
  log("resultado: entregue?", /entregue/i.test(txt) ? "sim" : "não", "· 'Comprovante de entrega'?", /comprovante de entrega/i.test(txt) ? "sim" : "não", "· não encontrada?", /n[ãa]o (foi )?encontrad|nenhum/i.test(txt) ? "sim" : "não");
  log("imagens:", (await pg.$$eval("img", (es) => es.map((e) => `${(e.getAttribute("src") || "").replace(/^data:([^;,]+).*/, "data:$1").slice(0, 90)} ${e.naturalWidth}x${e.naturalHeight}`))).join(" | "));
  log("botões/links do comprovante:", (await pg.$$eval("a, button", (es) => es.filter((e) => /comprovante|baixar|download|ver/i.test(e.textContent)).map((e) => `${e.tagName}|${e.textContent.trim().slice(0, 30)}|${(e.getAttribute("href") || "").slice(0, 90)}`))).join(" | "));
}
log("rede (chamadas):"); [...rede].slice(0, 40).forEach(([k, v]) => log("  ", v, "×", k));
await nav.close();
