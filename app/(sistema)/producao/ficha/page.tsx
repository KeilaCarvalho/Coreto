import Link from "next/link";
import { redirect } from "next/navigation";
import { lerSessao } from "@/lib/sessao";
import { LancarProducao, type OpParaLancar } from "@/components/producao/lancar-producao";
import { supabaseServidor } from "@/lib/supabase/server";
import { Cabecalho, Vazio } from "@/components/cabecalho";
import { Icone } from "@/components/icone";
import { BotaoEnviar, FormAcao } from "@/components/form-acao";
import { BotaoImprimir } from "@/components/botao-imprimir";
import { Kpi } from "@/components/painel";
import { reais } from "@/lib/formatos";
import { desfazerLancamento, excluirExtra, salvarGerencia, salvarValorExtra, salvarValorLancamento } from "./acoes";

export const metadata = { title: "Ficha da semana" };

type GradeL = { cor: string; q: Record<string, number> };
type Lanc = { id: string; op_id: string; data: string; grade: GradeL[]; pecas: number; valor_unitario: number | null; faccao: string | null; conferido_em: string | null; recebimento_id: string | null;
  producao_ops: { numero: number | null; parte: number | null; titulo: string; faccao: string | null } | null };
type OpAberta = { id: string; numero: number | null; parte: number | null; titulo: string; faccao: string | null; valor_unitario: number | null; tamanhos: string[] | null; grade: GradeL[] | null; coluna_id: string };
type Extra = { id: number; descricao: string; faccao: string | null; pecas: number | null; valor_unitario: number | null; total: number; grade: GradeL[] | null };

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
  const sessao = await lerSessao();
  if (!sessao) redirect("/entrar");
  if (!sessao.pessoa?.acesso_ativo) redirect("/aguardando");
  if (!sessao.pode("producao", "ver") && !sessao.pode("faccao", "ver")) redirect("/?aviso=sem-permissao");
  const podeEditar = sessao.pode("faccao", "criar") || sessao.pode("producao", "criar");
  // Valores (R$ por peça, pagamentos, gerência) só para quem vê o financeiro; a produção e a gerente veem só as peças.
  const verValores = sessao.pode("financeiro", "ver");
  const editaValor = podeEditar && verValores;
  const { semana: pedida } = await searchParams;
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const ini = segunda(/^\d{4}-\d{2}-\d{2}$/.test(pedida ?? "") ? pedida! : hoje);
  const fim = somaDias(ini, 6);
  const sb = await supabaseServidor();
  const [{ data: lancR }, { data: fichaR }, { data: extrasR }, { data: opsR }, { data: lancadosR }] = await Promise.all([
    sb.from("producao_lancamentos").select("id, op_id, data, grade, pecas, valor_unitario, faccao, conferido_em, recebimento_id, producao_ops(numero, parte, titulo, faccao)").eq("semana", ini).order("data").order("lancado_em"),
    sb.from("producao_fichas").select("gerencia_valor, observacao").eq("semana", ini).maybeSingle(),
    sb.from("producao_ficha_extras").select("id, descricao, faccao, pecas, valor_unitario, total, grade").eq("semana", ini).order("id"),
    // Só OPs em Costura ou Produção finalizada, ainda não conferidas por inteiro
    podeEditar ? sb.from("producao_ops").select("id, numero, parte, titulo, faccao, valor_unitario, tamanhos, grade, coluna_id").is("arquivado_em", null).is("conferida_em", null)
      .in("coluna_id", ["costura", "estoque"]).not("grade", "is", null).order("numero").order("parte") : Promise.resolve({ data: [] }),
    podeEditar ? sb.from("producao_lancamentos").select("op_id, grade") : Promise.resolve({ data: [] }),
  ]);
  const lancs = ((lancR ?? []) as unknown as Lanc[]).map((l) => ({ ...l, valor_unitario: l.valor_unitario == null ? null : n(l.valor_unitario) }));
  // Uma linha por cor e tamanho, para montar a tabela como a ficha de papel.
  const linhas = lancs.flatMap((l) => (l.grade ?? []).flatMap((g) => Object.entries(g.q ?? {}).map(([tamanho, q]) => ({ l, cor: g.cor, tamanho, quantidade: n(q) }))));

  // Saldo de cada OP: o corte menos tudo o que já foi lançado em qualquer semana (conferido ou não).
  const lancado = new Map<string, Map<string, Record<string, number>>>();
  for (const l of (lancadosR ?? []) as { op_id: string; grade: GradeL[] | null }[]) {
    const porCor = lancado.get(l.op_id) ?? new Map<string, Record<string, number>>();
    for (const g of l.grade ?? []) {
      const k = g.cor.trim().toLowerCase();
      const q = porCor.get(k) ?? {};
      for (const [t, v] of Object.entries(g.q ?? {})) q[t] = (q[t] ?? 0) + n(v);
      porCor.set(k, q);
    }
    lancado.set(l.op_id, porCor);
  }
  const opsLancar: OpParaLancar[] = ((opsR ?? []) as OpAberta[]).map((o) => {
    const ja = lancado.get(o.id);
    const corte: { cor: string; q: Record<string, number> }[] = (o.grade ?? []).map((g) => ({ cor: g.cor, q: Object.fromEntries(Object.entries(g.q).map(([t, v]) => [t, n(v)]).filter(([, v]) => Number(v) > 0)) }));
    const falta = corte.map((g) => {
      const j = ja?.get(g.cor.trim().toLowerCase()) ?? {};
      return { cor: g.cor, q: Object.fromEntries(Object.entries(g.q).map(([t, v]) => [t, Math.max(0, Number(v) - n(j[t]))]).filter(([, v]) => Number(v) > 0)) as Record<string, number> };
    }).filter((g) => Object.keys(g.q).length);
    const tams = o.tamanhos?.length ? o.tamanhos : [...new Set(corte.flatMap((g) => Object.keys(g.q)))].sort((a, b) => ordemTam(a) - ordemTam(b));
    return { id: o.id, numero: o.numero, parte: o.parte, titulo: o.titulo, faccao: o.faccao, valor: o.valor_unitario == null ? null : n(o.valor_unitario), tamanhos: tams, falta,
      corte: corte.reduce((t, g) => t + Object.values(g.q).reduce((x, y) => x + Number(y), 0), 0), etapa: o.coluna_id === "estoque" ? "Produção finalizada" : "Costura" };
  }).filter((o) => o.falta.length);
  const extras = ((extrasR ?? []) as Extra[]).map((e) => ({ ...e, total: n(e.total), valor_unitario: e.valor_unitario == null ? null : n(e.valor_unitario), grade: (e.grade ?? []).filter((g) => Object.keys(g.q ?? {}).length) }));
  const ficha = fichaR as { gerencia_valor: number; observacao: string | null } | null;
  const gerencia = ficha ? n(ficha.gerencia_valor) : 560;

  // Tamanhos que aparecem na semana (colunas da tabela)
  const tamanhos = [...new Set([...linhas.map((l) => l.tamanho), ...extras.flatMap((e) => e.grade.flatMap((g) => Object.keys(g.q)))])].sort((a, b) => ordemTam(a) - ordemTam(b) || a.localeCompare(b));

  // Lançamento (OP) → cor → tamanho
  type Grupo = { chave: string; op_id: string | null; numero: string | null; modelo: string; faccao: string | null; valor: number | null; conferido: boolean; data: string; cores: Map<string, Record<string, number>> };
  const grupos = new Map<string, Grupo>();
  for (const x of linhas) {
    const chave = x.l.id;
    const g = grupos.get(chave) ?? { chave, op_id: x.l.op_id, numero: x.l.producao_ops?.numero != null ? `${x.l.producao_ops.numero}${x.l.producao_ops.parte ? `.${x.l.producao_ops.parte}` : ""}` : null, modelo: x.l.producao_ops?.titulo ?? "—", faccao: x.l.faccao ?? x.l.producao_ops?.faccao ?? null, valor: x.l.valor_unitario, conferido: !!x.l.conferido_em, data: x.l.data, cores: new Map() };
    const c = g.cores.get(x.cor || "—") ?? {};
    c[x.tamanho] = (c[x.tamanho] ?? 0) + x.quantidade;
    g.cores.set(x.cor || "—", c);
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
  const aConferir = lista.filter((g) => !g.conferido);
  const totalPecas = lista.reduce((t, g) => t + pecasDe(g), 0) + extras.reduce((t, e) => t + (e.pecas ?? 0), 0);
  const totalFaccoes = [...pag.values()].reduce((t, v) => t + v, 0);
  const totalPagar = totalFaccoes + gerencia;

  return (
    <>
      <Cabecalho titulo="Ficha da semana" descricao={`Produção de facção · ${dm(ini)} a ${dm(fim)} · ${verValores ? "o que chegou e quanto pagar" : "o que chegou de cada OP"}`}
        acoes={<BotaoImprimir rotulo="Imprimir ficha" />} />

      <div className="fs-semana">
        <Link className="botao secundario pequeno" href={`/producao/ficha?semana=${somaDias(ini, -7)}`} aria-label="Semana anterior"><Icone nome="esquerda" tamanho={16} /></Link>
        <strong>Semana de {dm(ini)} a {dm(fim)}</strong>
        <Link className="botao secundario pequeno" href={`/producao/ficha?semana=${somaDias(ini, 7)}`} aria-label="Próxima semana"><Icone nome="direita" tamanho={16} /></Link>
        {ini !== segunda(hoje) && <Link className="botao-link" href="/producao/ficha">Esta semana</Link>}
      </div>

      <div className="kpis">
        <Kpi titulo="Peças lançadas" valor={String(totalPecas)} nota={aConferir.length ? `${aConferir.length} ${aConferir.length === 1 ? "OP espera" : "OPs esperam"} conferência` : `${lista.length} ${lista.length === 1 ? "OP" : "OPs"} · tudo conferido`} />
        {verValores && <>
          <Kpi titulo="Facções" valor={reais(totalFaccoes)} nota={semValor.length ? `${semValor.length} OP sem valor por peça` : "todas com valor"} />
          <Kpi titulo="Gerência (semanal)" valor={reais(gerencia)} nota="valor fixo da semana" />
          <Kpi titulo="Total a pagar" valor={reais(totalPagar)} nota="facções + gerência" destaque />
        </>}
      </div>

      {podeEditar && <LancarProducao ops={verValores ? opsLancar : opsLancar.map((o) => ({ ...o, valor: null }))} hoje={hoje} verValores={verValores} />}

      <section className="painel fs-ficha">
        <div className="painel-topo"><div><h2>Produção de facção</h2><p>O que a produção lançou nesta semana, por OP e cor.{verValores ? " A facção recebe pelo lançado." : ""}</p></div></div>
        {lista.length || extras.length ? (<>
          {/* Celular: um cartão por OP */}
          <div className="fs-cartoes">
            {lista.map((g) => {
              const pc = pecasDe(g);
              return (
                <article key={g.chave} className="fs-cartao">
                  <header>
                    <div><b>OP {g.numero ?? "—"} · {g.modelo}</b><small>{g.faccao ?? "Sem facção"} · {dm(g.data)}</small></div>
                    {g.conferido ? <span className="etiqueta ok">Conferido</span> : <span className="etiqueta alerta">Aguardando</span>}
                  </header>
                  <ul>
                    {[...g.cores.entries()].map(([cor, q]) => (
                      <li key={cor}><span>{cor}</span><span className="fs-tams">{Object.entries(q).sort((a, b) => ordemTam(a[0]) - ordemTam(b[0])).map(([t, n]) => `${t} ${n}`).join(" · ")}</span><b>{Object.values(q).reduce((x, y) => x + y, 0)}</b></li>
                    ))}
                  </ul>
                  {!verValores ? <footer><span>Total da OP</span><b>{pc} peças</b></footer> : <footer>
                    <span>{pc} peças ×</span>
                    {editaValor ? (
                      <FormAcao acao={salvarValorLancamento} className="fs-valor-form">
                        <input type="hidden" name="id" value={g.chave} />
                        <input name="valor" inputMode="decimal" defaultValue={campo(g.valor)} placeholder="0,00" aria-label={`Valor por peça da OP ${g.numero ?? ""}`} className={g.valor == null ? "falta" : undefined} />
                        <BotaoEnviar className="botao-link" enviando="…">ok</BotaoEnviar>
                      </FormAcao>
                    ) : <span>{g.valor != null ? reais(g.valor) : "—"}</span>}
                    <b>{g.valor != null ? reais(pc * g.valor) : "—"}</b>
                  </footer>}
                  {podeEditar && !g.conferido && <form action={desfazerLancamento} className="fs-desfazer"><input type="hidden" name="id" value={g.chave} /><BotaoEnviar className="botao-link perigo" enviando={null} confirmar="Desfazer este lançamento da ficha?">Desfazer lançamento</BotaoEnviar></form>}
                </article>
              );
            })}
            {extras.map((e) => (
              <article key={`x${e.id}`} className="fs-cartao fs-cartao-extra">
                <header><div><b>{e.descricao}</b><small>{e.faccao ?? "—"}</small></div>
                  {podeEditar && <form action={excluirExtra}><input type="hidden" name="id" value={e.id} /><BotaoEnviar className="fx-tirar" aria-label={`Excluir ${e.descricao}`} enviando={null} confirmar="Excluir este valor extra?"><Icone nome="fechar" tamanho={14} /></BotaoEnviar></form>}
                </header>
                {e.grade.length > 0 && <ul>{e.grade.map((g) => <li key={g.cor}><span>{g.cor}</span><span className="fs-tams">{Object.entries(g.q).sort((a, b) => ordemTam(a[0]) - ordemTam(b[0])).map(([t, q]) => `${t} ${q}`).join(" · ")}</span><b>{Object.values(g.q).reduce((x, y) => x + Number(y), 0)}</b></li>)}</ul>}
                {verValores ? (
                  <footer><span>{e.pecas ?? "—"} peças ×</span>
                    {editaValor ? (
                      <FormAcao acao={salvarValorExtra} className="fs-valor-form">
                        <input type="hidden" name="id" value={e.id} />
                        <input name="valor" inputMode="decimal" defaultValue={campo(e.valor_unitario)} placeholder="0,00" aria-label={`Valor por peça de ${e.descricao}`} className={e.valor_unitario == null ? "falta" : undefined} />
                        <BotaoEnviar className="botao-link" enviando="…">ok</BotaoEnviar>
                      </FormAcao>
                    ) : <span>{e.valor_unitario != null ? reais(e.valor_unitario) : "—"}</span>}
                    <b>{reais(e.total)}</b></footer>
                ) : <footer><span>Total</span><b>{e.pecas ?? "—"} peças</b></footer>}
              </article>
            ))}
            <div className="fs-cartoes-total"><span>{totalPecas} peças</span>{verValores && <b>{reais(totalFaccoes)}</b>}</div>
          </div>
          <div className="tabela-rolagem fs-tabela-caixa">
            <table className="tabela fs-tabela">
              <thead>
                <tr><th>OP</th><th>Modelo</th><th>Cor</th>{tamanhos.map((t) => <th key={t} className="num">{t}</th>)}<th className="num">Peças</th>{verValores && <><th className="num">R$ unid</th><th className="num">R$ total</th></>}<th>Facção</th><th className="fs-sem-imprimir">Conferência</th></tr>
              </thead>
              <tbody>
                {lista.map((g) => {
                  const cores = [...g.cores.entries()];
                  return cores.map(([cor, q], i) => {
                    const pc = Object.values(q).reduce((x, y) => x + y, 0);
                    return (
                      <tr key={`${g.chave}-${cor}`} className={i === cores.length - 1 ? "fs-fim-op" : undefined}>
                        {i === 0 && <td rowSpan={cores.length} className="fs-op">{g.numero ?? "—"}<small className="fs-dia">{dm(g.data)}</small></td>}
                        {i === 0 && <td rowSpan={cores.length} className="fs-modelo">{g.modelo}</td>}
                        <td>{cor}</td>
                        {tamanhos.map((t) => <td key={t} className="num">{q[t] || "—"}</td>)}
                        <td className="num"><b>{pc}</b></td>
                        {verValores && i === 0 && (
                          <td rowSpan={cores.length} className="num fs-valor">
                            {editaValor ? (
                              <FormAcao acao={salvarValorLancamento} className="fs-valor-form">
                                <input type="hidden" name="id" value={g.chave} />
                                <input name="valor" inputMode="decimal" defaultValue={campo(g.valor)} placeholder="0,00" aria-label={`Valor por peça da OP ${g.numero ?? ""}`} className={g.valor == null ? "falta" : undefined} />
                                <BotaoEnviar className="botao-link" enviando="…">ok</BotaoEnviar>
                              </FormAcao>
                            ) : g.valor != null ? reais(g.valor) : "—"}
                          </td>
                        )}
                        {verValores && <td className="num">{g.valor != null ? reais(pc * g.valor) : "—"}</td>}
                        {i === 0 && <td rowSpan={cores.length}>{g.faccao ?? "—"}</td>}
                        {i === 0 && (
                          <td rowSpan={cores.length} className="fs-sem-imprimir fs-status">
                            {g.conferido ? <span className="etiqueta ok">Conferido</span> : <>
                              <span className="etiqueta alerta">Aguardando</span>
                              {podeEditar && <form action={desfazerLancamento}><input type="hidden" name="id" value={g.chave} /><BotaoEnviar className="botao-link perigo" enviando={null} confirmar="Desfazer este lançamento da ficha?">Desfazer</BotaoEnviar></form>}
                            </>}
                          </td>
                        )}
                      </tr>
                    );
                  });
                })}
                {extras.map((e) => {
                  const cores = e.grade.length ? e.grade : [{ cor: "—", q: {} as Record<string, number> }];
                  return cores.map((g, i) => (
                    <tr key={`x${e.id}-${i}`} className="fs-extra">
                      {i === 0 && <td rowSpan={cores.length}>avulsa</td>}
                      {i === 0 && <td rowSpan={cores.length} className="fs-modelo">{e.descricao}</td>}
                      <td>{g.cor}</td>
                      {tamanhos.map((t) => <td key={t} className="num">{g.q[t] ? g.q[t] : ""}</td>)}
                      {i === 0 && <>
                        <td rowSpan={cores.length} className="num"><b>{e.pecas ?? "—"}</b></td>
                        {verValores && <>
                          <td rowSpan={cores.length} className="num">{editaValor ? (
                            <FormAcao acao={salvarValorExtra} className="fs-valor-form">
                              <input type="hidden" name="id" value={e.id} />
                              <input name="valor" inputMode="decimal" defaultValue={campo(e.valor_unitario)} placeholder="0,00" aria-label={`Valor por peça de ${e.descricao}`} className={e.valor_unitario == null ? "falta" : undefined} />
                              <BotaoEnviar className="botao-link" enviando="…">ok</BotaoEnviar>
                            </FormAcao>
                          ) : e.valor_unitario != null ? reais(e.valor_unitario) : "—"}</td>
                          <td rowSpan={cores.length} className="num">{reais(e.total)}</td>
                        </>}
                        <td rowSpan={cores.length} colSpan={2}>
                          <span style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>{e.faccao ?? "—"}
                            {podeEditar && <form action={excluirExtra} className="fs-sem-imprimir"><input type="hidden" name="id" value={e.id} /><BotaoEnviar className="fx-tirar" aria-label={`Excluir ${e.descricao}`} enviando={null} confirmar="Excluir este valor extra?"><Icone nome="fechar" tamanho={14} /></BotaoEnviar></form>}
                          </span>
                        </td>
                      </>}
                    </tr>
                  ));
                })}
              </tbody>
              <tfoot>
                <tr><td colSpan={3 + tamanhos.length}>Total</td><td className="num">{totalPecas}</td>{verValores && <><td /><td className="num">{reais(totalFaccoes)}</td></>}<td colSpan={2} /></tr>
              </tfoot>
            </table>
          </div>
        </>) : (
          <Vazio titulo="Nada lançado nesta semana" texto="Use “Lançar produção” para registrar o que a facção entregou de cada OP." />
        )}
        {verValores && semValor.length > 0 && <p className="painel-corpo mini fs-sem-imprimir"><Icone nome="alerta" tamanho={14} /> Falta o valor por peça de {semValor.map((g) => `OP ${g.numero ?? g.modelo}`).join(", ")}. Digite na coluna R$ unid.</p>}

      </section>

      <div className="fs-baixo">
        {verValores && <section className="painel">
          <div className="painel-topo"><div><h2>Pagamentos</h2><p>Por facção, nesta semana</p></div></div>
          <ul className="fx-lista fs-pag">
            {[...pag.entries()].sort((a, b) => b[1] - a[1]).map(([f, v]) => <li key={f}><span>{f}</span><span className="fx-valor">{reais(v)}</span></li>)}
            <li><span>Gerência da produção (semanal)</span><span className="fx-valor">{reais(gerencia)}</span></li>
          </ul>
          <div className="fx-rodape" style={{ margin: "0 20px 18px" }}><span>Total a pagar</span><span>{reais(totalPagar)}</span></div>
        </section>}
        <section className="painel">
          <div className="painel-topo"><div><h2>Resumo</h2><p>{verValores ? "Valor da gerência e observações da semana" : "Peças e observações da semana"}</p></div></div>
          <ul className="fx-lista fs-pag">
            <li><span>Total de peças</span><span className="fx-valor">{totalPecas}</span></li>
            {verValores && <>
              <li><span>Valor semanal (gerência)</span><span className="fx-valor">{reais(gerencia)}</span></li>
              <li><span><b>Total a pagar</b></span><span className="fx-valor"><b>{reais(totalPagar)}</b></span></li>
            </>}
          </ul>
          {ficha?.observacao && <p className="painel-corpo mini">{ficha.observacao}</p>}
          {podeEditar && (
            <FormAcao acao={salvarGerencia} className="fs-ger-form fs-sem-imprimir">
              <input type="hidden" name="semana" value={ini} />
              {verValores && <div className="campo"><label htmlFor="g-val">Valor semanal da gerência</label><input id="g-val" name="gerencia" inputMode="decimal" defaultValue={campo(gerencia)} /></div>}
              <div className="campo"><label htmlFor="g-obs">Observações</label><input id="g-obs" name="observacao" maxLength={1000} defaultValue={ficha?.observacao ?? ""} placeholder="Opcional" /></div>
              <BotaoEnviar className="botao secundario pequeno">Salvar</BotaoEnviar>
            </FormAcao>
          )}
        </section>
      </div>
    </>
  );
}
