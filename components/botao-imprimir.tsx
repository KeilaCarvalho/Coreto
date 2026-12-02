"use client";

import { Icone } from "@/components/icone";

export function BotaoImprimir({ rotulo = "Imprimir" }: { rotulo?: string }) {
  return <button type="button" className="botao secundario" onClick={() => window.print()}><Icone nome="arquivo" />{rotulo}</button>;
}
