import Link from "next/link";
import { exigir } from "@/lib/sessao";
import { supabaseServidor } from "@/lib/supabase/server";
import { Cabecalho, Vazio } from "@/components/cabecalho";
import { Icone } from "@/components/icone";
import { BotaoEnviar, FormAcao } from "@/components/form-acao";
import { BotaoImprimir } from "@/components/botao-imprimir";
import { Kpi } from "@/components/painel";
import { reais } from "@/lib/formatos";
import { excluirExtra, lancarExtra, salvarGerencia, salvarValorOp } from "./acoes";

export const metadata = { title: "Ficha da semana" };

type Linha = { op_id: string | null; numero: number | null; modelo: string; faccao: string | null; valor_unitario: number | null; recebimento_id: string; cor: string | null; tamanho: string; quantidade: number };
type Extra = { id: number; descricao: string; faccao: string | null; pecas: number | null; valor_unitario: number | null; total: number };

const ORDEM = ["PP", "P", "M", "G", "GG", "XG", "U", "UN", "34", "36", "38", "40", "42", "44", "46", "48"];
const ordemTam = (t: string) => { const i = ORDEM.indexOf(t.toUpperCase()); return i < 0 ? 99 : i; };
const n = (v: unknown) => Number(v ?? 0) || 0;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const dm = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}`;
const campo = (v: number | null) => (v == null ? "" : v.toFixed(2).replace(".", ","));

/** Segunda-feira da semana de uma data. */
function segunda(s: string) {
  const d = new Date(`${s}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return iso(d);
}
const somaDias = (s: string, k: number) => { const d = new Date(`${s}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + k); return iso(d); };

export default async function FichaSemana({ searchParams }: { searchParams: Promise<{ semana?: string }> }) {
  const sessao = await exigir("faccao");
  const podeEditar = sessao.pode("faccao", "criar");
  const { semana: pedida } = await searchParams;
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const ini = segunda(/^\d{4}-\d{2}-\d{2}$/.test(pedida ?? "") ? pedida! : hoje);
  const fim = somaDias(ini, 6);
  const sb = await supabaseServidor();
  const [{ data: linhasR }, { data: fichaR }, { data: extrasR }] = await Promise.all([
    sb.rpc("producao_ficha_semana", { p_inicio: ini }),
    sb.from("producao_fichas").select("gerencia_valor, observacao").eq("semana", ini).maybeSingle(),
    sb.from("producao_ficha_extras").select("id, descricao, faccao, pecas, valor_unitario, total").eq("semana", ini).order("id"),
  ]);
  const linhas = ((linhasR ?? []) as Linha[]).map((l) => ({ ...l, quantidade: n(l.quantidade), valor_unitario: l.valor_unitario == null ? null : n(l.valor_unitario) }));
  const extras = ((extrasR ?? []) as Extra[]).map((e) => ({ ...e, total: n(e.total), valor_unitario: e.valor_unitario == null ? null : n(e.valor_unitario) }));
  const ficha = fichaR as { gerencia_valor: number; observacao: string | null } | null;
  const gerencia = ficha ? n(ficha.gerencia_valor) : 560;

  // Tamanhos que aparecem na semana (colunas da tabela)
  const tamanhos = [...new Set(linhas.map((l) => l.tamanho))].sort((a, b) => ordemTam(a) - ordemTam(b) || a.localeCompare(b));

  // OP → cor → tamanho
  type Grupo = { chave: string; op_id: string | null; numero: number | null; modelo: string; faccao: string | null; valor: number | null; cores: Map<string, Record<string, number>> };
  const grupos = new Map<string, Grupo>();
  for (const l of linhas) {
    const chave = l.op_id ?? `r-${l.recebimento_id}`;
    const g = grupos.get(chave) ?? { chave, op_id: l.op_id, numero: l.numero, modelo: l.modelo, faccao: l.faccao, valor: l.valor_unitario, cores: new Map() };
    const c = g.cores.get(l.cor ?? "—") ?? {};
    c[l.tamanho] = (c[l.tamanho] ?? 0) + l.quantidade;
    g.cores.set(l.cor ?? "—", c);
    grupos.set(chave, g);
  }
  const lista = [...grupos.values()];
  const pecasDe = (g: Grupo) => [...g.cores.values()].reduce((t, q) => t + Object.values(q).reduce((x, y) => x + y, 0), 0);

  // Pagamentos por facção
  const pag = new Map<string, number>();
  const somar = (f: string | null, v: number) => { const k = (f ?? "Sem facção").trim() || "Sem facção"; pag.set(k, (pag.get(k) ?? 0) + v); };
  for (const g of lista) if (g.valor != null) somar(g.faccao, pecasDe(g) * g.valor);
  for (const e of extras) somar(e.faccao, e.total);
  const semValor = lista.filter((g) => g.valor == null);
  const totalPecas = lista.reduce((t, g) => t + pecasDe(g), 0) + extras.reduce((t, e) => t + (e.pecas ?? 0), 0);
  const totalFaccoes = [...pag.values()].reduce((t, v) => t + v, 0);
  const totalPagar = totalFaccoes + gerencia;

  return (
    <>
      <Cabecalho titulo="Ficha da semana" descricao={`Produção de facção · ${dm(ini)} a ${dm(fim)} · o que chegou e quanto pagar`}
        acoes={<BotaoImprimir rotulo="Imprimir ficha" />} />

      <div className="fs-semana">
        <Link className="botao secundario pequeno" href={`/producao/ficha?semana=${somaDias(ini, -7)}`} aria-label="Semana anterior"><Icone nome="esquerda" tamanho={16} /></Link>
        <strong>Semana de {dm(ini)} a {dm(fim)}</strong>
        <Link className="botao secundario pequeno" href={`/producao/ficha?semana=${somaDias(ini, 7)}`} aria-label="Próxima semana"><Icone nome="direita" tamanho={16} /></Link>
        {ini !== segunda(hoje) && <Link className="botao-link" href="/producao/ficha">Esta semana</Link>}
      </div>

      <div className="kpis">
        <Kpi titulo="Peças que chegaram" valor={String(totalPecas)} nota={`${lista.length} ${lista.length === 1 ? "OP" : "OPs"}${extras.length ? ` + ${extras.length} avulsas` : ""}`} />
        <Kpi titulo="Facções" valor={reais(totalFaccoes)} nota={semValor.length ? `${semValor.length} OP sem valor por peça` : "todas com valor"} />
        <Kpi titulo="Gerência (semanal)" valor={reais(gerencia)} nota="valor fixo da semana" />
        <Kpi titulo="Total a pagar" valor={reais(totalPagar)} nota="facções + gerência" destaque />
      </div>

      <section className="painel fs-ficha">
        <div className="painel-topo"><div><h2>Produção de facção</h2><p>O que foi conferido na Chegada da facção nesta semana, por OP e cor.</p></div></div>
        {lista.length || extras.length ? (
          <div className="tabela-rolagem">
            <table className="tabela fs-tabela">
              <thead>
                <tr><th>OP</th><th>Modelo</th><th>Cor</th>{tamanhos.map((t) => <th key={t} className="num">{t}</th>)}<th className="num">Peças</th><th className="num">R$ unid</th><th className="num">R$ total</th><th>Facção</th></tr>
              </thead>
              <tbody>
                {lista.map((g) => {
                  const cores = [...g.cores.entries()];
                  return cores.map(([cor, q], i) => {
                    const pc = Object.values(q).reduce((x, y) => x + y, 0);
                    return (
                      <tr key={`${g.chave}-${cor}`} className={i === cores.length - 1 ? "fs-fim-op" : undefined}>
                        {i === 0 && <td rowSpan={cores.length} className="fs-op">{g.numero ?? "—"}</td>}
                        {i === 0 && <td rowSpan={cores.length} className="fs-modelo">{g.modelo}</td>}
                        <td>{cor}</td>
                        {tamanhos.map((t) => <td key={t} className="num">{q[t] || "—"}</td>)}
                        <td className="num"><b>{pc}</b></td>
                        {i === 0 && (
                          <td rowSpan={cores.length} className="num fs-valor">
                            {podeEditar && g.op_id ? (
                              <FormAcao acao={salvarValorOp} className="fs-valor-form">
                                <input type="hidden" name="op_id" value={g.op_id} />
                                <input name="valor" inputMode="decimal" defaultValue={campo(g.valor)} placeholder="0,00" aria-label={`Valor por peça da OP ${g.numero ?? ""}`} className={g.valor == null ? "falta" : undefined} />
                                <BotaoEnviar className="botao-link" enviando="…">ok</BotaoEnviar>
                              </FormAcao>
                            ) : g.valor != null ? reais(g.valor) : "—"}
                          </td>
                        )}
                        <td className="num">{g.valor != null ? reais(pc * g.valor) : "—"}</td>
                        {i === 0 && <td rowSpan={cores.length}>{g.faccao ?? "—"}</td>}
                      </tr>
                    );
                  });
                })}
                {extras.map((e) => (
                  <tr key={`x${e.id}`} className="fs-extra">
                    <td>—</td><td className="fs-modelo">{e.descricao}</td><td />
                    {tamanhos.map((t) => <td key={t} />)}
                    <td className="num"><b>{e.pecas ?? "—"}</b></td>
                    <td className="num">{e.valor_unitario != null ? reais(e.valor_unitario) : "—"}</td>
                    <td className="num">{reais(e.total)}</td>
                    <td>
                      <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>{e.faccao ?? "—"}
                        {podeEditar && <form action={excluirExtra} className="fs-sem-imprimir"><input type="hidden" name="id" value={e.id} /><button type="submit" className="fx-tirar" aria-label={`Excluir ${e.descricao}`}><Icone nome="fechar" tamanho={14} /></button></form>}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><td colSpan={3 + tamanhos.length}>Total</td><td className="num">{totalPecas}</td><td /><td className="num">{reais(totalFaccoes)}</td><td /></tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <Vazio titulo="Nada chegou nesta semana" texto="Quando você conferir uma OP na Chegada da facção, ela aparece aqui com as peças e o valor." />
        )}
        {semValor.length > 0 && <p className="painel-corpo mini fs-sem-imprimir"><Icone nome="alerta" tamanho={14} /> Falta o valor por peça de {semValor.map((g) => `OP ${g.numero ?? g.modelo}`).join(", ")}. Digite na coluna R$ unid (ou na própria OP, no quadro).</p>}

        {podeEditar && (
          <FormAcao acao={lancarExtra} limparAoSalvar className="fs-extra-form fs-sem-imprimir">
            <input type="hidden" name="semana" value={ini} />
            <div className="campo"><label htmlFor="x-desc">Peça avulsa (sem OP)</label><input id="x-desc" name="descricao" maxLength={160} placeholder="Ex.: Lenço crochê areia/preto" required /></div>
            <div className="campo"><label htmlFor="x-fac">Facção</label><input id="x-fac" name="faccao" maxLength={80} placeholder="Ex.: Lucimar" /></div>
            <div className="campo"><label htmlFor="x-pc">Peças</label><input id="x-pc" name="pecas" inputMode="numeric" placeholder="10" /></div>
            <div className="campo"><label htmlFor="x-un">R$ unid</label><input id="x-un" name="valor_unitario" inputMode="decimal" placeholder="0,00" /></div>
            <div className="campo"><label htmlFor="x-tot">ou R$ total</label><input id="x-tot" name="total" inputMode="decimal" placeholder="0,00" /></div>
            <BotaoEnviar className="botao pequeno" enviando="Lançando…">Lançar</BotaoEnviar>
          </FormAcao>
        )}
      </section>

      <div className="fs-baixo">
        <section className="painel">
          <div className="painel-topo"><div><h2>Pagamentos</h2><p>Por facção, nesta semana</p></div></div>
          <ul className="fx-lista fs-pag">
            {[...pag.entries()].sort((a, b) => b[1] - a[1]).map(([f, v]) => <li key={f}><span>{f}</span><span className="fx-valor">{reais(v)}</span></li>)}
            <li><span>Gerência da produção (semanal)</span><span className="fx-valor">{reais(gerencia)}</span></li>
          </ul>
          <div className="fx-rodape" style={{ margin: "0 20px 18px" }}><span>Total a pagar</span><span>{reais(totalPagar)}</span></div>
        </section>
        <section className="painel">
          <div className="painel-topo"><div><h2>Resumo</h2><p>Valor da gerência e observações da semana</p></div></div>
          <ul className="fx-lista fs-pag">
            <li><span>Total de peças</span><span className="fx-valor">{totalPecas}</span></li>
            <li><span>Valor semanal (gerência)</span><span className="fx-valor">{reais(gerencia)}</span></li>
            <li><span><b>Total a pagar</b></span><span className="fx-valor"><b>{reais(totalPagar)}</b></span></li>
          </ul>
          {ficha?.observacao && <p className="painel-corpo mini">{ficha.observacao}</p>}
          {podeEditar && (
            <FormAcao acao={salvarGerencia} className="fs-ger-form fs-sem-imprimir">
              <input type="hidden" name="semana" value={ini} />
              <div className="campo"><label htmlFor="g-val">Valor semanal da gerência</label><input id="g-val" name="gerencia" inputMode="decimal" defaultValue={campo(gerencia)} /></div>
              <div className="campo"><label htmlFor="g-obs">Observações</label><input id="g-obs" name="observacao" maxLength={1000} defaultValue={ficha?.observacao ?? ""} placeholder="Opcional" /></div>
              <BotaoEnviar className="botao secundario pequeno">Salvar</BotaoEnviar>
            </FormAcao>
          )}
        </section>
      </div>
    </>
  );
}
