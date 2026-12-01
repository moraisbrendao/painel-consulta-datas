// Largura das colunas ajustável (Brenda 01/12): arrastar a borda direita do título da coluna; fica salva neste navegador.
// Duplo clique na alça volta a largura automática da tabela.
(function () {
  const TABELAS = ["linhas", "c-linhas", "d-linhas", "rt-linhas", "ra-linhas"];
  const chave = (id) => "painel.colunas." + id;
  const ler = (id) => { try { return JSON.parse(localStorage.getItem(chave(id)) || "null"); } catch (e) { return null; } };
  const gravar = (id, v) => { try { v ? localStorage.setItem(chave(id), JSON.stringify(v)) : localStorage.removeItem(chave(id)); } catch (e) {} };
  function ths(tb) { const t = tb.closest("table"); const tr = t && t.tHead && t.tHead.rows[t.tHead.rows.length - 1]; return tr ? [...tr.cells] : []; }
  function aplicar(id, larg) {
    const tb = document.getElementById(id); if (!tb) return;
    const t = tb.closest("table"), cs = ths(tb);
    if (!larg || larg.length !== cs.length) { t.classList.remove("col-fixa"); t.style.width = ""; cs.forEach((th) => { th.style.width = ""; }); return; }
    t.classList.add("col-fixa");
    cs.forEach((th, i) => { th.style.width = larg[i] + "px"; });
    t.style.width = larg.reduce((a, b) => a + b, 0) + "px";
  }
  function montar(id) {
    const tb = document.getElementById(id); if (!tb) return;
    const cs = ths(tb); if (!cs.length || cs[0].querySelector(".col-alca")) return;
    tb.closest("table").classList.add("col-ajust");
    cs.forEach((th, i) => {
      const a = document.createElement("span"); a.className = "col-alca"; a.title = "Arraste para ajustar a largura (duplo clique volta ao normal)";
      a.addEventListener("click", (e) => e.stopPropagation());
      a.addEventListener("dblclick", (e) => { e.stopPropagation(); gravar(id, null); aplicar(id, null); });
      a.addEventListener("pointerdown", (e) => {
        e.preventDefault(); e.stopPropagation();
        const larg = ths(tb).map((x) => Math.round(x.getBoundingClientRect().width));
        aplicar(id, larg);
        const x0 = e.clientX, w0 = larg[i];
        a.setPointerCapture(e.pointerId); document.body.classList.add("col-arrastando");
        const mover = (ev) => { larg[i] = Math.max(40, Math.round(w0 + ev.clientX - x0)); aplicar(id, larg); };
        const soltar = () => { a.removeEventListener("pointermove", mover); a.removeEventListener("pointerup", soltar); document.body.classList.remove("col-arrastando"); gravar(id, larg); };
        a.addEventListener("pointermove", mover); a.addEventListener("pointerup", soltar);
      });
      th.appendChild(a);
    });
    aplicar(id, ler(id));
  }
  function tudo() { TABELAS.forEach(montar); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", tudo); else tudo();
})();
