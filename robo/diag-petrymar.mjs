// Diagnóstico do portal do cliente da Petrymar (comprovante de entrega): só estrutura da página, URLs e contagens — nunca dados de cliente.
import { chromium } from "playwright";
import { entrarSupabase, chamar } from "./supa.mjs";
const log = (...a) => console.log(...a.map((x) => String(x).replace(/\d{5,}/g, "#####").replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "<email>")));
const desc = (es) => es.map((e) => `${e.tagName}[${e.type || ""}] ${(e.name || e.id || e.placeholder || e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 25)}`);
await entrarSupabase();
let L = await chamar("comprovante_entrega?select=nf&transp_pedido=ilike.*petrymar*&limit=3").catch(() => []);
if (!L.length) L = await chamar("base_aberta?select=nf&transportadora=ilike.*petrymar*&nf=not.is.null&limit=3").catch(() => []);
log("notas Petrymar para teste:", L.length);
const nav = await chromium.launch();
const pg = await nav.newPage();
pg.on("response", async (r) => {
  const q = r.request(); if (!["xhr", "fetch", "document"].includes(q.resourceType())) return;
  const u = new URL(r.url()); const ct = r.headers()["content-type"] || "";
  let resp = ""; if (/json/.test(ct)) { try { const j = await r.json(); resp = "json:" + (Array.isArray(j) ? `lista ${j.length} ` + Object.keys(j[0] || {}).join(",") : Object.keys(j).join(",")); } catch {} }
  log(`${q.method()} ${u.origin}${u.pathname.replace(/\/[^/]*\d{4,}[^/]*/g, "/<id>")} ?${[...u.searchParams.keys()].join(",")} → ${r.status()} · ${q.resourceType()} · ${ct.split(";")[0]} ${resp.slice(0, 500)}`);
});
await pg.goto("https://cliente.petrymar.com.br/rastrear/remetente", { waitUntil: "networkidle" }).catch((e) => log("erro abrir:", e.message.slice(0, 120)));
await pg.waitForTimeout(3000);
log("url:", new URL(pg.url()).pathname, "· título:", await pg.title());
log("senha na tela:", await pg.locator("input[type=password]").count(), "· captcha:", await pg.locator("iframe[src*=recaptcha], .g-recaptcha, iframe[src*=hcaptcha], iframe[src*=turnstile]").count());
log("campos:", (await pg.$$eval("input,button,select", desc)).join(" | "));
if (await pg.locator("input[type=password]").count()) { log("PRECISA DE LOGIN — parei aqui"); await nav.close(); process.exit(0); }
for (const l of L.slice(0, 1)) {
  const num = String(l.nf).split("-")[0].trim();
  const campo = pg.locator("input[placeholder*=nota i], input[placeholder*=Buscar i], input[type=search]").first();
  if (!(await campo.count())) { log("não achei o campo de busca"); break; }
  await campo.fill(num); await campo.press("Enter"); await pg.waitForTimeout(6000);
  const linhas = pg.locator("table tbody tr, [role=row], .list-item, a[href*=rastre]");
  log("linhas depois da busca:", await linhas.count());
  log("links na lista:", (await pg.$$eval("a[href]", (as) => as.map((a) => a.getAttribute("href").replace(/\d{4,}/g, "<n>")).filter((h) => !/^#|^javascript/.test(h)).slice(0, 30))).join(" | "));
  const linha = pg.locator("table tbody tr, [role=row]").filter({ hasText: num }).first();
  if (!(await linha.count())) { log("nota não apareceu na lista"); break; }
  const [nova] = await Promise.all([pg.context().waitForEvent("page", { timeout: 8000 }).catch(() => null), linha.click()]);
  const p2 = nova || pg; await p2.waitForLoadState("networkidle").catch(() => {}); await p2.waitForTimeout(4000);
  log("tela da nota:", new URL(p2.url()).pathname.replace(/\d{4,}/g, "<n>"), nova ? "(aba nova)" : "(mesma aba)");
  log("botões/links:", (await p2.$$eval("a,button", (es) => es.map((e) => `${e.tagName} "${e.textContent.trim().slice(0, 20)}" ${(e.getAttribute("href") || "").replace(/\d{4,}/g, "<n>").slice(0, 80)}`).filter((t) => /comprov|dacte|xml|fatura/i.test(t)))).join(" | "));
  const cp = p2.locator("a,button").filter({ hasText: /Comprovante/i }).first();
  if (await cp.count()) {
    const [dl, pop] = await Promise.all([p2.waitForEvent("download", { timeout: 10000 }).catch(() => null), p2.context().waitForEvent("page", { timeout: 10000 }).catch(() => null), cp.click()]);
    if (dl) { const f = await dl.path(); const { statSync } = await import("node:fs"); log("download:", dl.suggestedFilename().replace(/\d{4,}/g, "<n>"), statSync(f).size, "bytes"); }
    if (pop) { await pop.waitForLoadState().catch(() => {}); log("abriu aba:", new URL(pop.url()).origin + new URL(pop.url()).pathname.replace(/\d{4,}/g, "<n>")); }
    if (!dl && !pop) log("clique no Comprovante não baixou nem abriu aba");
  } else log("sem botão Comprovante nessa nota");
}
await nav.close();
