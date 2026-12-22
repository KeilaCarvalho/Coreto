"use client";

import { useEffect, useRef, useState } from "react";

/** Botãozinho ⓘ que explica, em uma frase, de onde vem um número. Funciona com toque e com mouse. */
export function Info({ texto }: { texto: string }) {
  const [aberto, setAberto] = useState(false);
  const caixa = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: Event) => { if (!caixa.current?.contains(e.target as Node)) setAberto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAberto(false); };
    document.addEventListener("pointerdown", fora);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", fora); document.removeEventListener("keydown", esc); };
  }, [aberto]);
  return (
    <span className="info" ref={caixa}>
      <button
        type="button"
        className="info-botao"
        aria-label="De onde vem esse número"
        aria-expanded={aberto}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setAberto((a) => !a); }}
      >i</button>
      {aberto && <span role="tooltip" className="info-balao">{texto}</span>}
    </span>
  );
}
