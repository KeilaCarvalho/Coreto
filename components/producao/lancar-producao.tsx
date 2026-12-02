"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Icone } from "@/components/icone";
import { lancarProducao } from "@/app/(sistema)/producao/ficha/acoes";

export type OpParaLancar = {
  id: string; numero: number | null; titulo: string; faccao: string | null; valor: number | null;
  tamanhos: string[]; falta: { cor: string; q: Record<string, number> }[];
};

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const lerNum = (t: string) => { const n = Number(t.replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };

/** A produção lança o que a facção entregou na semana: escolhe a OP, digita as peças de cada cor/tamanho e o valor. */
export function LancarProducao({ ops, hoje }: { ops: OpParaLancar[]; hoje: string }) {
  const router = useRouter();
  const [enviando, iniciar] = useTransition();
  const [aberto, setAberto] = useState(false);
  const [opId, setOpId] = useState("");
  const [qtd, setQtd] = useState<Record<string, string>>({});
  const [valor, setValor] = useState("");
  const [data, setData] = useState(hoje);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const op = ops.find((o) => o.id === opId) ?? null;

  function escolher(id: string) {
    setOpId(id); setQtd({}); setErro(null); setOk(null);
    const o = ops.find((x) => x.id === id);
    setValor(o?.valor != null ? o.valor.toFixed(2).replace(".", ",") : "");
  }

  const n = (k: string) => Math.max(0, Math.floor(Number(qtd[k] || 0)) || 0);
  const pecas = useMemo(() => (op ? op.falta.reduce((t, l, i) => t + op.tamanhos.reduce((x, tam) => x + n(`${i}|${tam}`), 0), 0) : 0), [op, qtd]); // eslint-disable-line react-hooks/exhaustive-deps
  const unit = valor.trim() ? lerNum(valor) : null;
  const passou = op ? op.falta.some((l, i) => op.tamanhos.some((t) => n(`${i}|${t}`) > (l.q[t] || 0))) : false;

  function tudo() {
    if (!op) return;
    setQtd(Object.fromEntries(op.falta.flatMap((l, i) => op.tamanhos.filter((t) => l.q[t]).map((t) => [`${i}|${t}`, String(l.q[t])]))));
  }

  function enviar() {
    if (!op) return;
    setErro(null); setOk(null);
    const grade = op.falta.map((l, i) => ({ cor: l.cor, q: Object.fromEntries(op.tamanhos.filter((t) => n(`${i}|${t}`) > 0).map((t) => [t, n(`${i}|${t}`)])) }))
      .filter((l) => Object.keys(l.q).length);
    iniciar(async () => {
      try {
        const r = await lancarProducao({ op: op.id, data, grade, valor: unit });
        if (!r.ok) { setErro(r.erro); return; }
        setOk(`OP ${op.numero ?? ""} lançada: ${pecas} peças. Foi para a conferência na Chegada da facção.`);
        setOpId(""); setQtd({}); setValor("");
        router.refresh();
      } catch {
        setErro("O sistema foi atualizado. Recarregue a página e lance de novo.");
      }
    });
  }

  if (!aberto) {
    return (
      <div className="lp-abrir fs-sem-imprimir">
        <button type="button" className="botao" onClick={() => setAberto(true)}><Icone nome="mais" />Lançar produção</button>
        {ok && <span className="lp-ok"><Icone nome="certo" tamanho={14} />{ok}</span>}
      </div>
    );
  }

  return (
    <section className="painel lp fs-sem-imprimir">
      <div className="painel-topo">
        <div><h2>Lançar produção</h2><p>Escolha a OP e digite o que a facção entregou. Vai para a conferência e entra na ficha da semana.</p></div>
        <button type="button" className="botao-link" onClick={() => setAberto(false)}>Fechar</button>
      </div>
      <div className="painel-corpo">
        <div className="lp-campos">
          <div className="campo lp-op">
            <label htmlFor="lp-op">OP</label>
            <select id="lp-op" value={opId} onChange={(e) => escolher(e.target.value)}>
              <option value="">Escolha a OP</option>
              {ops.map((o) => <option key={o.id} value={o.id}>{o.numero != null ? `OP ${o.numero} · ` : ""}{o.titulo}{o.faccao ? ` · ${o.faccao}` : ""}</option>)}
            </select>
          </div>
          <div className="campo"><label htmlFor="lp-data">Chegou em</label><input id="lp-data" type="date" value={data} max={hoje} onChange={(e) => setData(e.target.value)} /></div>
          <div className="campo"><label htmlFor="lp-valor">R$ por peça</label><input id="lp-valor" inputMode="decimal" value={valor} placeholder="0,00" onChange={(e) => setValor(e.target.value)} /></div>
        </div>

        {op && (
          <>
            <div className="lp-grade-topo">
              <span>Falta entregar <b>{op.falta.reduce((t, l) => t + Object.values(l.q).reduce((a, b) => a + b, 0), 0)}</b> peças desta OP</span>
              <button type="button" className="botao-link" onClick={tudo}>Veio tudo</button>
            </div>
            <div className="tabela-rolagem">
              <table className="conf-tabela lp-tabela">
                <thead><tr><th className="conf-cor">Cor</th>{op.tamanhos.map((t) => <th key={t}>{t}</th>)}<th>Peças</th></tr></thead>
                <tbody>
                  {op.falta.map((l, i) => (
                    <tr key={i}>
                      <td className="conf-cor"><b>{l.cor}</b></td>
                      {op.tamanhos.map((t) => {
                        const falta = l.q[t] || 0;
                        const k = `${i}|${t}`;
                        return (
                          <td key={t} className={n(k) > falta ? "mais" : ""}>
                            {falta > 0 ? <>
                              <input inputMode="numeric" value={qtd[k] ?? ""} placeholder="0" aria-label={`${l.cor} ${t}`}
                                onChange={(e) => setQtd((q) => ({ ...q, [k]: e.target.value.replace(/\D/g, "") }))} />
                              <small>falta {falta}</small>
                            </> : <span className="lp-vazio">—</span>}
                          </td>
                        );
                      })}
                      <td className="conf-total">{op.tamanhos.reduce((x, t) => x + n(`${i}|${t}`), 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="conf-resumo">
              <span>Peças <b>{pecas}</b></span>
              <span>R$ por peça <b>{unit != null ? brl(unit) : "—"}</b></span>
              <span className="ok">Total <b>{unit != null ? brl(unit * pecas) : "—"}</b></span>
            </div>
          </>
        )}
        {passou && <p className="aviso erro" role="alert"><Icone nome="alerta" />Tem tamanho com mais peças do que falta do corte.</p>}
        {erro && <p className="aviso erro" role="alert"><Icone nome="alerta" />{erro}</p>}
        <div className="lp-rodape">
          <button type="button" className="botao" disabled={!op || !pecas || passou || enviando} onClick={enviar}>
            {enviando ? "Lançando…" : `Lançar ${pecas || ""} ${pecas === 1 ? "peça" : "peças"} e enviar para conferência`}
          </button>
        </div>
      </div>
    </section>
  );
}
