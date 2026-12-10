"use client";

import { useState, useTransition } from "react";
import { salvarNomeVendas } from "@/app/(sistema)/configuracoes/vendedoras/acoes";

/** Nome da vendedora como sai no relatório de vendas: é por ele que o painel acha o que ela vendeu. */
export function NomeVendas({ pessoa, valor }: { pessoa: string; valor: string | null }) {
  const [v, setV] = useState(valor ?? "");
  const [msg, setMsg] = useState<string | null>(null);
  const [indo, comecar] = useTransition();
  return (
    <form className="vd-nome-vendas" onSubmit={(e) => { e.preventDefault(); comecar(async () => { const r = await salvarNomeVendas(pessoa, v); setMsg(r.erro ?? "Salvo."); }); }}>
      <label className="mini" htmlFor={`nv-${pessoa}`}>Nome no relatório de vendas</label>
      <input id={`nv-${pessoa}`} className="entrada" value={v} onChange={(e) => { setV(e.target.value); setMsg(null); }} placeholder="Ex.: ROSEMEIRE AUGUSTA DA SILVA" />
      {v !== (valor ?? "") && <button className="botao pequeno leve" type="submit" disabled={indo}>{indo ? "…" : "Salvar"}</button>}
      {msg && <span className="mini">{msg}</span>}
    </form>
  );
}
