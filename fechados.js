// 🔍 Conferência SSW › consultar NF entregue/cancelada (Brenda 14/12): campo simples que abre a mesma janela da busca do topo
(function () {
  const $ = (id) => document.getElementById(id);
  function montar() {
    const ancora = $("cf-cards"); if (!ancora || $("fc-form")) return;
    const f = document.createElement("form"); f.id = "fc-form"; f.className = "cartao fc-form"; f.autocomplete = "off";
    f.innerHTML = `<b>🔍 Consultar NF entregue ou cancelada na Intelipost</b>
      <input id="fc-nf" type="search" placeholder="NF (com ou sem série) ou pedido" aria-label="NF ou pedido"><button class="btn amarelo" type="submit">Consultar</button>`;
    ancora.after(f);
    f.addEventListener("submit", (e) => { e.preventDefault(); const v = $("fc-nf").value.trim(); if (!v) return;
      const t = $("topo-busca-txt"), tf = $("topo-busca"); if (!t || !tf) return; t.value = v; tf.requestSubmit(); });
  }
  const ini = () => { if (!$("cf-cards")) return setTimeout(ini, 1000); montar(); };
  ini();
})();
