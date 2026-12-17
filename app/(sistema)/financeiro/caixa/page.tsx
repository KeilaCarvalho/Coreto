import Link from "next/link";
import { redirect } from "next/navigation";
import { PERFIS_FLUXO_CAIXA } from "@/lib/navegacao";
import { exigir } from "@/lib/sessao";
import { supabaseServidor } from "@/lib/supabase/server";
import { Cabecalho, Vazio } from "@/components/cabecalho";
import { Icone } from "@/components/icone";
import { corBanco } from "@/lib/bancos";
import { diasDeVenda, lerLinhas, lerVendas, nomeDoDia, somarDias, vendasPorDia } from "@/lib/fluxo";
import { eCartao, lojaFechada, mediaPorDiaDaSemana, projetar, type DiaCaixa, type Movimento, type MovimentoDia } from "@/lib/fluxo-caixa";
import { dataCurta, reais } from "@/lib/formatos";

export const metadata = { title: "Fluxo de caixa" };

const hojeSP = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const PERIODOS = [15, 30, 60, 90];
const MINIMOS = [0, 1000, 2000, 5000, 10000];
const ABREV: Record<string, string> = { segunda: "seg", terça: "ter", quarta: "qua", quinta: "qui", sexta: "sex", sábado: "sáb", domingo: "dom" };
const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const iniciais = (nome: string) => nome.split(/[\s-]+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();

type Params = { dias?: string; vendas?: string; atrasadas?: string; minimo?: string };

function classeSaldo(v: number, minimo: number) {
  return v < 0 ? "negativo" : v < minimo ? "apertado" : "";
}

function ListaContas({ movimentos, tipo }: { movimentos: MovimentoDia[]; tipo: "pagar" | "receber" }) {
  const lista = movimentos.filter((m) => m.tipo === tipo);
  if (!lista.length) return <span className="mini">—</span>;
  const total = lista.reduce((t, m) => t + m.valor, 0);
  return (
    <details className="fc-contas">
      <summary><b>{tipo === "pagar" ? "−" : "+"} {reais(total)}</b> <span className="mini">{lista.length} {lista.length === 1 ? "conta" : "contas"}</span></summary>
      <ul>
        {lista.map((m, i) => (
          <li key={i}>
            <span><b>{m.quem || "—"}</b>{m.descricao && <small>{m.descricao}</small>}
              <small>{m.banco}{eCartao(m.conta) ? ` · ${m.conta}` : ""}{m.atrasada ? ` · venceu ${dataCurta(m.vencimento)}` : ""}</small></span>
            <span className="fx-valor">{reais(m.valor)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Grafico({ linhas, minimo }: { linhas: DiaCaixa[]; minimo: number }) {
  const valores = linhas.map((l) => l.saldoTotal);
  const max = Math.max(minimo, 0, ...valores);
  const min = Math.min(0, ...valores);
  const faixa = max - min || 1;
  const L = 1000, A = 200, larg = L / linhas.length;
  const y = (v: number) => ((max - v) / faixa) * A;
  const passo = linhas.length > 45 ? 7 : linhas.length > 20 ? 3 : 1;
  return (
    <div className="fc-grafico">
      <svg viewBox={`0 0 ${L} ${A}`} preserveAspectRatio="none" role="img" aria-label="Saldo total previsto, dia a dia">
        {minimo > 0 && <line x1="0" x2={L} y1={y(minimo)} y2={y(minimo)} className="fc-linha-minimo" />}
        {linhas.map((l, i) => {
          const v = l.saldoTotal, topo = Math.min(y(v), y(0)), alt = Math.max(1.5, Math.abs(y(v) - y(0)));
          return <rect key={l.data} x={i * larg + larg * 0.15} width={larg * 0.7} y={topo} height={alt} rx={Math.min(4, larg * 0.2)} className={`fc-barra ${classeSaldo(v, minimo)}`}><title>{`${ddmm(l.data)}: ${reais(v)}`}</title></rect>;
        })}
        <line x1="0" x2={L} y1={y(0)} y2={y(0)} className="fc-linha-zero" />
      </svg>
      <div className="fc-eixo">
        {linhas.map((l, i) => <span key={l.data}>{i % passo === 0 ? ddmm(l.data) : ""}</span>)}
      </div>
    </div>
  );
}

export default async function FluxoDeCaixa({ searchParams }: { searchParams: Promise<Params> }) {
  const sessao = await exigir("financeiro");
  if (!sessao.perfilNome || !PERFIS_FLUXO_CAIXA.includes(sessao.perfilNome)) redirect("/?aviso=sem-permissao");
  const p = await searchParams;
  const dias = PERIODOS.includes(Number(p.dias)) ? Number(p.dias) : 30;
  const comVendas = p.vendas !== "sem";
  const comAtrasadas = p.atrasadas !== "fora";
  const minimo = MINIMOS.includes(Number(p.minimo)) ? Number(p.minimo) : 2000;
  const hoje = hojeSP();
  const link = (mudar: Partial<Record<keyof Params, string | number>>) => {
    const atual: Record<string, string> = { dias: String(dias), vendas: comVendas ? "com" : "sem", atrasadas: comAtrasadas ? "dentro" : "fora", minimo: String(minimo) };
    for (const [k, v] of Object.entries(mudar)) atual[k] = String(v);
    return `/financeiro/caixa?${new URLSearchParams(atual).toString()}`;
  };

  const supabase = await supabaseServidor();
  const { data: ultimoR } = await supabase.from("fluxo_dias").select("data, saldos, a_receber")
    .lte("data", hoje).neq("saldos", "[]").order("data", { ascending: false }).limit(1).maybeSingle();
  const ultimo = ultimoR as { data: string; saldos: unknown; a_receber: unknown } | null;

  const cabecalho = (
    <Cabecalho
      titulo="Fluxo de caixa"
      descricao="Parte do saldo lançado de cada banco, soma o que entra e tira as contas a pagar, dia a dia."
      trilha={[{ rotulo: "Financeiro", href: "/financeiro/fluxo" }]}
      acoes={<>
        <Link className="botao leve" href="/financeiro/fluxo"><Icone nome="financeiro" />Lançar saldos</Link>
        <Link className="botao leve" href="/financeiro/contas"><Icone nome="banco" />Contas a pagar</Link>
      </>}
    />
  );
  if (!ultimo) return <>{cabecalho}<section className="painel"><Vazio titulo="Falta um saldo lançado" texto="O fluxo de caixa parte dos saldos dos bancos. Lance os saldos no Fluxo financeiro e volte aqui." /></section></>;

  const inicio = ultimo.data;
  const fim = somarDias(inicio, dias - 1);
  const [pagarR, receberR, vendasR, sincR] = await Promise.all([
    supabase.from("contas_pagar").select("vencimento, fornecedor, descricao, conta, em_aberto").gt("em_aberto", 0).lte("vencimento", fim).order("vencimento").limit(5000),
    supabase.from("contas_receber").select("vencimento, cliente, descricao, conta, em_aberto").gt("em_aberto", 0).lte("vencimento", fim).order("vencimento").limit(5000),
    supabase.from("fluxo_dias").select("data, vendas").gte("data", somarDias(hoje, -35)).lt("data", hoje).order("data"),
    supabase.from("contaazul_sincronizacoes").select("fim").eq("ok", true).order("inicio", { ascending: false }).limit(1).maybeSingle(),
  ]);

  const movimentos: Movimento[] = [
    ...((pagarR.data ?? []) as { vencimento: string; fornecedor: string; descricao: string; conta: string | null; em_aberto: number }[])
      .map((c) => ({ tipo: "pagar" as const, vencimento: c.vencimento, quem: c.fornecedor, descricao: c.descricao, conta: c.conta, valor: Number(c.em_aberto) })),
    ...((receberR.data ?? []) as { vencimento: string; cliente: string; descricao: string; conta: string | null; em_aberto: number }[])
      .map((c) => ({ tipo: "receber" as const, vencimento: c.vencimento, quem: c.cliente, descricao: c.descricao, conta: c.conta, valor: Number(c.em_aberto) })),
  ];

  // Vendas de cada dia das últimas 5 semanas, para a média por dia da semana (o Pix em aberto já vem do Conta Azul).
  const vendasDias: { dia: string; valor: number }[] = [];
  for (const l of (vendasR.data ?? []) as { data: string; vendas: unknown }[]) {
    const dv = diasDeVenda(l.data);
    if (dv.length) vendasDias.push(...vendasPorDia({ diasVenda: dv, vendasDia: lerVendas(l.vendas, dv.length).filter((v) => !/aberto|parcelad/i.test(v.nome)) }));
  }
  const media = mediaPorDiaDaSemana(vendasDias);
  const temMedia = media.some((v) => v > 0);

  const saldos = lerLinhas(ultimo.saldos);
  const r = projetar({ inicio, dias, saldos, movimentos, vendasMedia: comVendas && temMedia ? media : null, comAtrasadas });
  const semData = lerLinhas(ultimo.a_receber).filter((l) => !/pix parcelado/i.test(l.nome)); // o Pix parcelado já vem do Conta Azul, com data
  const totalAtrasadas = r.atrasadas.filter((m) => m.tipo === "pagar").reduce((t, m) => t + m.valor, 0);
  const atrasadasReceber = r.atrasadas.filter((m) => m.tipo === "receber").reduce((t, m) => t + m.valor, 0);
  const primeiroTotalNeg = r.linhas.find((l) => l.saldoTotal < 0);
  const primeiroApertado = r.linhas.find((l) => l.saldoTotal < minimo);
  const sinc = (sincR.data as { fim: string | null } | null)?.fim;
  const linhasTabela = r.linhas.filter((l) => !(lojaFechada(l.data) && !l.movimentos.length) || l.data === inicio);
  const mediaSemana = media.reduce((t, v) => t + v, 0);

  return (
    <>
      {cabecalho}

      <div className="fc-filtros">
        <nav className="abas" aria-label="Período">
          {PERIODOS.map((n) => <Link key={n} href={link({ dias: n })} className={n === dias ? "ativa" : undefined}>{n} dias</Link>)}
        </nav>
        <nav className="abas" aria-label="Vendas previstas">
          <Link href={link({ vendas: "com" })} className={comVendas ? "ativa" : undefined}>Com vendas previstas</Link>
          <Link href={link({ vendas: "sem" })} className={!comVendas ? "ativa" : undefined}>Só Conta Azul</Link>
        </nav>
        <nav className="abas" aria-label="Contas vencidas">
          <Link href={link({ atrasadas: "dentro" })} className={comAtrasadas ? "ativa" : undefined}>Vencidas entram hoje</Link>
          <Link href={link({ atrasadas: "fora" })} className={!comAtrasadas ? "ativa" : undefined}>Deixar vencidas fora</Link>
        </nav>
        <nav className="abas" aria-label="Avisar quando o saldo ficar abaixo de">
          {MINIMOS.map((m) => <Link key={m} href={link({ minimo: m })} className={m === minimo ? "ativa" : undefined} title="Avisar quando o saldo ficar abaixo deste valor">{m ? `Mín. ${reais(m).replace(",00", "")}` : "Avisar só negativo"}</Link>)}
        </nav>
      </div>

      {inicio < hoje && <p className="aviso alerta" role="status"><Icone nome="alerta" />O último saldo lançado é de {dataCurta(inicio)}. Lance os saldos de hoje no <Link href="/financeiro/fluxo">Fluxo financeiro</Link> para o fluxo partir do número certo.</p>}
      {primeiroTotalNeg
        ? <p className="aviso erro" role="status"><Icone nome="alerta" />Em {nomeDoDia(primeiroTotalNeg.data)}, {dataCurta(primeiroTotalNeg.data)}, o saldo total previsto fica negativo: {reais(primeiroTotalNeg.saldoTotal)}.</p>
        : primeiroApertado && minimo > 0
        ? <p className="aviso alerta" role="status"><Icone nome="alerta" />Em {nomeDoDia(primeiroApertado.data)}, {dataCurta(primeiroApertado.data)}, o saldo total previsto fica abaixo de {reais(minimo)}: {reais(primeiroApertado.saldoTotal)}.</p>
        : <p className="aviso ok" role="status"><Icone nome="certo" />O saldo total previsto fica acima de {reais(minimo)} em todos os dias até {dataCurta(r.fim)}.</p>}

      <section className="kpis fx-kpis" aria-label="Resumo do período">
        <div className="kpi destaque">
          <div className="kpi-topo"><span>Saldo em {ddmm(inicio)}</span></div>
          <p className="kpi-valor">{reais(r.saldoInicial)}</p>
          <p className="kpi-nota">somando os bancos lançados</p>
        </div>
        <div className="kpi">
          <div className="kpi-topo"><span>Sai até {ddmm(r.fim)}</span></div>
          <p className="kpi-valor">{reais(r.totais.sai)}</p>
          <p className="kpi-nota">contas a pagar em aberto{comAtrasadas && totalAtrasadas > 0 ? `, com ${reais(totalAtrasadas)} vencidas` : ""}</p>
        </div>
        <div className="kpi">
          <div className="kpi-topo"><span>Entra até {ddmm(r.fim)}</span></div>
          <p className="kpi-valor">{reais(r.totais.entra + r.totais.vendas)}</p>
          <p className="kpi-nota">{reais(r.totais.entra)} a receber{comVendas && temMedia ? ` + ${reais(r.totais.vendas)} de vendas previstas` : ""}</p>
        </div>
        <div className="kpi">
          <div className="kpi-topo"><span>Saldo em {ddmm(r.fim)}</span></div>
          <p className={`kpi-valor ${r.totais.saldoFinal < 0 ? "fc-negativo" : ""}`}>{reais(r.totais.saldoFinal)}</p>
          <p className="kpi-nota">menor saldo: {reais(r.menor.valor)} em {ddmm(r.menor.data)}</p>
        </div>
      </section>

      <section className="painel" style={{ marginBottom: 16 }}>
        <div className="painel-topo">
          <div><h2>Saldo total previsto</h2><p>{comVendas && temMedia ? "Com as vendas previstas pela média das últimas semanas." : "Só com o que está no Conta Azul, sem as vendas da loja."} Linha tracejada: {reais(minimo)}.</p></div>
          <div className="legenda"><span><i style={{ background: "var(--marca)" }} />Folgado</span><span><i style={{ background: "#f2d98a" }} />Apertado</span><span><i style={{ background: "var(--erro)" }} />Negativo</span></div>
        </div>
        <div className="painel-corpo"><Grafico linhas={r.linhas} minimo={minimo} /></div>
      </section>

      <section className="painel" style={{ marginBottom: 16 }}>
        <div className="painel-topo">
          <div><h2>Cada banco</h2><p>Saldo lançado menos as contas que saem dele, sem contar as vendas da loja. Mostra até quando cada conta precisa receber dinheiro.</p></div>
        </div>
        <div className="fc-bancos">
          {r.alertas.map((a) => {
            const cor = corBanco(a.banco);
            const classe = a.inicial < 0 || a.primeiroNegativo ? "negativo" : a.pior < minimo ? "apertado" : "";
            return (
              <div key={a.banco} className={`fc-banco ${classe}`}>
                <div className="fc-banco-topo"><span className="marcador banco" style={{ background: cor.fundo, color: cor.texto }}>{iniciais(a.banco)}</span><b>{a.banco}</b></div>
                <dl>
                  <div><dt>Hoje</dt><dd>{reais(a.inicial)}</dd></div>
                  <div><dt>Em {ddmm(r.fim)}</dt><dd className={a.fim < 0 ? "fc-negativo" : undefined}>{reais(a.fim)}</dd></div>
                </dl>
                <p className="mini">{a.inicial < 0
                  ? "Já começa negativo."
                  : a.primeiroNegativo
                  ? <>Fica negativo em <b>{ddmm(a.primeiroNegativo)}</b> ({reais(a.valorNoDia)}). Precisa entrar dinheiro nele até lá.</>
                  : a.pior < minimo
                  ? <>Menor saldo: {reais(a.pior)} em {ddmm(a.piorDia)}.</>
                  : "Cobre as contas do período."}</p>
              </div>
            );
          })}
        </div>
      </section>

      <section className="painel">
        <div className="painel-topo">
          <div><h2>Dia a dia</h2><p>Toque no valor para ver as contas do dia. Os saldos por banco não contam as vendas da loja.</p></div>
        </div>
        <div className="tabela-rolagem">
          <table className="tabela fc-tabela">
            <thead><tr>
              <th>Dia</th><th>Entra</th>{comVendas && temMedia && <th className="num">Vendas previstas</th>}<th>Sai</th><th className="num">Saldo previsto</th>
              {r.bancos.map((b) => <th key={b} className="num">{b}</th>)}
            </tr></thead>
            <tbody>
              {linhasTabela.map((l) => (
                <tr key={l.data} className={l.data === inicio ? "fc-hoje" : undefined}>
                  <td><b>{ddmm(l.data)}</b> <span className="mini">{ABREV[nomeDoDia(l.data)]}{l.data === hoje ? " · hoje" : ""}</span></td>
                  <td><ListaContas movimentos={l.movimentos} tipo="receber" /></td>
                  {comVendas && temMedia && <td className="num mini">{l.vendas ? `+ ${reais(l.vendas)}` : "—"}</td>}
                  <td><ListaContas movimentos={l.movimentos} tipo="pagar" /></td>
                  <td className="num"><b className={`fc-saldo ${classeSaldo(l.saldoTotal, minimo)}`}>{reais(l.saldoTotal)}</b></td>
                  {r.bancos.map((b) => <td key={b} className="num"><span className={`fc-saldo ${classeSaldo(l.saldoBancos[b], 0)}`}>{reais(l.saldoBancos[b])}</span></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="painel fc-notas" style={{ marginTop: 16 }}>
        <div className="painel-topo"><div><h2>Como a conta é feita</h2></div></div>
        <ul className="painel-corpo">
          <li>O ponto de partida são os saldos lançados em {dataCurta(inicio)} no Fluxo financeiro. As contas a pagar e a receber vêm do Conta Azul{sinc ? `, atualizado às ${new Date(sinc).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })} de ${new Date(sinc).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" })}` : ""}.</li>
          <li>Compras no cartão saem do banco do cartão (Caixa ou Santander) no dia da fatura.</li>
          {comVendas && temMedia && <li>Vendas previstas: média de cada dia da semana nas últimas 5 semanas, cerca de {reais(mediaSemana)} por semana. Domingo e feriado ficam sem venda. A conta considera que a venda entra no mesmo dia, mesmo no cartão; por isso ela só entra no total, não nos bancos.</li>}
          {totalAtrasadas > 0 && <li>Há {reais(totalAtrasadas)} em contas a pagar vencidas e ainda em aberto no Conta Azul{comAtrasadas ? ", contadas no primeiro dia" : ", deixadas fora da conta"}. Se alguma já foi paga, dar a baixa no Conta Azul acerta o fluxo.</li>}
          {atrasadasReceber > 0 && <li>{reais(atrasadasReceber)} a receber já venceram{comAtrasadas ? " e foram contados no primeiro dia" : " e ficaram fora"}.</li>}
          {semData.length > 0 && <li>Ficam fora por não terem data: {semData.map((l) => `${l.nome} (${reais(l.valor)})`).join(", ")}.</li>}
        </ul>
      </section>
    </>
  );
}
