import Link from "next/link";
import { Suspense } from "react";
import { exigir } from "@/lib/sessao";
import { supabaseServidor } from "@/lib/supabase/server";
import { Cabecalho, Vazio } from "@/components/cabecalho";
import { Icone } from "@/components/icone";
import { Kpi } from "@/components/painel";
import { AvisoDaUrl } from "@/components/janela-lateral";
import { FaixaContaAzul } from "@/components/contaazul/faixa";
import { estadoContaAzul } from "@/lib/contaazul";
import { prazo } from "@/lib/contas-pagar";
import { hojeSP } from "@/lib/tarefas";
import { dataCurta, reais } from "@/lib/formatos";

export const metadata = { title: "Contas a receber" };

type Receber = {
  id: number; cliente: string; descricao: string; categoria: string | null; conta: string | null; vencimento: string;
  situacao: string | null; valor: number; valor_pago: number; em_aberto: number; pago_em: string | null;
};
const NOMES_MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

export default async function ContasReceber({ searchParams }: { searchParams: Promise<{ mes?: string; ver?: string }> }) {
  const sessao = await exigir("financeiro");
  const { mes: mesParam, ver } = await searchParams;
  const supabase = await supabaseServidor();
  const hoje = hojeSP();
  const mes = /^\d{4}-\d{2}-01$/.test(mesParam ?? "") ? mesParam! : `${hoje.slice(0, 7)}-01`;
  const [ma, mm] = mes.split("-").map(Number);
  const fimMes = new Date(Date.UTC(ma, mm, 0)).toISOString().slice(0, 10);
  const anterior = new Date(Date.UTC(ma, mm - 2, 1)).toISOString().slice(0, 10);
  const seguinte = new Date(Date.UTC(ma, mm, 1)).toISOString().slice(0, 10);
  const recebidas = ver === "recebidas";

  const [ca, abertasR, doMesR, pagasR] = await Promise.all([
    estadoContaAzul(supabase),
    supabase.from("contas_receber").select("vencimento, em_aberto").gt("em_aberto", 0).limit(5000),
    supabase.from("contas_receber").select("*").gt("em_aberto", 0).gte("vencimento", mes).lte("vencimento", fimMes).order("vencimento").order("cliente"),
    supabase.from("contas_receber").select("*").gt("valor_pago", 0).gte("pago_em", mes).lte("pago_em", fimMes).order("pago_em", { ascending: false }),
  ]);
  const num = (r: Receber) => ({ ...r, valor: Number(r.valor), valor_pago: Number(r.valor_pago), em_aberto: Number(r.em_aberto) });
  const abertas = (abertasR.data ?? []) as { vencimento: string; em_aberto: number }[];
  const doMes = ((doMesR.data ?? []) as Receber[]).map(num);
  const pagas = ((pagasR.data ?? []) as Receber[]).map(num);
  const soma = (l: { em_aberto: number }[]) => l.reduce((t, c) => t + Number(c.em_aberto), 0);
  const atrasadas = abertas.filter((c) => c.vencimento < hoje);
  const lista = recebidas ? pagas : doMes;
  const base = (extra: string) => `/financeiro/receber?mes=${mes}${extra}`;

  return (
    <>
      <Cabecalho
        titulo="Contas"
        abas={[{ rotulo: "A pagar", href: "/financeiro/contas" }, { rotulo: "A receber", href: "/financeiro/receber", ativa: true }]}
        descricao="O que está para entrar e o que já entrou, direto do Conta Azul."
        trilha={[{ rotulo: "Financeiro", href: "/financeiro/fluxo" }]}
      />
      <Suspense><AvisoDaUrl /></Suspense>
      <FaixaContaAzul conectado={ca.conectado} quando={ca.quando} erro={ca.erro} podeConectar={sessao.pode("financeiro", "criar")} />

      {!ca.conectado && !abertas.length && !pagas.length ? (
        <section className="painel"><Vazio titulo="Conecte o Conta Azul" texto="As contas a receber aparecem aqui assim que o Conta Azul estiver conectado." /></section>
      ) : (
        <>
          <div className="kpis fx-kpis fx-fechamento">
            <Kpi destaque titulo="Em aberto (tudo)" info="Tudo o que está para receber no Conta Azul, de qualquer mês (Pix parcelado e outras contas a receber)." valor={reais(soma(abertas))} nota={`${abertas.length} ${abertas.length === 1 ? "conta" : "contas"}`} />
            <Kpi titulo="Atrasado" info="Contas a receber que já venceram e continuam em aberto no Conta Azul." valor={reais(soma(atrasadas))} nota={`${atrasadas.length} vencida${atrasadas.length === 1 ? "" : "s"}`} chip={atrasadas.length ? "Cobrar " : undefined} />
            <Kpi titulo={`A receber em ${NOMES_MES[mm - 1]}`} info="Contas a receber com vencimento neste mês que ainda estão em aberto." valor={reais(soma(doMes))} nota={`${doMes.length} ${doMes.length === 1 ? "conta" : "contas"} em aberto`} />
            <Kpi titulo={`Recebido em ${NOMES_MES[mm - 1]}`} info="Valores que tiveram baixa de recebimento neste mês no Conta Azul." valor={reais(pagas.reduce((t, c) => t + c.valor_pago, 0))} nota={`${pagas.length} ${pagas.length === 1 ? "recebimento" : "recebimentos"}`} />
          </div>

          <div className="cp-mes">
            <Link className="botao leve pequeno" href={`/financeiro/receber?mes=${anterior}${recebidas ? "&ver=recebidas" : ""}`} aria-label="Mês anterior">‹</Link>
            <strong>{NOMES_MES[mm - 1]} {ma}</strong>
            <Link className="botao leve pequeno" href={`/financeiro/receber?mes=${seguinte}${recebidas ? "&ver=recebidas" : ""}`} aria-label="Próximo mês">›</Link>
          </div>

          <section className="painel">
            <div className="painel-topo">
              <nav className="abas" aria-label="Ver">
                <Link href={base("")} className={!recebidas ? "ativa" : undefined}>Em aberto · vencem no mês</Link>
                <Link href={base("&ver=recebidas")} className={recebidas ? "ativa" : undefined}>Recebidas no mês</Link>
              </nav>
            </div>
            {lista.length ? (
              <div className="tabela-rolagem">
                <table className="tabela">
                  <thead><tr>
                    <th>{recebidas ? "Recebido em" : "Vencimento"}</th><th>Cliente</th><th>Descrição</th><th>Categoria</th><th>Conta</th>
                    <th className="num">{recebidas ? "Recebido" : "Em aberto"}</th><th>{recebidas ? "Vencimento" : "Prazo"}</th>
                  </tr></thead>
                  <tbody>
                    {lista.map((c) => {
                      const pz = prazo(c.vencimento, hoje);
                      return (
                        <tr key={c.id}>
                          <td data-rotulo={recebidas ? "Recebido em" : "Vencimento"}>{dataCurta(recebidas ? c.pago_em! : c.vencimento)}</td>
                          <td data-rotulo="Cliente"><b>{c.cliente || "—"}</b></td>
                          <td data-rotulo="Descrição" className="mini">{c.descricao}</td>
                          <td data-rotulo="Categoria" className="mini">{c.categoria ?? "—"}</td>
                          <td data-rotulo="Conta" className="mini">{c.conta ?? "—"}</td>
                          <td data-rotulo={recebidas ? "Recebido" : "Em aberto"} className="num"><b>{reais(recebidas ? c.valor_pago : c.em_aberto)}</b>
                            {recebidas && c.em_aberto > 0 && <div className="mini">falta {reais(c.em_aberto)}</div>}</td>
                          <td data-rotulo={recebidas ? "Vencimento" : "Prazo"}>{recebidas ? dataCurta(c.vencimento) : <span className={`etiqueta ${pz.classe}`}>{pz.rotulo.replace("Atrasada", "Vencida há")}</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : <p className="painel-corpo mini">{recebidas ? "Nada recebido neste mês." : "Nada em aberto vencendo neste mês."}</p>}
            {recebidas && <p className="painel-corpo mini">A data de recebimento é a da baixa no Conta Azul.</p>}
          </section>
        </>
      )}
    </>
  );
}
