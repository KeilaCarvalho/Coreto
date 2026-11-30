"use client";

import { useMemo, useState } from "react";
import { Icone } from "@/components/icone";
import { Kpi } from "@/components/painel";
import type { Coluna, Op } from "@/components/producao/quadro";
import { totalGradeOp } from "@/components/producao/grade-op";
import { ETIQUETAS, corEtiqueta, dataCurta, diasEntre, haQuanto, hojeISO, somaDias } from "@/components/producao/comum";

const pecas = (o: Op) => totalGradeOp(o.grade, o.tamanhos) || o.quantidade || 0;
const corDe = (colunas: Coluna[], id: string) => colunas.find((c) => c.id === id)?.cor ?? "var(--marca)";
const atrasada = (o: Op, colunas: Coluna[]) => !!o.prazo && o.prazo < hojeISO() && !colunas.find((c) => c.id === o.coluna_id)?.final;
const nomeCurto = (o: Op) => (o.numero != null ? `${o.numero} · ${o.titulo}` : o.titulo);
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const numero = (n: number) => n.toLocaleString("pt-BR");

/* ——— Tabela ——— */
type ChaveTabela = "numero" | "titulo" | "etapa" | "pecas" | "tecido" | "faccao" | "prazo" | "movido";

export function VistaTabela({ ops, colunas, abrir, mover, podeEditar }: {
  ops: Op[]; colunas: Coluna[]; abrir: (o: Op) => void; mover: (id: string, coluna: string) => void; podeEditar: boolean;
}) {
  const [ordem, setOrdem] = useState<{ k: ChaveTabela; asc: boolean }>({ k: "etapa", asc: true });
  const posEtapa = (id: string) => colunas.findIndex((c) => c.id === id);
  const linhas = useMemo(() => {
    const val = (o: Op): string | number => ({
      numero: o.numero ?? Number.MAX_SAFE_INTEGER, titulo: o.titulo.toLowerCase(), etapa: posEtapa(o.coluna_id) * 1e7 + o.ordem / 1e3,
      pecas: pecas(o), tecido: (o.tecido ?? "~").toLowerCase(), faccao: (o.faccao ?? "~").toLowerCase(), prazo: o.prazo ?? "9999", movido: o.movido_em,
    })[ordem.k];
    return [...ops].sort((a, b) => { const x = val(a), y = val(b); const r = x < y ? -1 : x > y ? 1 : 0; return ordem.asc ? r : -r; });
  }, [ops, ordem, colunas]); // eslint-disable-line react-hooks/exhaustive-deps

  const Th = ({ k, children, num }: { k: ChaveTabela; children: React.ReactNode; num?: boolean }) => (
    <th className={num ? "num" : undefined} aria-sort={ordem.k === k ? (ordem.asc ? "ascending" : "descending") : "none"}>
      <button type="button" className="vt-ordena" onClick={() => setOrdem((o) => ({ k, asc: o.k === k ? !o.asc : true }))}>
        {children}{ordem.k === k && <span aria-hidden>{ordem.asc ? "↑" : "↓"}</span>}
      </button>
    </th>
  );

  if (!ops.length) return <section className="painel"><p className="sinal-vazio">Nenhuma OP no quadro ainda.</p></section>;
  return (
    <section className="painel vt-tabela">
      <div className="tabela-rolagem">
        <table className="tabela">
          <thead><tr>
            <Th k="numero">OP</Th><Th k="titulo">Modelo</Th><Th k="etapa">Etapa</Th><Th k="pecas" num>Peças</Th>
            <Th k="tecido">Tecido</Th><Th k="faccao">Facção</Th><Th k="prazo">Prazo</Th><Th k="movido">Na etapa</Th>
          </tr></thead>
          <tbody>
            {linhas.map((o) => (
              <tr key={o.id} onClick={(e) => { if (!(e.target as HTMLElement).closest("select")) abrir(o); }} className="vt-linha">
                <td className="vt-num">{o.etiqueta && <i className="vt-etq" style={{ background: corEtiqueta(o.etiqueta) }} />}{o.numero ?? "—"}</td>
                <td><strong>{o.titulo}</strong>{o.pronta_em && !o.conferida_em && <span className="qd-chip pronta vt-chip">Pronta</span>}</td>
                <td>
                  {podeEditar ? (
                    <label className="vt-etapa"><i style={{ background: corDe(colunas, o.coluna_id) }} />
                      <select value={o.coluna_id} onChange={(e) => mover(o.id, e.target.value)} aria-label={`Etapa da ${nomeCurto(o)}`}>
                        {colunas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
                      </select>
                    </label>
                  ) : <span className="vt-etapa"><i style={{ background: corDe(colunas, o.coluna_id) }} />{colunas.find((c) => c.id === o.coluna_id)?.nome}</span>}
                </td>
                <td className="num">{pecas(o) ? numero(pecas(o)) : "—"}</td>
                <td className="mini">{o.tecido ?? "—"}</td>
                <td className="mini">{o.faccao ?? "—"}</td>
                <td className={atrasada(o, colunas) ? "vt-atraso" : "mini"}>{o.prazo ? dataCurta(o.prazo) : "—"}</td>
                <td className="mini">{haQuanto(o.movido_em)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td colSpan={3}>{ops.length} {ops.length === 1 ? "OP" : "OPs"}</td><td className="num">{numero(ops.reduce((t, o) => t + pecas(o), 0))}</td><td colSpan={4} /></tr></tfoot>
        </table>
      </div>
    </section>
  );
}

/* ——— Calendário ——— */
export function VistaCalendario({ ops, colunas, abrir }: { ops: Op[]; colunas: Coluna[]; abrir: (o: Op) => void }) {
  const hoje = hojeISO();
  const [mes, setMes] = useState(hoje.slice(0, 7));
  const [campo, setCampo] = useState<"prazo" | "data_corte">("prazo");
  const primeiro = `${mes}-01`;
  const inicio = somaDias(primeiro, -new Date(`${primeiro}T12:00:00Z`).getUTCDay());
  const dias = Array.from({ length: 42 }, (_, i) => somaDias(inicio, i));
  const semanas = dias[35].slice(0, 7) === mes ? 6 : 5;
  const porDia = useMemo(() => {
    const m = new Map<string, Op[]>();
    for (const o of ops) { const d = o[campo]; if (d) m.set(d, [...(m.get(d) ?? []), o]); }
    return m;
  }, [ops, campo]);
  const semData = ops.filter((o) => !o[campo]);
  const doMes = [...porDia].filter(([d]) => d.slice(0, 7) === mes).sort(([a], [b]) => a.localeCompare(b));
  const muda = (n: number) => { const d = new Date(`${mes}-15T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); setMes(d.toISOString().slice(0, 7)); };
  const [a, m] = mes.split("-").map(Number);

  const Chip = ({ o }: { o: Op }) => (
    <button type="button" className={`vc-op${atrasada(o, colunas) && campo === "prazo" ? " atraso" : ""}`} onClick={() => abrir(o)} title={nomeCurto(o)}>
      <i style={{ background: corDe(colunas, o.coluna_id) }} />{nomeCurto(o)}
    </button>
  );

  return (
    <section className="painel vc">
      <div className="vc-topo">
        <div className="vc-nav">
          <button type="button" className="icone-botao" onClick={() => muda(-1)} aria-label="Mês anterior"><Icone nome="esquerda" /></button>
          <h2>{MESES[m - 1]} de {a}</h2>
          <button type="button" className="icone-botao" onClick={() => muda(1)} aria-label="Próximo mês"><Icone nome="direita" /></button>
          {mes !== hoje.slice(0, 7) && <button type="button" className="botao leve pequeno" onClick={() => setMes(hoje.slice(0, 7))}>Hoje</button>}
        </div>
        <div className="vc-campo" role="radiogroup" aria-label="Mostrar pela data de">
          <button type="button" role="radio" aria-checked={campo === "prazo"} onClick={() => setCampo("prazo")}>Prazo</button>
          <button type="button" role="radio" aria-checked={campo === "data_corte"} onClick={() => setCampo("data_corte")}>Data do corte</button>
        </div>
      </div>

      <div className="vc-grade" style={{ gridTemplateRows: `auto repeat(${semanas}, minmax(96px, auto))` }}>
        {SEMANA.map((s) => <div key={s} className="vc-semana">{s}</div>)}
        {dias.slice(0, semanas * 7).map((d) => {
          const lista = porDia.get(d) ?? [];
          return (
            <div key={d} className={`vc-dia${d.slice(0, 7) !== mes ? " fora" : ""}${d === hoje ? " hoje" : ""}`}>
              <span className="vc-n">{Number(d.slice(8))}</span>
              {lista.slice(0, 4).map((o) => <Chip key={o.id} o={o} />)}
              {lista.length > 4 && <span className="vc-mais">+{lista.length - 4}</span>}
            </div>
          );
        })}
      </div>

      {/* Celular: agenda do mês */}
      <div className="vc-agenda">
        {doMes.length ? doMes.map(([d, lista]) => (
          <div key={d} className={`vc-agenda-dia${d === hoje ? " hoje" : ""}`}>
            <div className="vc-agenda-data"><b>{Number(d.slice(8))}</b><span>{SEMANA[new Date(`${d}T12:00:00Z`).getUTCDay()]}</span></div>
            <div>{lista.map((o) => <Chip key={o.id} o={o} />)}</div>
          </div>
        )) : <p className="sinal-vazio">Nenhuma OP com {campo === "prazo" ? "prazo" : "corte"} neste mês.</p>}
      </div>

      {semData.length > 0 && (
        <div className="vc-sem">
          <strong>Sem {campo === "prazo" ? "prazo" : "data do corte"} ({semData.length})</strong>
          <div>{semData.map((o) => <Chip key={o.id} o={o} />)}</div>
        </div>
      )}
    </section>
  );
}

/* ——— Cronograma ——— */
export function VistaCronograma({ ops, colunas, abrir }: { ops: Op[]; colunas: Coluna[]; abrir: (o: Op) => void }) {
  const hoje = hojeISO();
  const segunda = (d: string) => somaDias(d, -((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7));
  const [inicio, setInicio] = useState(() => somaDias(segunda(hoje), -14));
  const DIAS = 42;
  const fim = somaDias(inicio, DIAS - 1);
  const dias = Array.from({ length: DIAS }, (_, i) => somaDias(inicio, i));
  const comecoDe = (o: Op) => o.data_corte ?? o.criado_em.slice(0, 10);

  const grupos = colunas.map((c) => ({ c, lista: ops.filter((o) => o.coluna_id === c.id).sort((a, b) => comecoDe(a).localeCompare(comecoDe(b))) })).filter((g) => g.lista.length);
  const posHoje = diasEntre(inicio, hoje);

  if (!ops.length) return <section className="painel"><p className="sinal-vazio">Nenhuma OP no quadro ainda.</p></section>;
  return (
    <section className="painel vg">
      <div className="vc-topo">
        <div className="vc-nav">
          <button type="button" className="icone-botao" onClick={() => setInicio(somaDias(inicio, -14))} aria-label="Semanas anteriores"><Icone nome="esquerda" /></button>
          <h2>{dataCurta(inicio)} a {dataCurta(fim)}</h2>
          <button type="button" className="icone-botao" onClick={() => setInicio(somaDias(inicio, 14))} aria-label="Próximas semanas"><Icone nome="direita" /></button>
          <button type="button" className="botao leve pequeno" onClick={() => setInicio(somaDias(segunda(hoje), -14))}>Hoje</button>
        </div>
        <p className="vg-legenda">A barra vai da <b>data do corte</b> até o <b>prazo</b>. Sem prazo, mostra só o começo.</p>
      </div>
      <div className="vg-rolagem">
        <div className="vg-grade" style={{ gridTemplateColumns: `200px repeat(${DIAS}, minmax(26px, 1fr))` }}>
          <div className="vg-canto" />
          {dias.map((d) => {
            const dow = new Date(`${d}T12:00:00Z`).getUTCDay();
            return <div key={d} className={`vg-dia${dow === 0 ? " dom" : ""}${d === hoje ? " hoje" : ""}`}>{dow === 1 || d === inicio ? <b>{dataCurta(d)}</b> : null}<span>{Number(d.slice(8))}</span></div>;
          })}
          {grupos.map(({ c, lista }) => (
            <div key={c.id} className="vg-grupo" style={{ gridColumn: `1 / span ${DIAS + 1}` }}>
              <div className="vg-grupo-nome"><i style={{ background: c.cor ?? "var(--marca)" }} />{c.nome}<b>{lista.length}</b></div>
              {lista.map((o) => {
                const ini = comecoDe(o);
                const fimO = o.prazo && o.prazo >= ini ? o.prazo : ini;
                const a = Math.max(0, diasEntre(inicio, ini));
                const b = Math.min(DIAS - 1, diasEntre(inicio, fimO));
                const visivel = b >= 0 && a <= DIAS - 1 && diasEntre(inicio, fimO) >= 0 && diasEntre(inicio, ini) <= DIAS - 1;
                return (
                  <div key={o.id} className="vg-linha" style={{ gridTemplateColumns: `200px repeat(${DIAS}, minmax(26px, 1fr))` }}>
                    <button type="button" className="vg-rotulo" onClick={() => abrir(o)} title={nomeCurto(o)}>{nomeCurto(o)}</button>
                    {posHoje >= 0 && posHoje < DIAS && <span className="vg-hoje" style={{ gridColumn: `${posHoje + 2}` }} />}
                    {visivel ? (
                      <button type="button" className={`vg-barra${atrasada(o, colunas) ? " atraso" : ""}${!o.prazo ? " sem-prazo" : ""}`}
                        style={{ gridColumn: `${a + 2} / ${b + 3}`, background: c.cor ?? "var(--marca)" }} onClick={() => abrir(o)}
                        title={`${nomeCurto(o)} · corte ${dataCurta(ini)}${o.prazo ? ` · prazo ${dataCurta(o.prazo)}` : " · sem prazo"}`}>
                        <span>{pecas(o) ? `${pecas(o)} pç` : ""}</span>
                      </button>
                    ) : <span className="vg-fora" style={{ gridColumn: `2 / span ${DIAS}` }}>{diasEntre(inicio, fimO) < 0 ? "← antes deste período" : "depois deste período →"}</span>}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ——— Painel ——— */
function Barras({ titulo, itens, vazio }: { titulo: string; itens: { nome: string; cor: string; ops: number; pecas: number }[]; vazio: string }) {
  const max = Math.max(1, ...itens.map((i) => i.ops));
  return (
    <section className="painel vp-bloco">
      <div className="painel-topo"><h2>{titulo}</h2></div>
      {itens.length ? (
        <ul className="vp-barras">
          {itens.map((i) => (
            <li key={i.nome}>
              <span className="vp-nome"><i style={{ background: i.cor }} />{i.nome}</span>
              <span className="vp-trilho"><span style={{ width: `${(i.ops / max) * 100}%`, background: i.cor }} /></span>
              <span className="vp-valor"><b>{i.ops}</b>{i.pecas ? <small>{numero(i.pecas)} pç</small> : null}</span>
            </li>
          ))}
        </ul>
      ) : <p className="sinal-vazio">{vazio}</p>}
    </section>
  );
}

export function VistaPainel({ ops, colunas }: { ops: Op[]; colunas: Coluna[] }) {
  const hoje = hojeISO();
  const em7 = somaDias(hoje, 7);
  const finais = new Set(colunas.filter((c) => c.final).map((c) => c.id));
  const ativas = ops.filter((o) => !finais.has(o.coluna_id));
  const soma = (l: Op[]) => l.reduce((t, o) => t + pecas(o), 0);
  const atrasadas = ativas.filter((o) => o.prazo && o.prazo < hoje);
  const semana = ativas.filter((o) => o.prazo && o.prazo >= hoje && o.prazo <= em7);

  const porEtapa = colunas.map((c) => { const l = ops.filter((o) => o.coluna_id === c.id); return { nome: c.nome, cor: c.cor ?? "#0ea5a4", ops: l.length, pecas: soma(l) }; });
  const fac = new Map<string, Op[]>();
  for (const o of ativas) { const k = o.faccao?.trim() || "Sem facção"; fac.set(k, [...(fac.get(k) ?? []), o]); }
  const porFaccao = [...fac].map(([nome, l]) => ({ nome, cor: nome === "Sem facção" ? "#cbd5e1" : "#0e9aa7", ops: l.length, pecas: soma(l) })).sort((a, b) => b.ops - a.ops);
  const grupoPrazo = [
    { nome: "Atrasadas", cor: "#dc2626", l: atrasadas },
    { nome: "Vencem em 7 dias", cor: "#f59e0b", l: semana },
    { nome: "Mais adiante", cor: "#16a34a", l: ativas.filter((o) => o.prazo && o.prazo > em7) },
    { nome: "Sem prazo", cor: "#cbd5e1", l: ativas.filter((o) => !o.prazo) },
    { nome: "Concluídas (etapa final)", cor: "#64748b", l: ops.filter((o) => finais.has(o.coluna_id)) },
  ].map((g) => ({ nome: g.nome, cor: g.cor, ops: g.l.length, pecas: soma(g.l) }));
  const porEtiqueta = [...ETIQUETAS.map((e) => ({ nome: e.nome, cor: e.cor, l: ops.filter((o) => o.etiqueta === e.id) })), { nome: "Sem etiqueta", cor: "#cbd5e1", l: ops.filter((o) => !o.etiqueta) }]
    .filter((g) => g.l.length).map((g) => ({ nome: g.nome, cor: g.cor, ops: g.l.length, pecas: soma(g.l) }));

  return (
    <div className="vp">
      <div className="kpis">
        <Kpi destaque titulo="Em produção" valor={ativas.length} nota={`${numero(soma(ativas))} peças`} />
        <Kpi titulo="Atrasadas" valor={<span style={atrasadas.length ? { color: "var(--erro)" } : undefined}>{atrasadas.length}</span>} nota={`${numero(soma(atrasadas))} peças`} />
        <Kpi titulo="Vencem em 7 dias" valor={semana.length} nota={`${numero(soma(semana))} peças`} />
        <Kpi titulo="Prontas p/ entregar" valor={ops.filter((o) => o.pronta_em && !o.conferida_em).length} nota="aguardando conferência" />
      </div>
      <div className="vp-grade">
        <Barras titulo="OPs por etapa" itens={porEtapa} vazio="Nenhuma etapa." />
        <Barras titulo="Por prazo" itens={grupoPrazo} vazio="Nenhuma OP." />
        <Barras titulo="Em produção por facção" itens={porFaccao} vazio="Nenhuma OP em produção." />
        <Barras titulo="Por etiqueta" itens={porEtiqueta} vazio="Nenhuma OP." />
      </div>
    </div>
  );
}
