"use client";

import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

const limparClicados = () => document.querySelectorAll(".clicado").forEach((x) => x.classList.remove("clicado"));

/**
 * Resposta na hora a qualquer toque em link: o link fica marcado e aparece uma barra no topo
 * até a tela nova chegar. Sem isso, no celular (e no app instalado, que não tem barra do navegador)
 * a tela parece parada enquanto o servidor responde, e a pessoa toca de novo.
 */
export function CarregandoNavegacao() {
  const caminho = usePathname();
  const params = useSearchParams();
  const [ativo, setAtivo] = useState(false);

  // Tela nova chegou: some a barra.
  useEffect(() => { setAtivo(false); limparClicados(); }, [caminho, params]);

  useEffect(() => {
    let limite: number | undefined;
    const clique = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return; // mesma tela (ou só #âncora)
      limparClicados();
      a.classList.add("clicado");
      setAtivo(true);
      window.clearTimeout(limite);
      limite = window.setTimeout(() => { setAtivo(false); limparClicados(); }, 8000);
    };
    // Captura: roda antes do Link do Next tratar o clique.
    document.addEventListener("click", clique, true);
    // Voltar/avançar do aparelho: tira a barra.
    const voltar = () => { setAtivo(false); limparClicados(); };
    window.addEventListener("popstate", voltar);
    // iPhone só mostra o efeito de toque (:active) se a página escutar toques.
    const toque = () => {};
    document.addEventListener("touchstart", toque, { passive: true });
    return () => { window.removeEventListener("popstate", voltar); document.removeEventListener("click", clique, true); document.removeEventListener("touchstart", toque); window.clearTimeout(limite); };
  }, []);

  return <div className={`nav-barra${ativo ? " ativa" : ""}`} aria-hidden="true" />;
}
