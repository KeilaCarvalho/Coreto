import Link from "next/link";
import { Suspense } from "react";
import { exigir } from "@/lib/sessao";
import { supabaseServidor } from "@/lib/supabase/server";
import { Cabecalho, Vazio } from "@/components/cabecalho";
import { Icone } from "@/components/icone";
import { Kpi } from "@/components/painel";
import { BotaoEnviar, FormAcao } from "@/components/form-acao";
import { AvisoDaUrl, JanelaLateral } from "@/components/janela-lateral";
import { FormRetirada } from "@/components/retiradas/form-retirada";
import { TipoPecaSelect } from "@/components/retiradas/tipo-peca";
import { SITUACAO_PARCELA, TIPO_PECA, emAberto, proximoDia7, tipoDe, totalRetirada, type Retirada, type TipoPeca } from "@/lib/retiradas";
import { dataCurta, reais } from "@/lib/formatos";
import { definirParcelas, excluirRetirada, mudarParcela, mudarTipoPeca } from "./acoes";

export const metadata = { title: "Retiradas" };

const hojeSP = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const pct = (d: number | null) => (d == null ? "custo" : `${Math.round(d * 100)}%`);

export default async function Retiradas({ searchParams }: { searchParams: Promise<{ ver?: string; retirada?: string; nova?: string; pessoa?: string }> }) {
  await exigir("pessoas", "aprovar");
  const { ver = "abertas", retirada: abrir, pessoa: filtro = "" } = await searchParams;
  const hoje = hojeSP();
  const supabase = await supabaseServidor();
  const [{ data: rR }, { data: pR }, { data: regR }] = await Promise.all([
    supabase.from("retiradas").select("id, pessoa_id, data, abatimentos, desconto_extra, total_combinado, observacao, itens:retirada_itens(id, descricao, preco, desconto, liquido, tipo, saida_hera), parcelas:retirada_parcelas(id, retirada_id, numero, de, vencimento, valor, situacao, folha_mes, observacao)").order("data", { ascending: false }).order("id", { ascending: false }),
    supabase.from("pessoas").select("id, nome").is("arquivado_em", null).order("nome"),
    supabase.from("folha_regras").select("pessoa_id, retirada_desconto"),
  ]);
  const num = (v: unknown) => Number(v ?? 0);
  const todas = ((rR ?? []) as unknown as Retirada[]).map((r) => ({
    ...r, desconto_extra: num(r.desconto_extra), total_combinado: r.total_combinado == null ? null : num(r.total_combinado),
    abatimentos: Array.isArray(r.abatimentos) ? r.abatimentos.map((a) => ({ ...a, valor: num(a.valor) })) : [],
    itens: r.itens.map((i) => ({ ...i, preco: num(i.preco), liquido: num(i.liquido), desconto: i.desconto == null ? null : num(i.desconto) })).sort((a, b) => (a.id ?? 0) - (b.id ?? 0)),
    parcelas: [...r.parcelas].map((p) => ({ ...p, valor: num(p.valor) })).sort((a, b) => a.numero - b.numero),
  }));
  const pessoas = (pR ?? []) as { id: string; nome: string }[];
  const nome = (id: string) => pessoas.find((p) => p.id === id)?.nome ?? "?";
  const descontoDe = new Map(((regR ?? []) as { pessoa_id: string; retirada_desconto: number }[]).map((r) => [r.pessoa_id, num(r.retirada_desconto)]));
  const daPessoa = filtro ? todas.filter((r) => r.pessoa_id === filtro) : todas;
  const lista = ver === "todas" ? daPessoa : daPessoa.filter((r) => emAberto(r) > 0);
  // Monta o link mantendo o filtro de pessoa e a aba.
  const url = (o: { ver?: string; pessoa?: string; extra?: string }) => {
    const q = new URLSearchParams({ ver: o.ver ?? ver });
    const pe = o.pessoa ?? filtro;
    if (pe) q.set("pessoa", pe);
    return `/pessoas/retiradas?${q.toString()}${o.extra ? `&${o.extra}` : ""}`;
  };
  const comRetirada = [...new Set(todas.map((r) => r.pessoa_id))].map((id) => ({ id, nome: nome(id) })).sort((a, b) => a.nome.localeCompare(b.nome));
  const resumoPessoa = filtro ? daPessoa.reduce((t, r) => {
    const c = totalRetirada(r);
    const soma = (tp: string) => r.itens.filter((i) => (i.tipo ?? "descontar") === tp).reduce((x, i) => x + i.liquido, 0);
    return { pagar: t.pagar + c.total, aberto: t.aberto + emAberto(r), definir: t.definir + soma("a_definir"), nDefinir: t.nDefinir + c.qtd.a_definir, grat: t.grat + c.qtd.gratificacao };
  }, { pagar: 0, aberto: 0, definir: 0, nDefinir: 0, grat: 0 }) : null;
  const totalAberto = todas.reduce((t, r) => t + emAberto(r), 0);
  // Próximo dia 7: o deste mês se ainda não passou, senão o do mês seguinte.
  const venceProx = hoje.slice(8, 10) <= "07" ? `${hoje.slice(0, 7)}-07` : proximoDia7(hoje);
  const doProximo = todas.flatMap((r) => r.parcelas).filter((p) => p.situacao === "aberta" && p.vencimento <= venceProx);
  const semParcelas = todas.filter((r) => !r.parcelas.length);
  const aberta = abrir ? todas.find((r) => String(r.id) === abrir) ?? null : null;
  const conta = aberta ? totalRetirada(aberta) : null;

  return (
    <>
      <Cabecalho
        titulo="Retiradas"
        abas={[{ rotulo: "Folha e comissões", href: "/pessoas/folha" }, { rotulo: "Retiradas", href: "/pessoas/retiradas", ativa: true }]}
        descricao="Peças que a equipe leva da loja: desconto, prêmios abatidos e parcelas no dia 7. Na folha de cada mês você escolhe se desconta a parcela."
        acoes={<>
          <Link className="botao leve" href="/pessoas/folha"><Icone nome="folha" />Folha</Link>
          <Link className="botao" href={url({ extra: "nova=1" })} scroll={false}><Icone nome="mais" />Nova retirada</Link>
        </>}
      />
      <Suspense><AvisoDaUrl /></Suspense>

      <div className="kpis fx-kpis fx-fechamento">
        <Kpi destaque titulo="Em aberto" valor={reais(totalAberto)} nota={`${todas.filter((r) => emAberto(r) > 0).length} retiradas`} />
        <Kpi titulo={`Vence até ${dataCurta(venceProx).slice(0, 5)}`} valor={reais(doProximo.reduce((t, p) => t + p.valor, 0))} nota={`${doProximo.length} parcelas`} />
        <Kpi titulo="Sem parcelas" valor={reais(semParcelas.reduce((t, r) => t + totalRetirada(r).total, 0))} nota={semParcelas.length ? semParcelas.map((r) => nome(r.pessoa_id).split(" ")[0]).join(", ") : "tudo parcelado"} />
        <Kpi titulo="Retiradas no ano" valor={String(todas.filter((r) => r.data.slice(0, 4) === hoje.slice(0, 4)).length)} nota={`${reais(todas.filter((r) => r.data.slice(0, 4) === hoje.slice(0, 4)).reduce((t, r) => t + totalRetirada(r).total, 0))} no total`} />
      </div>

      <section className="painel">
        <div className="painel-topo">
          <nav className="abas" aria-label="Filtrar">
            <Link href={url({ ver: "abertas" })} className={ver !== "todas" ? "ativa" : undefined}>Em aberto</Link>
            <Link href={url({ ver: "todas" })} className={ver === "todas" ? "ativa" : undefined}>Todas</Link>
          </nav>
        </div>
        <nav className="rt-pessoas" aria-label="Filtrar por colaborador">
          <Link href={url({ pessoa: "" })} className={!filtro ? "ativa" : undefined}>Todas</Link>
          {comRetirada.map((p) => <Link key={p.id} href={url({ pessoa: p.id })} className={filtro === p.id ? "ativa" : undefined}>{p.nome.split(" ")[0]}</Link>)}
        </nav>
        {resumoPessoa && (
          <div className="rt-resumo-tipos rt-resumo-pessoa">
            <span className="rt-tipo-descontar"><b>A pagar</b> {reais(resumoPessoa.pagar)}</span>
            <span><b>Em aberto</b> {reais(resumoPessoa.aberto)}</span>
            {resumoPessoa.nDefinir > 0 && <span className="rt-tipo-a_definir"><b>A definir</b> {resumoPessoa.nDefinir} peças · {reais(resumoPessoa.definir)}</span>}
            {resumoPessoa.grat > 0 && <span><b>Gratificação</b> {resumoPessoa.grat} peças</span>}
          </div>
        )}
        {lista.length ? (
          <div className="rt-lista">
            <div className="rt-cab" aria-hidden="true"><span>Pessoa</span><span>Original</span><span>Desc.</span><span>A pagar</span><span>Parcelas</span><span>Em aberto</span></div>
            {lista.map((r) => {
              const c = totalRetirada(r);
              const original = c.original;
              const desc = original > 0 ? Math.max(0, 1 - c.total / original) : 0;
              const pagas = r.parcelas.filter((p) => p.situacao !== "aberta").length;
              const aberto = emAberto(r);
              return (
                <Link key={r.id} className="rt-linha" href={url({ extra: `retirada=${r.id}` })} scroll={false}>
                  <span className="rt-quem"><b>{nome(r.pessoa_id)}</b><small>{dataCurta(r.data)} · {c.qtd.descontar} p/ descontar{c.qtd.gratificacao ? ` · ${c.qtd.gratificacao} gratif.` : ""}{c.qtd.a_definir ? <> · <span className="rt-definir">{c.qtd.a_definir} a definir</span></> : null}</small></span>
                  <span className="rt-num" data-r="Original">{reais(original)}</span>
                  <span className="rt-num rt-pct" data-r="Desconto">{Math.round(desc * 100)}%</span>
                  <span className="rt-num rt-pagar" data-r="A pagar"><b>{reais(c.total)}</b></span>
                  <span className="rt-num" data-r="Parcelas">{r.parcelas.length ? `${pagas}/${r.parcelas.length} · ${reais(r.parcelas[0].valor)}` : <span className="etiqueta alerta">A definir</span>}</span>
                  <span className="rt-num" data-r="Em aberto">{aberto > 0 ? <b>{reais(aberto)}</b> : <span className="etiqueta ok">Quitada</span>}</span>
                </Link>
              );
            })}
          </div>
        ) : <Vazio titulo={ver === "todas" ? "Nenhuma retirada" : "Nada em aberto"} texto="Registre aqui as peças que a equipe leva da loja." />}
      </section>

      <Suspense>
        <JanelaLateral param="nova" titulo="Nova retirada" subtitulo="Peças, abatimentos e parcelas." larga>
          <FormRetirada hoje={hoje} pessoas={pessoas.map((p) => ({ ...p, desconto: descontoDe.get(p.id) ?? 0.3 }))} />
        </JanelaLateral>
      </Suspense>

      {aberta && conta && (
        <Suspense>
          <JanelaLateral param="retirada" valor={String(aberta.id)} titulo={`Retirada de ${nome(aberta.pessoa_id)}`} subtitulo={`${dataCurta(aberta.data)} · total ${reais(conta.total)}`} larga>
            <div className="bloco-janela">
              <h3>Peças</h3>
              <div className="rt-resumo-tipos">
                {(["descontar", "a_definir", "gratificacao"] as TipoPeca[]).map((t) => {
                  const g = aberta.itens.filter((i) => tipoDe(i) === t);
                  return g.length ? <span key={t} className={`rt-tipo-${t}`}><b>{TIPO_PECA[t].rotulo}</b> {g.length} · {reais(g.reduce((x, i) => x + i.liquido, 0))}</span> : null;
                })}
              </div>
              {conta.qtd.a_definir > 0 && (
                <div className="rt-grupo-acoes">
                  <form action={mudarTipoPeca}><input type="hidden" name="retirada" value={aberta.id} /><input type="hidden" name="tipo" value="descontar" /><BotaoEnviar className="botao leve pequeno" enviando={null}>A definir → descontar</BotaoEnviar></form>
                  <form action={mudarTipoPeca}><input type="hidden" name="retirada" value={aberta.id} /><input type="hidden" name="tipo" value="gratificacao" /><BotaoEnviar className="botao leve pequeno" enviando={null}>A definir → gratificação</BotaoEnviar></form>
                </div>
              )}
              <div className="rt-tab">
                <div className="rt-tab-linha rt-tab-cab" aria-hidden="true"><span>Data</span><span>Peça</span><span>Valor</span><span>Tipo</span><span>%</span><span>Total</span></div>
                {(["descontar", "a_definir", "gratificacao"] as TipoPeca[]).flatMap((t) => aberta.itens.filter((i) => tipoDe(i) === t)).map((i) => (
                  <div key={i.id} className={`rt-tab-linha${tipoDe(i) === "descontar" ? "" : " apagada"}`}>
                    <span className="rt-tab-data">{dataCurta(aberta.data).slice(0, 5)}</span>
                    <span className="rt-tab-peca">{i.descricao}</span>
                    <span className="rt-tab-n">{reais(i.preco)}</span>
                    <span className="rt-tab-tipo"><TipoPecaSelect item={i.id!} tipo={tipoDe(i)} /></span>
                    <span className="rt-tab-n">{pct(i.desconto)}</span>
                    <b className="rt-tab-n">{reais(i.liquido)}</b>
                  </div>
                ))}
              </div>
              <ul className="fx-lista">
                {aberta.abatimentos.map((a, k) => <li key={`a${k}`}><span>{a.descricao}</span><span className="fx-valor atrasado">−{reais(a.valor)}</span></li>)}
                {aberta.desconto_extra > 0 && <li><span>Desconto extra no total</span><span className="fx-valor">{Math.round(aberta.desconto_extra * 100)}%</span></li>}
              </ul>
              <div className="fx-rodape" style={{ margin: "8px 0 0" }}><span>Total a pagar{conta.combinado ? " (combinado)" : ""}</span><span>{reais(conta.total)}</span></div>
              {conta.combinado && Math.abs(conta.calculado - conta.total) > 0.009 && <p className="mini" style={{ marginTop: 8 }}>Pela conta daria {reais(conta.calculado)}; ficou combinado {reais(conta.total)}.</p>}
              {aberta.observacao && <p className="mini" style={{ marginTop: 8 }}>{aberta.observacao}</p>}
            </div>

            <div className="bloco-janela">
              <h3>Parcelas</h3>
              {aberta.parcelas.length ? (
                <ul className="fx-lista">
                  {aberta.parcelas.map((p) => {
                    const s = SITUACAO_PARCELA[p.situacao];
                    return (
                      <li key={p.id}>
                        <span><b>{p.numero}/{p.de}</b> · vence {dataCurta(p.vencimento)} · {reais(p.valor)}
                          <div className="mini">{p.folha_mes ? `Descontada na folha de ${dataCurta(p.folha_mes).slice(3)}` : ""}</div></span>
                        <span style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" }}>
                          <span className={`etiqueta ${s.classe}`}>{s.rotulo}</span>
                          {p.situacao === "aberta" ? <>
                            <form action={mudarParcela}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="situacao" value="paga" /><BotaoEnviar className="botao leve pequeno" enviando={null}>Paga</BotaoEnviar></form>
                            <form action={mudarParcela}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="situacao" value="perdoada" /><BotaoEnviar className="botao leve pequeno" enviando={null}>Perdoar</BotaoEnviar></form>
                          </> : (
                            <form action={mudarParcela}><input type="hidden" name="id" value={p.id} /><input type="hidden" name="situacao" value="aberta" /><BotaoEnviar className="botao-link" enviando={null}>Reabrir</BotaoEnviar></form>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <FormAcao acao={definirParcelas}>
                  <input type="hidden" name="id" value={aberta.id} />
                  <input type="hidden" name="total" value={conta.total} />
                  <p>Ainda sem parcelas. Total de {reais(conta.total)}.</p>
                  <div className="campos duas">
                    <div className="campo"><label htmlFor="dp-n">Quantas vezes</label><input id="dp-n" name="parcelas" inputMode="numeric" defaultValue="3" /></div>
                    <div className="campo"><label htmlFor="dp-v">Primeira vence</label><input id="dp-v" name="primeiro_vencimento" type="date" defaultValue={proximoDia7(hoje)} /></div>
                  </div>
                  <div style={{ marginTop: 12 }}><BotaoEnviar className="botao pequeno">Criar parcelas</BotaoEnviar></div>
                </FormAcao>
              )}
            </div>

            <div className="bloco-janela">
              <FormAcao acao={excluirRetirada}>
                <input type="hidden" name="id" value={aberta.id} />
                <BotaoEnviar className="botao-link perigo" enviando="Excluindo…">Excluir esta retirada</BotaoEnviar>
              </FormAcao>
            </div>
          </JanelaLateral>
        </Suspense>
      )}
    </>
  );
}
