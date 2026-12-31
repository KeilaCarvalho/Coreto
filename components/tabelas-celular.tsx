"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * No celular, as tabelas viram cartões (uma linha = um cartão).
 * Para isso cada célula ganha o nome da coluna (data-rotulo), copiado do cabeçalho.
 * Tabelas com campos para digitar continuam como tabela.
 */
export function TabelasNoCelular() {
  const caminho = usePathname();
  useEffect(() => {
    const rotular = () => {
      document.querySelectorAll<HTMLTableElement>("table.tabela").forEach((tabela) => {
        // Fica como tabela só se tiver campo para digitar fora de um "abrir mais" (details), como as grades de quantidade.
        const campos = tabela.querySelectorAll("tbody input:not([type=hidden]), tbody select, tbody textarea");
        if (!tabela.classList.contains("cartoes-sempre") && Array.from(campos).some((c) => !c.closest("details"))) return;
        tabela.classList.add("em-cartoes");
        const nomes = Array.from(tabela.querySelectorAll("thead th")).map((th) => th.textContent?.trim() ?? "");
        tabela.querySelectorAll("tbody tr, tfoot tr").forEach((tr) => {
          // Conta o colSpan para o total do rodapé cair no nome certo da coluna.
          let col = 0;
          Array.from(tr.children).forEach((td) => {
            const nome = nomes[col] ?? "";
            if (td.getAttribute("data-rotulo") !== nome) td.setAttribute("data-rotulo", nome);
            col += (td as HTMLTableCellElement).colSpan || 1;
          });
        });
      });
    };
    // Só no celular/tela estreita, e no máximo uma vez por quadro (não trava o toque enquanto a tela muda).
    const estreita = window.matchMedia("(max-width: 900px)");
    let quadro = 0;
    const agendar = () => { if (!quadro && estreita.matches) quadro = requestAnimationFrame(() => { quadro = 0; rotular(); }); };
    agendar();
    const observador = new MutationObserver(agendar);
    observador.observe(document.body, { childList: true, subtree: true });
    estreita.addEventListener("change", agendar);
    return () => { observador.disconnect(); estreita.removeEventListener("change", agendar); cancelAnimationFrame(quadro); };
  }, [caminho]);
  return null;
}
