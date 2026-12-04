// Integrações (Brenda 04/12): token de leitura para parceiros (Scallia) consultarem os pedidos pela rpc api_pedidos (parte 127).
// Só administradores. O token aparece UMA vez ao gerar; no banco fica só o sha256.
(function () {
  const $ = (id) => document.getElementById(id);
  if (!$("pagina-integracoes")) return;
  const sb = () => window.__sb, CFG = window.PAINEL_CONFIG || {};
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const dt = (v) => (v ? new Date(v).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—");
  const toast = (m, erro) => { const t = $("toast"); if (!t) return; t.textContent = m; t.classList.toggle("erro", !!erro); t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 3500); };
  const URL_API = `${CFG.SUPABASE_URL}/rest/v1/rpc/api_pedidos`;
  const CAMPOS = [["pedido", "Número do pedido (Intelipost)"], ["nf", "NF-série da venda"], ["canal / origem", "Canal de venda e origem (ex.: Dropshipping)"], ["uf / cidade", "Destino (sem endereço)"],
    ["transportadora / redespacho", "Transportadora do pedido e de redespacho"], ["status_intelipost / micro_status", "Status atual na Intelipost"],
    ["data_criacao / data_expedicao / prometido / previsao_atual / data_entrega", "Datas do pedido"], ["range_atrasos", "Faixa de atraso (ex.: VENCIDO 1-5 dias)"], ["nova_data", "Nova data combinada pela Logística"],
    ["rastreio", "Conferência do rastreio: situação (entregue / não entregue / sem CT-e), último evento, datas, previsão, fonte"],
    ["reposicoes", "Tickets de reposição da NF: tipo (Total/Parcial), motivo, fila, status e a nova NF emitida (se houver)"],
    ["ocorrencias", "Ocorrências no portal: motivo, status e de quem foi a última mensagem (sem o texto)"],
    ["barrar_entrega", "Pedido de barrar entrega: ticket, sugestão do robô, decisão e envio ao portal"]];
  const exemplo = () => `Endereço:  ${URL_API}
Cabeçalhos:
  apikey: ${CFG.SUPABASE_ANON_KEY}
  Content-Type: application/json
Corpo (1ª página):       {"p_token": "SEU_TOKEN", "p_depois": "", "p_limite": 500}
Corpo (página seguinte): {"p_token": "SEU_TOKEN", "p_depois": "<valor de proximo>", "p_limite": 500}
Corpo (um pedido ou NF): {"p_token": "SEU_TOKEN", "p_busca": "1977-35"}
Resposta: {"pedidos": [...], "quantidade": 500, "proximo": "...", "base_atualizada_em": "...", "gerado_em": "..."}`;
  $("it-exemplo").textContent = exemplo();
  $("it-campos").innerHTML = CAMPOS.map(([c, d]) => `<tr><td><code>${esc(c)}</code></td><td>${esc(d)}</td></tr>`).join("");

  async function listar() {
    const { data, error } = await sb().rpc("api_token_listar");
    if (error) { $("it-lista").innerHTML = `<tr><td colspan="6">${/api_token_listar/.test(error.message || "") ? "Falta rodar a parte-127.sql no Supabase." : esc(error.message)}</td></tr>`; return; }
    $("it-lista").innerHTML = (data || []).map((t) => `<tr><td><b>${esc(t.nome)}</b><br><small>por ${esc(t.criado_por || "—")}</small></td><td>${dt(t.criado_em)}</td><td>${dt(t.ultimo_uso)}</td><td>${Number(t.usos || 0).toLocaleString("pt-BR")}</td>` +
      `<td>${t.revogado_em ? `<span class="it-rev">Revogado em ${dt(t.revogado_em)}</span>` : `<span class="it-ok">Ativo</span>`}</td><td>${t.revogado_em ? "" : `<button class="btn contorno mini" data-it-rev="${t.id}" type="button">Revogar</button>`}</td></tr>`).join("") || `<tr><td colspan="6">Nenhum token ainda.</td></tr>`;
  }
  $("it-gerar").addEventListener("click", async () => {
    const nome = $("it-nome").value.trim(); if (!nome) return toast("Dê um nome ao acesso (ex.: Scallia).", true);
    const { data, error } = await sb().rpc("api_token_gerar", { p_nome: nome }); if (error) return toast(error.message, true);
    $("it-novo").hidden = false; $("it-tk").value = data;
    $("it-novo").innerHTML = `<b>Token de ${esc(nome)}</b> (aparece só agora: copie e mande ao parceiro por um canal seguro):<div class="it-tok"><code>${esc(data)}</code><button class="btn amarelo mini" id="it-cp-tok" type="button">⧉ Copiar</button></div>`;
    $("it-cp-tok").onclick = () => navigator.clipboard.writeText(data).then(() => toast("Token copiado."));
    $("it-nome").value = ""; listar();
  });
  document.addEventListener("click", async (e) => { const b = e.target.closest("[data-it-rev]"); if (!b) return;
    if (!confirm("Revogar este token? O parceiro perde o acesso na hora.")) return;
    const { error } = await sb().rpc("api_token_revogar", { p_id: Number(b.dataset.itRev) }); if (error) return toast(error.message, true); toast("Token revogado."); listar(); });
  $("it-copiar").addEventListener("click", () => navigator.clipboard.writeText("Integração E-loggia (Multimóveis), leitura dos pedidos\n\n" + exemplo() + "\n\nCampos de cada pedido:\n" + CAMPOS.map(([c, d]) => `- ${c}: ${d}`).join("\n")).then(() => toast("Instruções copiadas (sem o token).")));
  $("it-testar").addEventListener("click", async () => {
    const tk = $("it-tk").value.trim(); if (!tk) return toast("Cole um token.", true);
    const busca = $("it-busca").value.trim(), corpo = busca ? { p_token: tk, p_busca: busca } : { p_token: tk, p_depois: "", p_limite: 3 };
    $("it-resp").hidden = false; $("it-resp").textContent = "Consultando…";
    try { const r = await fetch(URL_API, { method: "POST", headers: { apikey: CFG.SUPABASE_ANON_KEY, "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
      const j = await r.json(); $("it-resp").textContent = `HTTP ${r.status}\n` + JSON.stringify(j, null, 2).slice(0, 20000); } catch (err) { $("it-resp").textContent = "Erro: " + err.message; }
  });
  new MutationObserver(() => { if (!$("pagina-integracoes").hidden && sb()) listar(); }).observe($("pagina-integracoes"), { attributes: true, attributeFilter: ["hidden"] });
})();
