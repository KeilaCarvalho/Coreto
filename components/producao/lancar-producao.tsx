"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Icone } from "@/components/icone";
import { lancarAvulso, lancarProducao } from "@/app/(sistema)/producao/ficha/acoes";

export type OpParaLancar = {
  id: string; numero: number | null; parte: number | null; titulo: string; faccao: string | null; valor: number | null;
  tamanhos: string[]; falta: { cor: string; q: Record<string, number> }[]; corte: number; etapa: string;
};
type Linha = { cor: string; q: Record<string, number> };

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const lerNum = (t: string) => { const n = Number(t.replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };
const numeroOp = (o: { numero: number | null; parte?: number | null }) => (o.numero != null ? `OP ${o.numero}${o.parte ? `.${o.parte}` : ""}` : "OP");
const TAMS_PADRAO = ["PP", "P", "M", "G", "GG"];

/** A produção lança o que a facção entregou na semana: por OP (com o saldo do corte) ou um modelo avulso, sempre por cor e tamanho. */
export function LancarProducao({ ops, hoje, verValores = true }: { ops: OpParaLancar[]; hoje: string; verValores?: boolean }) {
  const router = useRouter();
  const [enviando, iniciar] = useTransition();
  const [aberto, setAberto] = useState(false);
  const [modo, setModo] = useState<"op" | "avulso">("op");
  const [opId, setOpId] = useState("");
  const [qtd, setQtd] = useState<Record<string, string>>({});
  const [valor, setValor] = useState("");
  const [data, setData] = useState(hoje);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [descricao, setDescricao] = useState("");
  const [faccao, setFaccao] = useState("");
  const [tamsAvulso, setTamsAvulso] = useState<string>(TAMS_PADRAO.join(", "));
  const [cores, setCores] = useState<string[]>([""]);

  const op = ops.find((o) => o.id === opId) ?? null;
  const tamAv = tamsAvulso.split(/[,\s]+/).map((t) => t.trim().toUpperCase()).filter(Boolean).slice(0, 12);
  const linhas: Linha[] = modo === "op" ? (op?.falta ?? []) : cores.map((c) => ({ cor: c, q: {} }));
  const tamanhos = modo === "op" ? (op?.tamanhos ?? []) : tamAv;

  function escolher(id: string) {
    setOpId(id); setQtd({}); setErro(null); setOk(null);
    const o = ops.find((x) => x.id === id);
    setValor(o?.valor != null ? o.valor.toFixed(2).replace(".", ",") : "");
  }
  function trocarModo(m: "op" | "avulso") { setModo(m); setQtd({}); setErro(null); setOk(null); if (m === "avulso") setValor(""); }

  const n = (k: string) => Math.max(0, Math.floor(Number(qtd[k] || 0)) || 0);
  const pecas = useMemo(() => linhas.reduce((t, _l, i) => t + tamanhos.reduce((x, tam) => x + n(`${i}|${tam}`), 0), 0), [linhas, tamanhos, qtd]); // eslint-disable-line react-hooks/exhaustive-deps
  const unit = verValores && valor.trim() ? lerNum(valor) : null;
  const passou = modo === "op" && op ? op.falta.some((l, i) => op.tamanhos.some((t) => n(`${i}|${t}`) > (l.q[t] || 0))) : false;
  const saldoTotal = op ? op.falta.reduce((t, l) => t + Object.values(l.q).reduce((a, b) => a + b, 0), 0) : 0;

  function tudo() {
    if (!op) return;
    setQtd(Object.fromEntries(op.falta.flatMap((l, i) => op.tamanhos.filter((t) => l.q[t]).map((t) => [`${i}|${t}`, String(l.q[t])]))));
  }
  const gradeDigitada = (): Linha[] => linhas.map((l, i) => ({ cor: l.cor.trim(), q: Object.fromEntries(tamanhos.filter((t) => n(`${i}|${t}`) > 0).map((t) => [t, n(`${i}|${t}`)])) }))
    .filter((l) => l.cor && Object.keys(l.q).length);

  function enviar() {
    setErro(null); setOk(null);
    const grade = gradeDigitada();
    if (modo === "avulso" && cores.some((c, i) => !c.trim() && tamanhos.some((t) => n(`${i}|${t}`) > 0))) { setErro("Escreva o nome de cada cor."); return; }
    iniciar(async () => {
      try {
        if (modo === "op") {
          if (!op) return;
          const r = await lancarProducao({ op: op.id, data, grade, valor: unit });
          if (!r.ok) { setErro(r.erro); return; }
          setOk(`${numeroOp(op)} lançada: ${pecas} peças. Foi para a conferência na Chegada da facção.`);
          setOpId(""); setQtd({}); setValor("");
        } else {
          const r = await lancarAvulso({ data, descricao, faccao, grade, valor: unit });
          if (!r.ok) { setErro(r.erro); return; }
          setOk(`${descricao} lançado: ${pecas} peças.`);
          setDescricao(""); setFaccao(""); setCores([""]); setQtd({}); setValor("");
        }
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

  const podeEnviar = modo === "op" ? !!op && pecas > 0 && !passou : !!descricao.trim() && pecas > 0 && (unit != null || !verValores);

  return (
    <section className="painel lp fs-sem-imprimir">
      <div className="painel-topo">
        <div><h2>Lançar produção</h2><p>Digite o que a facção entregou, por cor e tamanho. Entra na ficha da semana{modo === "op" ? " e vai para a conferência na Chegada da facção" : ""}.</p></div>
        <button type="button" className="botao-link" onClick={() => setAberto(false)}>Fechar</button>
      </div>
      <div className="painel-corpo">
        <nav className="abas lp-modo" aria-label="Tipo de lançamento">
          <button type="button" className={modo === "op" ? "ativa" : undefined} onClick={() => trocarModo("op")}>Por OP</button>
          <button type="button" className={modo === "avulso" ? "ativa" : undefined} onClick={() => trocarModo("avulso")}>Modelo avulso (sem OP)</button>
        </nav>

        {modo === "op" ? (
          <div className="lp-campos">
            <div className="campo lp-op">
              <label htmlFor="lp-op">OP <small className="mini">(em Costura ou Produção finalizada)</small></label>
              <select id="lp-op" value={opId} onChange={(e) => escolher(e.target.value)}>
                <option value="">{ops.length ? "Escolha a OP" : "Nenhuma OP com saldo em Costura ou Produção finalizada"}</option>
                {ops.map((o) => {
                  const s = o.falta.reduce((t, l) => t + Object.values(l.q).reduce((a, b) => a + b, 0), 0);
                  return <option key={o.id} value={o.id}>{numeroOp(o)} · {o.titulo}{o.faccao ? ` · ${o.faccao}` : ""} · saldo {s} de {o.corte}</option>;
                })}
              </select>
            </div>
            <div className="campo"><label htmlFor="lp-data">Chegou em</label><input id="lp-data" type="date" value={data} max={hoje} onChange={(e) => setData(e.target.value)} /></div>
            {verValores && <div className="campo"><label htmlFor="lp-valor">R$ por peça</label><input id="lp-valor" inputMode="decimal" value={valor} placeholder="0,00" onChange={(e) => setValor(e.target.value)} /></div>}
          </div>
        ) : (
          <>
            <div className="lp-campos lp-campos-av">
              <div className="campo lp-op"><label htmlFor="av-desc">Modelo</label><input id="av-desc" value={descricao} maxLength={160} placeholder="Ex.: Lenço crochê" onChange={(e) => setDescricao(e.target.value)} /></div>
              <div className="campo"><label htmlFor="av-fac">Facção</label><input id="av-fac" value={faccao} maxLength={80} placeholder="Ex.: Lucimar" onChange={(e) => setFaccao(e.target.value)} /></div>
              <div className="campo"><label htmlFor="lp-data2">Chegou em</label><input id="lp-data2" type="date" value={data} max={hoje} onChange={(e) => setData(e.target.value)} /></div>
              {verValores && <div className="campo"><label htmlFor="lp-valor2">R$ por peça</label><input id="lp-valor2" inputMode="decimal" value={valor} placeholder="0,00" onChange={(e) => setValor(e.target.value)} /></div>}
            </div>
            <div className="campo lp-tams"><label htmlFor="av-tams">Tamanhos</label><input id="av-tams" value={tamsAvulso} onChange={(e) => setTamsAvulso(e.target.value)} placeholder="PP, P, M, G, GG ou U" /></div>
          </>
        )}

        {(modo === "avulso" || op) && (
          <>
            {modo === "op" && op && (
              <div className="lp-grade-topo">
                <span>{op.etapa} · saldo do corte: <b>{saldoTotal}</b> de {op.corte} peças{saldoTotal < op.corte ? ` (já lançadas ${op.corte - saldoTotal})` : ""}</span>
                <button type="button" className="botao-link" onClick={tudo}>Veio tudo</button>
              </div>
            )}
            <div className="tabela-rolagem">
              <table className="conf-tabela lp-tabela">
                <thead><tr><th className="conf-cor">Cor</th>{tamanhos.map((t) => <th key={t}>{t}</th>)}<th>Peças</th></tr></thead>
                <tbody>
                  {linhas.map((l, i) => (
                    <tr key={i}>
                      <td className="conf-cor">
                        {modo === "op" ? <b>{l.cor}</b> : (
                          <span className="lp-cor-av">
                            <input value={cores[i]} placeholder="Cor" aria-label={`Cor ${i + 1}`} onChange={(e) => setCores((c) => c.map((x, j) => (j === i ? e.target.value : x)))} />
                            {cores.length > 1 && <button type="button" className="fx-tirar" aria-label="Tirar cor" onClick={() => { setCores((c) => c.filter((_, j) => j !== i)); setQtd({}); }}><Icone nome="fechar" tamanho={12} /></button>}
                          </span>
                        )}
                      </td>
                      {tamanhos.map((t) => {
                        const saldo = modo === "op" ? l.q[t] || 0 : Infinity;
                        const k = `${i}|${t}`;
                        return (
                          <td key={t} className={n(k) > saldo ? "mais" : ""}>
                            {saldo > 0 ? <>
                              <input inputMode="numeric" value={qtd[k] ?? ""} placeholder="0" aria-label={`${l.cor || "cor"} ${t}`}
                                onChange={(e) => setQtd((q) => ({ ...q, [k]: e.target.value.replace(/\D/g, "") }))} />
                              {modo === "op" && <small>saldo {saldo}</small>}
                            </> : <span className="lp-vazio">—</span>}
                          </td>
                        );
                      })}
                      <td className="conf-total">{tamanhos.reduce((x, t) => x + n(`${i}|${t}`), 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {modo === "avulso" && <button type="button" className="botao-link lp-mais-cor" onClick={() => setCores((c) => [...c, ""])}><Icone nome="mais" tamanho={14} />Adicionar cor</button>}
            <div className="conf-resumo">
              <span>Peças <b>{pecas}</b></span>
              {verValores && <>
                <span>R$ por peça <b>{unit != null ? brl(unit) : "—"}</b></span>
                <span className="ok">Total <b>{unit != null ? brl(unit * pecas) : "—"}</b></span>
              </>}
            </div>
          </>
        )}
        {passou && <p className="aviso erro" role="alert"><Icone nome="alerta" />Tem tamanho com mais peças do que o saldo do corte.</p>}
        {erro && <p className="aviso erro" role="alert"><Icone nome="alerta" />{erro}</p>}
        <div className="lp-rodape">
          <button type="button" className="botao" disabled={!podeEnviar || enviando} onClick={enviar}>
            {enviando ? "Lançando…" : modo === "op" ? `Lançar ${pecas || ""} ${pecas === 1 ? "peça" : "peças"} e enviar para conferência` : `Lançar ${pecas || ""} ${pecas === 1 ? "peça" : "peças"} avulsas`}
          </button>
        </div>
      </div>
    </section>
  );
}
