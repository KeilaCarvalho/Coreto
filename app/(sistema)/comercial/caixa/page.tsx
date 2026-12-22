import Link from "next/link";
import { exigir } from "@/lib/sessao";
import { supabaseServidor } from "@/lib/supabase/server";
import { Cabecalho, Vazio } from "@/components/cabecalho";
import { Kpi } from "@/components/painel";
import { FormAcao, BotaoEnviar } from "@/components/form-acao";
import { NovaVenda } from "@/components/caixa/nova-venda";
import { reais, quando } from "@/lib/formatos";
import { nomeForma, rotuloPagamento } from "@/lib/caixa";
import { abrirCaixa, cancelarVenda, fecharCaixa, movimentarCaixa } from "./acoes";

export const metadata = { title: "Caixa" };

type Sessao = { id: number; aberto_em: string; fundo_troco: number; fechado_em: string | null; dinheiro_contado: number | null };
type Venda = {
  id: number; numero: number; feita_em: string; vendedora_id: string | null; cliente_nome: string | null; pecas: number; total: number; troco: number; trocas: number; desconto: number;
  situacao: string; motivo_cancelamento: string | null;
  venda_pagamentos: { forma: string; maquina: string | null; parcelas: number; valor: number }[];
  venda_itens: { tipo: string; descricao: string; quantidade: number; total: number }[];
};
type Mov = { id: number; tipo: string; valor: number; motivo: string | null; feito_em: string };

const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

export default async function Caixa({ searchParams }: { searchParams: Promise<{ aba?: string }> }) {
  const sessao = await exigir("comercial");
  const { aba } = await searchParams;
  const sb = await supabaseServidor();
  const podeVender = sessao.pode("comercial", "criar");
  const podeCancelar = sessao.pode("comercial", "aprovar");

  const { data: abertaR, error } = await sb.from("caixa_sessoes").select("id, aberto_em, fundo_troco, fechado_em, dinheiro_contado").is("fechado_em", null).maybeSingle();
  if (error) {
    return (
      <>
        <Cabecalho titulo="Caixa" />
        <section className="painel em-breve-caixa"><h2>O caixa está sendo preparado</h2><p>Falta só ligar a parte do banco de dados. Enquanto isso, as vendas continuam no Hera.</p></section>
      </>
    );
  }
  const aberta = abertaR as Sessao | null;

  if (!aberta) {
    const { data: ultimaR } = await sb.from("caixa_sessoes").select("id, aberto_em, fundo_troco, fechado_em, dinheiro_contado").order("id", { ascending: false }).limit(1).maybeSingle();
    const ultima = ultimaR as Sessao | null;
    return (
      <>
        <Cabecalho titulo="Caixa" descricao="Vendas da loja sem nota fiscal: peças, trocas, formas de pagamento e conferência da gaveta." />
        <section className="painel pdv-abrir">
          <h2>O caixa está fechado</h2>
          {ultima?.fechado_em && <p className="mini">Último fechamento: {quando(ultima.fechado_em)}</p>}
          {podeVender ? (
            <FormAcao acao={abrirCaixa} className="pdv-abrir-form">
              <div className="campo">
                <label htmlFor="fundo">Dinheiro na gaveta para troco</label>
                <input id="fundo" name="fundo" inputMode="decimal" placeholder="0,00" />
              </div>
              <BotaoEnviar enviando="Abrindo…">Abrir caixa</BotaoEnviar>
            </FormAcao>
          ) : <p>Peça para quem cuida da loja abrir o caixa.</p>}
        </section>
      </>
    );
  }

  const [{ data: vendasR }, { data: movsR }, { data: vendR }, { data: esperadoR }] = await Promise.all([
    sb.from("vendas").select("id, numero, feita_em, vendedora_id, cliente_nome, pecas, total, troco, trocas, desconto, situacao, motivo_cancelamento, venda_pagamentos(forma, maquina, parcelas, valor), venda_itens(tipo, descricao, quantidade, total)")
      .eq("sessao_id", aberta.id).order("id", { ascending: false }),
    sb.from("caixa_movimentos").select("id, tipo, valor, motivo, feito_em").eq("sessao_id", aberta.id).order("id"),
    sb.rpc("caixa_vendedoras"),
    sb.rpc("caixa_dinheiro_esperado", { p_sessao: aberta.id }),
  ]);
  const vendas = (vendasR ?? []) as Venda[];
  const movs = (movsR ?? []) as Mov[];
  const vendedoras = (vendR ?? []) as { id: string; nome: string }[];
  const nomeVend = (id: string | null) => vendedoras.find((v) => v.id === id)?.nome ?? "—";
  const validas = vendas.filter((v) => v.situacao === "concluida");
  const total = validas.reduce((t, v) => t + Number(v.total), 0);
  const pecas = validas.reduce((t, v) => t + v.pecas, 0);
  const porForma = new Map<string, number>();
  for (const v of validas) for (const p of v.venda_pagamentos) porForma.set(p.forma, (porForma.get(p.forma) ?? 0) + Number(p.valor));
  if (porForma.has("dinheiro")) porForma.set("dinheiro", porForma.get("dinheiro")! - validas.reduce((t, v) => t + Number(v.troco), 0));
  const porVendedora = new Map<string, number>();
  for (const v of validas) porVendedora.set(nomeVend(v.vendedora_id), (porVendedora.get(nomeVend(v.vendedora_id)) ?? 0) + Number(v.total));
  const esperado = Number(esperadoR ?? 0);
  const verDia = aba === "dia";

  return (
    <>
      <Cabecalho titulo="Caixa" descricao={`Aberto ${quando(aberta.aberto_em)} · ${validas.length} ${validas.length === 1 ? "venda" : "vendas"} · ${reais(total)}`} />
      <nav className="abas abas-pagina pdv-abas" aria-label="Caixa">
        <Link href="/comercial/caixa" className={!verDia ? "ativa" : undefined}>Vender</Link>
        <Link href="/comercial/caixa?aba=dia" className={verDia ? "ativa" : undefined}>Caixa de hoje ({validas.length})</Link>
      </nav>

      {!verDia ? (
        podeVender ? <NovaVenda vendedoras={vendedoras} eu={sessao.pessoa?.id ?? null} /> : <section className="painel"><p>Seu perfil pode ver o caixa, mas não registrar vendas.</p></section>
      ) : (
        <>
          <div className="kpis">
            <Kpi titulo="Vendido" info="Soma das vendas deste caixa aberto, sem as canceladas." valor={reais(total)} nota={`${validas.length} vendas · ${pecas} peças`} destaque />
            <Kpi titulo="Ticket médio" info="Vendido ÷ número de vendas deste caixa." valor={reais(validas.length ? total / validas.length : 0)} nota={pecas && validas.length ? `${(pecas / validas.length).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} peças por venda` : "—"} />
            <Kpi titulo="Dinheiro na gaveta" info="Troco inicial + vendas em dinheiro + suprimentos − sangrias e trocos." valor={reais(esperado)} nota={`troco inicial ${reais(Number(aberta.fundo_troco))}`} />
            <Kpi titulo="Trocas" valor={reais(validas.reduce((t, v) => t + Number(v.trocas), 0))} nota={`${vendas.length - validas.length} canceladas`} />
          </div>

          <div className="pdv-dia">
            <section className="painel">
              <div className="painel-topo"><h2>Por forma de pagamento</h2></div>
              {porForma.size ? (
                <ul className="pdv-resumo">{[...porForma.entries()].sort((a, b) => b[1] - a[1]).map(([f, v]) => <li key={f}><span>{nomeForma(f)}</span><strong>{reais(v)}</strong></li>)}</ul>
              ) : <p className="mini" style={{ padding: "0 20px 20px" }}>Nenhuma venda ainda.</p>}
              {porVendedora.size > 0 && (
                <>
                  <div className="painel-topo"><h2>Por vendedora</h2></div>
                  <ul className="pdv-resumo">{[...porVendedora.entries()].sort((a, b) => b[1] - a[1]).map(([n, v]) => <li key={n}><span>{n}</span><strong>{reais(v)}</strong></li>)}</ul>
                </>
              )}
            </section>

            {podeVender && (
              <section className="painel pdv-gaveta">
                <div className="painel-topo"><h2>Gaveta</h2></div>
                {movs.length > 0 && (
                  <ul className="pdv-resumo">{movs.map((m) => <li key={m.id}><span>{m.tipo === "sangria" ? "Sangria" : "Suprimento"} {hora(m.feito_em)}{m.motivo ? ` · ${m.motivo}` : ""}</span><strong>{m.tipo === "sangria" ? "− " : "+ "}{reais(Number(m.valor))}</strong></li>)}</ul>
                )}
                <details className="pdv-det">
                  <summary>Sangria ou suprimento</summary>
                  <FormAcao acao={movimentarCaixa} limparAoSalvar className="campos">
                    <div className="chips" role="radiogroup" style={{ marginTop: 0 }}>
                      <label className="pdv-radio"><input type="radio" name="tipo" value="sangria" defaultChecked /> Sangria (tirar)</label>
                      <label className="pdv-radio"><input type="radio" name="tipo" value="suprimento" /> Suprimento (colocar)</label>
                    </div>
                    <div className="campos duas">
                      <div className="campo"><label htmlFor="mv-valor">Valor</label><input id="mv-valor" name="valor" inputMode="decimal" required /></div>
                      <div className="campo"><label htmlFor="mv-motivo">Motivo</label><input id="mv-motivo" name="motivo" placeholder="Ex.: depósito, lanche" /></div>
                    </div>
                    <BotaoEnviar className="botao secundario">Registrar</BotaoEnviar>
                  </FormAcao>
                </details>
                <details className="pdv-det">
                  <summary>Fechar o caixa</summary>
                  <FormAcao acao={fecharCaixa} className="campos">
                    <p className="mini">O sistema espera <strong>{reais(esperado)}</strong> em dinheiro na gaveta. Conte e digite o que tem.</p>
                    <div className="campo"><label htmlFor="fc-contado">Dinheiro contado</label><input id="fc-contado" name="contado" inputMode="decimal" required /></div>
                    <div className="campo"><label htmlFor="fc-obs">Observação</label><input id="fc-obs" name="observacao" placeholder="Se sobrou ou faltou, explique aqui" /></div>
                    <BotaoEnviar className="botao" enviando="Fechando…">Fechar caixa</BotaoEnviar>
                  </FormAcao>
                </details>
              </section>
            )}
          </div>

          <section className="painel">
            <div className="painel-topo"><h2>Vendas deste caixa</h2></div>
            {vendas.length ? (
              <ul className="pdv-vendas">
                {vendas.map((v) => (
                  <li key={v.id} className={v.situacao === "cancelada" ? "cancelada" : ""}>
                    <details>
                      <summary>
                        <span className="pdv-v-num">nº {v.numero}</span>
                        <span className="pdv-v-quem"><strong>{v.cliente_nome ?? "Cliente sem cadastro"}</strong><span className="mini">{hora(v.feita_em)} · {nomeVend(v.vendedora_id)} · {v.pecas} {v.pecas === 1 ? "peça" : "peças"}</span></span>
                        <span className="pdv-v-total">{v.situacao === "cancelada" ? <span className="etiqueta erro">Cancelada</span> : reais(Number(v.total))}</span>
                      </summary>
                      <div className="pdv-v-corpo">
                        <ul>{v.venda_itens.map((i, k) => <li key={k}><span>{i.tipo === "troca" ? "Troca: " : ""}{i.quantidade}× {i.descricao}</span><span>{i.tipo === "troca" ? "− " : ""}{reais(Number(i.total))}</span></li>)}</ul>
                        {Number(v.desconto) > 0 && <p className="mini">Desconto {reais(Number(v.desconto))}</p>}
                        <p className="mini">{v.venda_pagamentos.map((p) => `${rotuloPagamento(p)} ${reais(Number(p.valor))}`).join(" + ")}{Number(v.troco) > 0 ? ` · troco ${reais(Number(v.troco))}` : ""}</p>
                        {v.situacao === "cancelada" && <p className="mini">Motivo: {v.motivo_cancelamento}</p>}
                        {podeCancelar && v.situacao === "concluida" && (
                          <FormAcao acao={cancelarVenda} className="pdv-cancelar">
                            <input type="hidden" name="venda_id" value={v.id} />
                            <input name="motivo" placeholder="Motivo do cancelamento" aria-label="Motivo do cancelamento" required />
                            <BotaoEnviar className="botao perigo pequeno" enviando="Cancelando…">Cancelar venda nº {v.numero}</BotaoEnviar>
                          </FormAcao>
                        )}
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
            ) : (
              <Vazio titulo="Nenhuma venda neste caixa" texto="As vendas registradas aparecem aqui, com as peças e as formas de pagamento." />
            )}
          </section>
        </>
      )}
    </>
  );
}
