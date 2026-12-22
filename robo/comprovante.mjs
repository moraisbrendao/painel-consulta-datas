// Severino › Comprovante de entrega (Brenda 15/12): para cada nota da planilha de tickets "Solicitação de comprovante de entrega",
// olha o rastreio da transportadora (redespacho, se tiver) e, se o SSW mostrar o link "Comprovante", baixa a imagem do canhoto
// e guarda no bucket "barrar" (pasta comprovantes/). Sem comprovante → o painel monta a mensagem de cobrança por transportadora.
// Só LÊ o rastreio: não mexe no 360, no portal nem na Intelipost. Logs públicos: só contagens (nada de NF, nome ou endereço).
import { createHash } from "node:crypto";
import { rastrear } from "./barrar.mjs";

const SEM_NOME = /^\s*(n[aã]o\s+informad|-+\s*$|sem\b|n\/?a\s*$)/i;
const hash = (t) => createHash("sha256").update(String(t)).digest("hex").slice(0, 20);

// página de detalhe do SSW → link "Comprovante" (relativo a /2/) → página com <img> do canhoto → imagem
async function baixarComprovante(html, R) {
  const det = (html.match(/<a [^>]*href=['"]([^'"]+)['"][^>]*>\s*(?:<u>)?\s*Comprovante/i) || [])[1];
  if (!det) return null;
  const base = "https://ssw.inf.br/2/ssw_SSWDetalhado";
  const u = new URL(det.replace(/&amp;/g, "&"), base).href;
  const pg = await R.pagina(u, { headers: { Referer: base } }); await new Promise((ok) => setTimeout(ok, 2000));
  if (pg.status !== 200) throw new Error("página do comprovante " + pg.status);
  const src = (pg.txt.match(/<img [^>]*src=["']([^"']+)["']/i) || [])[1];
  if (!src) throw new Error("página do comprovante sem imagem");
  const iu = new URL(src.replace(/&amp;/g, "&"), pg.url || u).href;
  const r = await fetch(iu, { redirect: "follow", headers: { "User-Agent": "Mozilla/5.0", Referer: u } }); await new Promise((ok) => setTimeout(ok, 1500));
  if (!r.ok) throw new Error("imagem " + r.status);
  const tipo = (r.headers.get("content-type") || "image/jpeg").split(";")[0].trim();
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length < 800) throw new Error("imagem vazia");
  return { buf, tipo: /^image\//.test(tipo) ? tipo : "image/jpeg" };
}

export async function conferirComprovantes({ chamar, log, subirArquivo, R, limite = 400 }) {
  if (R.carregarSenhasDB) await R.carregarSenhasDB();
  const L = [];
  for (let de = 0; ; de += 1000) { const P = await chamar(`comprovante_entrega?select=*&na_planilha=eq.true&or=(status.is.null,status.neq.feito)&tem_comprovante=not.is.true&order=ticket_criado.asc.nullslast&limit=1000&offset=${de}`); L.push(...P); if (P.length < 1000) break; }
  const info = (await chamar("comprovante_info?select=enviado_em&limit=1").catch(() => []))[0] || {};
  const envio = Date.parse(info.enviado_em || "") || 0;
  // reconfere: nunca conferida, planilha nova, ou mais de 6 h (o comprovante pode aparecer depois)
  const falta = L.filter((x) => process.env.TRANSP === "forcar" || !x.conferido_em || (R.EH_FORMATO && R.EH_FORMATO.test(String(x.transp_pedido || "")) && !(x.rastreio && x.rastreio.fonte === "Formato" && !/^Formato: /.test(x.comprovante_msg || ""))) || (/rajlog/i.test(String(x.transp_pedido || "")) && !(x.rastreio && x.rastreio.fonte === "Rajlog" && !/^Rajlog: /.test(x.comprovante_msg || ""))) || Date.parse(x.conferido_em) < envio || Date.now() - Date.parse(x.conferido_em) > 6 * 3600e3).slice(0, limite);
  log(`Comprovante de entrega: ${L.length} nota(s) sem comprovante na planilha · ${falta.length} para olhar agora`);
  const soma = {}; const conta = (k) => { soma[k] = (soma[k] || 0) + 1; };
  for (const x of falta) {
    const alvo = SEM_NOME.test(String(x.transp_pedido || "")) ? "" : String(x.transp_pedido || "").trim();
    const campos = { conferido_em: new Date().toISOString() };
    try {
      if (!alvo) { campos.rastreio = { situacao: null, fonte: null, sem_transp: true }; campos.tem_comprovante = false; campos.comprovante_msg = "Planilha sem transportadora (nem redespacho)."; conta("sem transportadora"); }
      else {
        // Formato (Brenda 22/12): o canhoto fica na Consulta NF do site da Formato (login do cliente)
        // Rajlog (Brenda 22/12): foto do comprovante no Rastreio por NF do migmaone (login do cliente)
        const ehRaj = /rajlog/i.test(alvo) && R.rajlogComprovante;
        if ((R.formatoComprovante && R.EH_FORMATO.test(alvo)) || ehRaj) {
          const nomeF = ehRaj ? "Rajlog" : "Formato";
          const f = ehRaj ? await R.rajlogComprovante(x.nf) : await R.formatoComprovante(x.nf);
          campos.rastreio = { situacao: (f.sit && f.sit.situacao) || null, fonte: nomeF, evento: (f.sit && f.sit.ultimo_evento) || null, data_evento: (f.sit && f.sit.data_evento) || null, transp: nomeF, alvo };
          conta(`${nomeF}: ${f.erro ? "erro" : (f.sit && f.sit.situacao) || "—"}`); if (f.info) log(`  ${nomeF}:`, f.info);
          if (f.img) { const ext = f.img.tipo === "image/png" ? "png" : f.img.tipo === "image/gif" ? "gif" : "jpg";
            campos.comprovante_path = await subirArquivo("barrar", `comprovantes/${hash(x.nf + "|" + Date.now())}.${ext}`, f.img.buf, f.img.tipo);
            campos.tem_comprovante = true; campos.comprovante_msg = ehRaj ? "Comprovante no Rastreio por NF da Rajlog (migmaone)." : "Comprovante na Consulta NF da Formato."; conta("COM comprovante"); }
          else { campos.tem_comprovante = false; campos.comprovante_msg = f.erro ? nomeF + ": " + f.erro + "." : (f.sit && f.sit.situacao === "sem cte") ? `A ${nomeF} não achou a nota no rastreio.` : `O rastreio da ${nomeF} ainda não mostra o comprovante.`; conta("sem comprovante"); }
          await chamar(`comprovante_entrega?nf=eq.${encodeURIComponent(x.nf)}`, "PATCH", campos).catch((e) => { log("gravar:", String(e.message).slice(0, 100)); conta("erro ao gravar"); });
          await new Promise((ok) => setTimeout(ok, 1500)); continue;
        }
        const r = await rastrear({ ...x, transp_pedido: alvo }, R);
        campos.rastreio = { situacao: r.situacao || null, fonte: r.fonte || null, evento: r.evento || null, data_evento: r.data_evento || null, transp: r.transp || null, alvo };
        conta(`rastreio ${r.fonte || "nenhum"}: ${r.situacao || "—"}${/permiss|sem cte/.test(r.situacao || "") ? " (" + alvo.split(/\s+/).slice(0, 2).join(" ") + ")" : ""}`);
        let img = null;
        if (r.fonte === "SSW" && r._html) img = await baixarComprovante(r._html, R).catch((e) => { campos.comprovante_msg = "O SSW tem o link do comprovante, mas não abriu (" + String(e.message).slice(0, 80) + ")."; conta("link do comprovante com erro"); return null; });
        if (img) {
          const ext = img.tipo === "image/png" ? "png" : img.tipo === "image/gif" ? "gif" : "jpg";
          campos.comprovante_path = await subirArquivo("barrar", `comprovantes/${hash(x.nf + "|" + Date.now())}.${ext}`, img.buf, img.tipo);
          campos.tem_comprovante = true; campos.comprovante_msg = `Comprovante no rastreio (${r.fonte}).`; conta("COM comprovante");
        } else {
          campos.tem_comprovante = false;
          if (!campos.comprovante_msg) campos.comprovante_msg = r.fonte === "SSW" ? (/^(sem cte|sem nf|sem permissao)$/.test(r.situacao || "") ? "Nada no rastreio do SSW." : "O rastreio do SSW não tem comprovante.") : r.fonte ? `O rastreio da ${r.fonte} não mostra comprovante.` : "Nada no rastreio.";
          conta("sem comprovante");
        }
      }
    } catch (e) { campos.comprovante_msg = "Erro ao olhar o rastreio: " + String(e.message).split("\n")[0].replace(/\d{4,}/g, "#").slice(0, 120); conta("erro"); }
    await chamar(`comprovante_entrega?nf=eq.${encodeURIComponent(x.nf)}`, "PATCH", campos).catch((e) => { log("gravar:", String(e.message).slice(0, 100)); conta("erro ao gravar"); });
  }
  log("Comprovante de entrega:", Object.entries(soma).map(([k, v]) => `${k} ${v}`).join(" · ") || "nada");
}
