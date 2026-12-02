"use client";

import { useState } from "react";

export type DiaGrafico = { dia: string; n: number; semana: string; valor: number | null };

const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const curto = (v: number) => (v >= 1000 ? `${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: v >= 10000 ? 0 : 1 })} mil` : v.toLocaleString("pt-BR", { maximumFractionDigits: 0 }));
// Teto "redondo" para a escala (10 mil, 20 mil, 40 mil...)
const teto = (v: number) => { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 2.5, 4, 5, 10].map((m) => m * p).find((x) => x >= v)!; };

/** Vendas do mês, um dia por coluna: escala com linhas de guia, média tracejada e leitura do dia tocado. */
export function GraficoMes({ dias, mes }: { dias: DiaGrafico[]; mes: string }) {
  const comVenda = dias.filter((d) => (d.valor ?? 0) > 0);
  const total = comVenda.reduce((t, d) => t + (d.valor ?? 0), 0);
  const media = comVenda.length ? total / comVenda.length : 0;
  const melhor = comVenda.reduce<DiaGrafico | null>((m, d) => (!m || (d.valor ?? 0) > (m.valor ?? 0) ? d : m), null);
  const escala = teto(melhor?.valor ?? 0);
  const [sel, setSel] = useState<DiaGrafico | null>(null);
  const marcos = new Set([1, 5, 10, 15, 20, 25, dias.length]);

  return (
    <div className="gm">
      <div className="gm-resumo">
        <div><span>Total</span><strong>{reais(total)}</strong></div>
        <div><span>Média por dia</span><strong>{reais(media)}</strong></div>
        <div><span>Melhor dia</span><strong>{melhor ? `${melhor.n}/${mes} · ${curto(melhor.valor ?? 0)}` : "—"}</strong></div>
      </div>

      <div className="gm-leitura" aria-live="polite">
        {sel ? <><b>{sel.semana}, {sel.n}/{mes}</b><span>{sel.valor == null ? "ainda não chegou" : sel.valor > 0 ? reais(sel.valor) : "sem venda"}</span>
          {sel.valor != null && sel.valor > 0 && media > 0 && <em className={sel.valor >= media ? "sobe" : "desce"}>{sel.valor >= media ? "acima" : "abaixo"} da média</em>}</>
          : <span className="gm-dica">Toque num dia para ver o valor</span>}
      </div>

      <div className="gm-area">
        <div className="gm-guias" aria-hidden="true">
          {[1, 0.5, 0].map((f) => <div key={f} className="gm-guia" style={{ bottom: `${f * 100}%` }}><span>{f ? curto(escala * f) : "0"}</span></div>)}
          {media > 0 && <div className="gm-media" style={{ bottom: `${(media / escala) * 100}%` }}><span>média</span></div>}
        </div>
        <div className="gm-barras" role="listbox" aria-label="Vendas por dia">
          {dias.map((d) => {
            const v = d.valor ?? 0;
            const alt = d.valor == null ? 0 : v > 0 ? Math.max(2, (v / escala) * 100) : 0;
            const classe = ["gm-col", d.valor == null ? "futuro" : "", d === melhor ? "melhor" : "", d.semana === "dom" ? "dom" : "", sel?.dia === d.dia ? "sel" : ""].filter(Boolean).join(" ");
            return (
              <button key={d.dia} type="button" role="option" aria-selected={sel?.dia === d.dia} className={classe}
                aria-label={`${d.semana}, ${d.n}: ${d.valor == null ? "ainda não chegou" : reais(v)}`}
                onClick={() => setSel(sel?.dia === d.dia ? null : d)} onMouseEnter={() => setSel(d)}>
                <i style={{ height: `${alt}%` }} />
              </button>
            );
          })}
        </div>
      </div>
      <div className="gm-eixo" aria-hidden="true">
        {dias.map((d) => <span key={d.dia}>{marcos.has(d.n) ? d.n : ""}</span>)}
      </div>
    </div>
  );
}
