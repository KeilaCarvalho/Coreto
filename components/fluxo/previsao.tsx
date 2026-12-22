import Link from "next/link";
import { Info } from "@/components/info";
import { supabaseServidor } from "@/lib/supabase/server";
import { Vazio } from "@/components/cabecalho";
import { Icone } from "@/components/icone";
import { corBanco } from "@/lib/bancos";
import { diasDeVenda, lerLinhas, lerVendas, nomeDoDia, somarDias, vendasPorDia } from "@/lib/fluxo";
import {
  aplicarContaAzul, eCartao, mediaPorDiaDaSemana, porSemana, projetar,
  type DiaCaixa, type Movimento, type MovimentoDia, type SaldoCA,
} from "@/lib/fluxo-caixa";
import { dataCurta, reais } from "@/lib/formatos";

/** Aba Previsão do Fluxo: parte do saldo em conta e das contas do Conta Azul, com as vendas previstas. */
const DIAS = 31;
const MINIMO = 5000; // abaixo disso o saldo fica "apertado"
const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const iniciais = (nome: string) => nome.split(/[\s-]+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
const classe = (v: number, minimo: number) => (v < 0 ? "negativo" : v < minimo ? "apertado" : "");
const FERIADOS: Record<string, string> = { "12-25": "Natal", "01-01": "Ano Novo" };

function Grafico({ linhas }: { linhas: DiaCaixa[] }) {
  const valores = linhas.map((l) => l.saldoTotal);
  const max = Math.max(MINIMO, 0, ...valores), min = Math.min(0, ...valores);
  const faixa = max - min || 1;
  const L = 1000, A = 220, larg = L / linhas.length;
  const y = (v: number) => ((max - v) / faixa) * A;
  // Celular: uma linha só, com o menor e o maior saldo marcados.
  const n = linhas.length, H = 120;
  const yl = (v: number) => 8 + ((max - v) / faixa) * (H - 16);
  const xl = (i: number) => (n > 1 ? (i / (n - 1)) * L : L / 2);
  const pontos = linhas.map((l, i) => `${xl(i).toFixed(1)},${yl(l.saldoTotal).toFixed(1)}`);
  const iMin = valores.indexOf(Math.min(...valores)), iMax = valores.indexOf(Math.max(...valores));
  const ponto = (i: number, cor: string) => (
    <i className="pv-ponto" style={{ left: `${(xl(i) / L) * 100}%`, top: `${(yl(valores[i]) / H) * 100}%`, background: cor }} />
  );
  const corMin = valores[iMin] < 0 ? "var(--erro)" : valores[iMin] < MINIMO ? "#d9a400" : "var(--marca)";
  return (
    <>
    <div className="pv-curva" style={{ padding: "0 18px 16px" }}>
      <div style={{ position: "relative" }}>
        <svg viewBox={`0 0 ${L} ${H}`} preserveAspectRatio="none" role="img" aria-label="Saldo previsto, dia a dia" style={{ display: "block", width: "100%", height: H }}>
          <path d={`M0,${yl(0).toFixed(1)} L${pontos.join(" L")} L${L},${yl(0).toFixed(1)} Z`} fill="var(--marca)" opacity=".16" />
          {min < 0 && <line x1="0" x2={L} y1={yl(0)} y2={yl(0)} className="fc-linha-zero" />}
          <path d={`M${pontos.join(" L")}`} fill="none" stroke="var(--verde-600)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        </svg>
        {ponto(iMin, corMin)}
        {iMax !== iMin && ponto(iMax, "var(--verde-600)")}
      </div>
      <div className="pv-curva-eixo"><span>{ddmm(linhas[0].data)}</span><span>{ddmm(linhas[n - 1].data)}</span></div>
      <div className="pv-curva-legenda">
        <span style={{ color: corMin }}>● menor: {ddmm(linhas[iMin].data)} · {reais(valores[iMin])}</span>
        <span>● maior: {ddmm(linhas[iMax].data)}</span>
      </div>
    </div>
    <div className="fc-grafico pv-barras" style={{ padding: "0 22px 18px" }}>
      <svg viewBox={`0 0 ${L} ${A}`} preserveAspectRatio="none" role="img" aria-label="Saldo previsto, dia a dia" style={{ height: 220 }}>
        {linhas.map((l, i) => {
          const v = l.saldoTotal, topo = Math.min(y(v), y(0)), alt = Math.max(1.5, Math.abs(y(v) - y(0)));
          return <rect key={l.data} x={i * larg + larg * 0.15} width={larg * 0.7} y={topo} height={alt} rx={Math.min(4, larg * 0.2)} className={`fc-barra ${classe(v, MINIMO)}`}><title>{`${ddmm(l.data)}: ${reais(v)}`}</title></rect>;
        })}
        <line x1="0" x2={L} y1={y(0)} y2={y(0)} className="fc-linha-zero" />
      </svg>
      <div className="fc-eixo">{linhas.map((l, i) => <span key={l.data}>{i % 3 === 0 ? ddmm(l.data) : ""}</span>)}</div>
    </div>
    </>
  );
}

function Contas({ movimentos }: { movimentos: MovimentoDia[] }) {
  const pagar = movimentos.filter((m) => m.tipo === "pagar").sort((a, b) => b.valor - a.valor);
  const receber = movimentos.filter((m) => m.tipo === "receber");
  const linha = (m: MovimentoDia, i: number) => (
    <li key={i}>
      <span className="mini">{ddmm(m.vencimento)}</span>
      <span style={{ minWidth: 0 }}><b>{m.quem || "—"}</b>{m.descricao && <small>{m.descricao}</small>}</span>
      <span className={m.banco === "Sem conta" ? "fc-sem-banco" : "mini"}>{m.banco === "Sem conta" ? "sem banco" : m.banco}{eCartao(m.conta) ? " · cartão" : ""}</span>
      <span className="fx-valor" style={m.tipo === "receber" ? { color: "var(--verde-600)" } : undefined}>{m.tipo === "receber" ? "+ " : ""}{reais(m.valor)}</span>
    </li>
  );
  return (
    <ul className="pv-contas">
      {receber.map(linha)}
      {pagar.map(linha)}
      {!movimentos.length && <li><span /><span className="mini">Nenhuma conta nesta semana.</span></li>}
    </ul>
  );
}

export async function Previsao({ hoje }: { hoje: string }) {
  const supabase = await supabaseServidor();
  const [ultimoR, cfgR, caR] = await Promise.all([
    supabase.from("fluxo_dias").select("data, saldos").lte("data", hoje).neq("saldos", "[]").order("data", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("fluxo_config").select("bancos_conta_azul").maybeSingle(),
    supabase.from("contaazul_saldos").select("conta_id, nome, tipo, saldo, atualizado_em"),
  ]);
  const ultimo = ultimoR.data as { data: string; saldos: unknown } | null;
  if (!ultimo) return <section className="painel"><Vazio titulo="Falta um saldo lançado" texto="A previsão parte dos saldos dos bancos. Lance os saldos na aba Dia e volte aqui." /></section>;

  const auto = ((cfgR.data as { bancos_conta_azul?: string[] } | null)?.bancos_conta_azul ?? []);
  const saldos = aplicarContaAzul(lerLinhas(ultimo.saldos), (caR.data ?? []) as SaldoCA[], auto);
  const inicio = ultimo.data;
  const fim = somarDias(inicio, DIAS - 1);
  const mesIni = `${hoje.slice(0, 7)}-01`, mesFim = somarDias(`${somarDias(mesIni, 32).slice(0, 7)}-01`, -1);

  const [pagarR, receberR, vendasR, sincR, mesAbertoR, mesPagoR] = await Promise.all([
    supabase.from("contas_pagar").select("vencimento, fornecedor, descricao, conta, em_aberto").gt("em_aberto", 0).lte("vencimento", fim).order("vencimento").limit(5000),
    supabase.from("contas_receber").select("vencimento, cliente, descricao, conta, em_aberto").gt("em_aberto", 0).lte("vencimento", fim).order("vencimento").limit(5000),
    supabase.from("fluxo_dias").select("data, vendas").gte("data", somarDias(hoje, -35)).lt("data", hoje).order("data"),
    supabase.from("contaazul_sincronizacoes").select("fim").eq("ok", true).order("inicio", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("contas_pagar").select("em_aberto").gt("em_aberto", 0).gte("vencimento", mesIni).lte("vencimento", mesFim).limit(5000),
    supabase.from("contas_pagar").select("valor_pago").gt("valor_pago", 0).gte("pago_em", mesIni).lte("pago_em", hoje).limit(5000),
  ]);

  const movimentos: Movimento[] = [
    ...((pagarR.data ?? []) as { vencimento: string; fornecedor: string; descricao: string; conta: string | null; em_aberto: number }[])
      .map((c) => ({ tipo: "pagar" as const, vencimento: c.vencimento, quem: c.fornecedor, descricao: c.descricao, conta: c.conta, valor: Number(c.em_aberto) })),
    ...((receberR.data ?? []) as { vencimento: string; cliente: string; descricao: string; conta: string | null; em_aberto: number }[])
      .map((c) => ({ tipo: "receber" as const, vencimento: c.vencimento, quem: c.cliente, descricao: c.descricao, conta: c.conta, valor: Number(c.em_aberto) })),
  ];

  // Vendas previstas: média de cada dia da semana nas últimas 5 semanas (sem Pix em aberto/parcelado, que já vem do Conta Azul).
  const vendasDias: { dia: string; valor: number }[] = [];
  for (const l of (vendasR.data ?? []) as { data: string; vendas: unknown }[]) {
    const dv = diasDeVenda(l.data);
    if (dv.length) vendasDias.push(...vendasPorDia({ diasVenda: dv, vendasDia: lerVendas(l.vendas, dv.length).filter((v) => !/aberto|parcelad/i.test(v.nome)) }));
  }
  const media = mediaPorDiaDaSemana(vendasDias);
  const temMedia = media.some((v) => v > 0);
  const mediaSemana = media.reduce((t, v) => t + v, 0);

  const r = projetar({ inicio, dias: DIAS, saldos, movimentos, vendasMedia: temMedia ? media : null, comAtrasadas: false });
  const semanas = porSemana(r.linhas);
  const pior = semanas.reduce((m, s) => (s.saldo < m.saldo ? s : m), semanas[0]);
  const primeiroNeg = r.linhas.find((l) => l.saldoTotal < 0);
  const atrasoPagar = r.atrasadas.filter((m) => m.tipo === "pagar").reduce((t, m) => t + m.valor, 0);
  const atrasoReceber = r.atrasadas.filter((m) => m.tipo === "receber").reduce((t, m) => t + m.valor, 0);
  const faltaMes = ((mesAbertoR.data ?? []) as { em_aberto: number }[]).reduce((t, c) => t + Number(c.em_aberto), 0);
  const pagoMes = ((mesPagoR.data ?? []) as { valor_pago: number }[]).reduce((t, c) => t + Number(c.valor_pago), 0);
  const semBanco = movimentos.filter((m) => m.tipo === "pagar" && !m.conta && m.vencimento >= inicio);
  const sinc = (sincR.data as { fim: string | null } | null)?.fim;
  const horaSinc = sinc ? new Date(sinc).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }) : null;
  const nomeSemana = (s: { inicio: string; fim: string }) => {
    if (s.inicio === inicio) return "esta semana";
    for (let d = s.inicio; d <= s.fim; d = somarDias(d, 1)) if (FERIADOS[d.slice(5)]) return FERIADOS[d.slice(5)];
    return "";
  };

  return (
    <>
      <p className="mini" style={{ margin: "-8px 0 14px" }}>
        Parte do saldo em conta de {dataCurta(inicio)}{auto.length ? ` (${auto.join(", ")} pelo Conta Azul)` : ""} e das contas do Conta Azul{horaSinc ? `, atualizado às ${horaSinc}` : ""}.
        {inicio < hoje && <> O último saldo lançado é de {dataCurta(inicio)}: <Link href="/financeiro/fluxo">lance os bancos de hoje</Link>.</>}
      </p>

      {primeiroNeg
        ? <p className="aviso erro" role="status"><Icone nome="alerta" /><span><b>{nomeDoDia(primeiroNeg.data).replace(/^./, (c) => c.toUpperCase())}, {dataCurta(primeiroNeg.data)}, o saldo previsto fica negativo:</b> {reais(primeiroNeg.saldoTotal)}.{pior.saldo < 0 && pior.saldo < primeiroNeg.saldoTotal ? <> Na semana de {ddmm(pior.inicio)}, quando saem {reais(pior.sai)}, fica em <b>{reais(pior.saldo)}</b>.</> : null}</span></p>
        : <p className="aviso ok" role="status"><Icone nome="certo" />O saldo previsto fica positivo todos os dias até {dataCurta(r.fim)}.</p>}

      <section className="kpis fx-kpis" aria-label="Resumo da previsão">
        <div className="kpi destaque">
          <div className="kpi-topo"><span>{primeiroNeg ? "Fica negativo em" : "Menor saldo previsto"}<Info texto="Primeiro dia em que o saldo previsto (saldo de hoje + o que entra − o que sai, dia a dia) fica abaixo de zero." /></span><span className="seta"><Icone nome="alerta" tamanho={16} /></span></div>
          <p className="kpi-valor">{primeiroNeg ? ddmm(primeiroNeg.data) : reais(r.menor.valor)}</p>
          <p className="kpi-nota">{primeiroNeg ? `${nomeDoDia(primeiroNeg.data)} · ${reais(primeiroNeg.saldoTotal)} no fim do dia` : `em ${ddmm(r.menor.data)}`}</p>
        </div>
        <div className="kpi">
          <div className="kpi-topo"><span>Falta pagar no mês<Info texto="Contas a pagar do Conta Azul com vencimento neste mês que ainda estão em aberto, inclusive as já vencidas." /></span><span className="seta"><Icone nome="cifrao" tamanho={16} /></span></div>
          <p className="kpi-valor">{reais(faltaMes)}</p>
          <p className="kpi-nota">já pago no mês: {reais(pagoMes)}</p>
        </div>
        <div className="kpi">
          <div className="kpi-topo"><span>Saldo em {ddmm(r.fim)}<Info texto="Saldo de hoje + tudo o que entra (a receber do Conta Azul + vendas previstas) − todas as contas a pagar até essa data." /></span><span className="seta"><Icone nome="calendario" tamanho={16} /></span></div>
          <p className={`kpi-valor ${r.totais.saldoFinal < 0 ? "fc-negativo" : ""}`}>{reais(r.totais.saldoFinal)}</p>
          <p className="kpi-nota">se nada mudar até lá</p>
        </div>
        <div className="kpi">
          <div className="kpi-topo"><span>Vendas previstas<Info texto="Estimativa, não venda real: média do que a loja vendeu em cada dia da semana nas últimas 5 semanas. Domingo e feriado ficam sem venda." /></span><span className="seta"><Icone nome="diagonal" tamanho={16} /></span></div>
          <p className="kpi-valor">{temMedia ? reais(mediaSemana) : "—"}</p>
          <p className="kpi-nota">por semana, média das últimas 5</p>
        </div>
      </section>

      <section className="painel" style={{ marginBottom: 16 }}>
        <div className="painel-topo">
          <div><h2>Saldo previsto dia a dia</h2><p>Com as vendas previstas. Acima da linha sobra, abaixo falta.</p></div>
          <div className="legenda pv-barras"><span><i style={{ background: "var(--marca)" }} />Folgado</span><span><i style={{ background: "#f2d98a" }} />Apertado</span><span><i style={{ background: "var(--erro)" }} />Negativo</span></div>
        </div>
        <Grafico linhas={r.linhas} />
      </section>

      <div className="fx-grade">
        <section className="painel c8">
          <div className="painel-topo"><div><h2>Semana a semana</h2><p>Toque na semana para ver as contas</p></div></div>
          <div className="pv-semanas">
            <div className="pv-linha pv-cab"><span>Semana</span><span>Entra <Info texto="A receber do Conta Azul (real) + vendas previstas (estimativa pela média das últimas 5 semanas). A parte prevista aparece embaixo, em cinza." /></span><span>Sai <Info texto="Contas a pagar do Conta Azul que vencem na semana. As já vencidas ficam fora e aparecem em Atrasado." /></span><span>Fica no banco <Info texto="Saldo do fim da semana anterior (na 1ª semana, o saldo lançado hoje) + entra − sai. É quanto sobraria nos bancos no domingo." /></span></div>
            {semanas.map((s, i) => (
              <details key={s.inicio} open={i === 0 && s.movimentos.length > 0 && s.movimentos.length <= 12}>
                <summary className="pv-linha">
                  <span><b>{ddmm(s.inicio)}{s.fim !== s.inicio ? ` a ${ddmm(s.fim)}` : ""}</b> <span className="mini">{nomeSemana(s)}</span></span>
                  <span style={{ color: "var(--verde-600)" }}>+ {reais(s.entra + s.vendas)}{s.vendas > 0 && <small className="pv-previsto">{reais(s.vendas)} é venda prevista</small>}</span>
                  <span>− {reais(s.sai)}</span>
                  <span><b className={`pv-selo ${classe(s.saldo, MINIMO)}`}>{reais(s.saldo)}</b></span>
                </summary>
                <div className="pv-detalhe">
                  <Contas movimentos={s.movimentos} />
                  {s.vendas > 0 && <p className="mini">Entra: {reais(s.entra)} a receber no Conta Azul + {reais(s.vendas)} de vendas previstas.</p>}
                </div>
              </details>
            ))}
          </div>
        </section>

        <div className="c4 pv-lado">
          <section className="painel">
            <div className="painel-topo"><div><h2>Cada banco<Info texto="Saldo lançado hoje em cada banco − as contas do Conta Azul que saem dele. As vendas não entram aqui porque não dá para saber em qual banco caem." /></h2><p>Saldo de hoje menos as contas que saem dele, sem contar as vendas.</p></div></div>
            <ul className="pv-bancos">
              {r.alertas.filter((a) => a.banco !== "Sem conta").map((a) => {
                const cor = corBanco(a.banco);
                const neg = a.inicial < 0 || !!a.primeiroNegativo;
                return (
                  <li key={a.banco}>
                    <span className="pv-banco-nome"><span className="marcador banco" style={{ background: cor.fundo, color: cor.texto }}>{iniciais(a.banco)}</span><b>{a.banco}</b></span>
                    <div className="pv-banco-valores">
                      <span>Hoje<b>{reais(a.inicial)}</b></span>
                      <span>Em {ddmm(r.fim)}<b className={a.fim < 0 ? "fc-negativo" : undefined}>{reais(a.fim)}</b></span>
                    </div>
                    <p className={neg ? "fc-negativo" : "mini"}>{a.inicial < 0
                      ? "Já começa negativo."
                      : a.primeiroNegativo
                      ? <>Fica negativo {a.primeiroNegativo === inicio ? "hoje" : `em ${ddmm(a.primeiroNegativo)}`} ({reais(a.valorNoDia)}). Precisa entrar dinheiro até lá.</>
                      : a.fim === a.inicial ? "Sem contas no período." : "Cobre as contas do período."}</p>
                  </li>
                );
              })}
            </ul>
            {semBanco.length > 0 && <p className="pv-aviso-banco">Sem banco no Conta Azul: {semBanco.slice(0, 3).map((m) => `${m.quem} ${reais(m.valor)}`).join(", ")}{semBanco.length > 3 ? ` e mais ${semBanco.length - 3}` : ""}.</p>}
          </section>

          {(atrasoPagar > 0 || atrasoReceber > 0) && (
            <section className="painel">
              <div className="painel-topo"><div><h2>Atrasado</h2><p>Venceu e continua em aberto no Conta Azul</p></div></div>
              <ul className="fx-lista">
                {atrasoPagar > 0 && <li><span><b>Contas a pagar</b><small className="mini" style={{ display: "block" }}>Se já pagou, dê a baixa no Conta Azul</small></span><Link href="/financeiro/contas" className="fx-valor fc-negativo">{reais(atrasoPagar)}</Link></li>}
                {atrasoReceber > 0 && <li><span><b>A receber</b><small className="mini" style={{ display: "block" }}>Cobrar as clientes</small></span><Link href="/financeiro/receber" className="fx-valor" style={{ color: "var(--alerta)" }}>{reais(atrasoReceber)}</Link></li>}
              </ul>
            </section>
          )}
        </div>
      </div>

      <p className="mini" style={{ marginTop: 14 }}>
        Vendas previstas: média de cada dia da semana nas últimas 5 semanas; domingo e feriado ficam sem venda. A conta considera que a venda entra no mesmo dia; por isso ela entra só no total, não em cada banco. Compras no cartão saem do banco do cartão no dia da fatura.
      </p>
    </>
  );
}

