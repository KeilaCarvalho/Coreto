"use client";

import { useRef } from "react";
import { mudarTipoPeca } from "@/app/(sistema)/pessoas/retiradas/acoes";

/** Tipo da peça (descontar / gratificação / a definir): salva ao escolher. */
export function TipoPecaSelect({ item, tipo }: { item: number; tipo: string }) {
  const form = useRef<HTMLFormElement>(null);
  return (
    <form ref={form} action={mudarTipoPeca} className="rt-tipo-form">
      <input type="hidden" name="item" value={item} />
      <select name="tipo" defaultValue={tipo} className={`rt-tipo rt-tipo-${tipo}`} aria-label="Tipo da peça"
        onChange={() => form.current?.requestSubmit()}>
        <option value="descontar">Descontar</option>
        <option value="gratificacao">Gratificação</option>
        <option value="a_definir">A definir</option>
      </select>
    </form>
  );
}
