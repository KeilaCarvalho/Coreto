import Link from "next/link";
import { supabaseServidor } from "@/lib/supabase/server";
import { Icone, type NomeIcone } from "@/components/icone";
import { GraficoMes, type DiaGrafico } from "@/components/inicio/grafico-mes";
import { agruparFormas, nomeBonito, somarPares, type MetricasHera, type ParHera, type ProdutoHera } from "@/lib/hera";
import { hojeExtenso, horaSP, numero, reais } from "@/lib/formatos";
import { comissaoDoCartaz, type Premiacao } from "@/lib/folha";

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const diaSP = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const n = (v: unknown) => Number(v ?? 0);
const primeiro = (s: string) => nomeBonito(s.split(" ")[0] ?? s);

type Dia = { data: string; faturamento: number; caixa: ParHera[] | null; vendedoras: ParHera[] | null };
type Mes = { mes: string; metricas: MetricasHera | null; vendedoras: ParHera[] | null; produtos: ProdutoHera[] | null };
type Regra = { pessoa_id: string; nome: string; nome_vendas: string | null; percentual: number; tipo: string; metas: { a_partir: number; percentual: number }[] | null; fixo: number | null };
type Aniv = { id: string; nome: string; telefone: string | null; dia: string; vendedora: string | null };

function Cartao({ titulo, icone, valor, nota, selo, href }: { titulo: string; icone: NomeIcone; valor: string; nota?: string; selo?: { texto: string; tipo: "sobe" | "desce" | "" }; href?: string }) {
  const corpo = (
    <>
      <div className="ind-titulo"><span className="ico"><Icone nome={icone} /></span>{titulo}</div>
      <div className="ind-valor">{valor}</div>
      <div className="ind-rodape">{selo && <span className={`selo ${selo.tipo}`}>{selo.texto}</span>}{nota}</div>
    </>
  );
  return href ? <Link className="ind" href={href}>{corpo}</Link> : <div className="ind">{corpo}</div>;
}

/** Tela inicial da gerente comercial: vendas do dia, gráfico do mês, comissões, mais vendidos e clientes. */
export async function InicioComercial({ nome, mesPedido, veProducao }: { nome: string; mesPedido?: string; veProducao: boolean }) {
  const sb = await supabaseServidor();
  const agora = new Date();
  const hoje = diaSP(agora);
  const mesAtual = hoje.slice(0, 7);
  const antD = new Date(`${mesAtual}-15T12:00:00Z`); antD.setUTCMonth(antD.getUTCMonth() - 1);
  const mesAnt = antD.toISOString().slice(0, 7);
  const vazio = { data: null } as const;

  const [diasR, mesesR, sincR, regrasR, anivR, retornosR, colunasR, opsR, premR] = await Promise.all([
    sb.from("hera_dias").select("data, faturamento, caixa, vendedoras").gte("data", `${mesAnt}-01`).order("data"),
    sb.from("hera_meses").select("mes, metricas, vendedoras, produtos").in("mes", [`${mesAtual}-01`, `${mesAnt}-01`]),
    sb.from("hera_sincronizacoes").select("fim").eq("ok", true).order("inicio", { ascending: false }).limit(1).maybeSingle(),
    sb.rpc("comercial_comissoes"),
    sb.rpc("comercial_aniversariantes", { p_dias: 7 }),
    sb.from("clientes").select("id", { count: "exact", head: true }).is("arquivado_em", null).lte("proximo_contato", hoje),
    veProducao ? sb.from("producao_colunas").select("id, nome, cor, final").order("ordem") : vazio,
    veProducao ? sb.from("producao_ops").select("coluna_id, prazo, quantidade").is("arquivado_em", null) : vazio,
    // Cartaz de premiação do mês: a comissão da vendedora segue a meta mensal batida (mesma regra da Folha).
    sb.from("premiacoes").select("mes, regras").in("mes", [`${mesAtual}-01`, `${mesAnt}-01`]),
  ]);

  // Dias (as duas lojas somadas)
  const porDia = new Map<string, { valor: number; caixa: ParHera[][]; vend: ParHera[][] }>();
  for (const d of (diasR.data ?? []) as Dia[]) {
    const x = porDia.get(d.data) ?? { valor: 0, caixa: [], vend: [] };
    x.valor += n(d.faturamento); x.caixa.push(d.caixa ?? []); x.vend.push(d.vendedoras ?? []);
    porDia.set(d.data, x);
  }
  const doDia = porDia.get(hoje);
  const formasHoje = agruparFormas(somarPares(doDia?.caixa ?? [])).filter((f) => Math.abs(f.valor) >= 0.01);
  const vendasHoje = formasHoje.reduce((t, f) => t + f.valor, 0);
  const vendHoje = somarPares(doDia?.vend ?? []).filter((v) => v.y);

  const totalMes = (m: string, ateDia = 31) => [...porDia].filter(([d]) => d.startsWith(m) && Number(d.slice(8)) <= ateDia).reduce((t, [, x]) => t + x.valor, 0);
  const diaHoje = Number(hoje.slice(8, 10));
  const vendasMes = totalMes(mesAtual);
  const antMesmoPeriodo = totalMes(mesAnt, diaHoje);
  // Gráfico: o mês pedido; no começo do mês, sem venda ainda, abre no mês passado.
  const mesGraf = mesPedido === mesAnt || (mesPedido !== mesAtual && vendasMes === 0) ? mesAnt : mesAtual;
  const ritmo = antMesmoPeriodo > 0 ? Math.round((vendasMes / antMesmoPeriodo - 1) * 100) : null;

  // Métricas do mês (atendimentos, ticket, previsão) somando as lojas
  const met = (m: string) => {
    const l = ((mesesR.data ?? []) as Mes[]).filter((x) => x.mes.startsWith(m) && x.metricas);
    const v = l.reduce((t, x) => t + n(x.metricas!.VALOR_TOTAL), 0), at = l.reduce((t, x) => t + n(x.metricas!.ATENDIMENTOS), 0);
    return { valor: v, atendimentos: at, pecas: l.reduce((t, x) => t + n(x.metricas!.QUANTIDADE), 0), previsao: l.reduce((t, x) => t + n(x.metricas!.PREVISAO), 0), ticket: at ? v / at : 0 };
  };
  const mAt = met(mesAtual), mAn = met(mesAnt);

  // Gráfico: um dia por barra
  const [ag, mg] = mesGraf.split("-").map(Number);
  const diasNoMes = new Date(Date.UTC(ag, mg, 0)).getUTCDate();
  const ultimoDia = mesGraf === mesAtual ? diaHoje : diasNoMes;
  // O mês inteiro aparece; os dias que ainda não chegaram ficam vazios.
  const diasGraf: DiaGrafico[] = Array.from({ length: diasNoMes }, (_, i) => {
    const dia = `${mesGraf}-${String(i + 1).padStart(2, "0")}`;
    return { dia, n: i + 1, semana: SEMANA[new Date(`${dia}T12:00:00Z`).getUTCDay()], valor: i + 1 > ultimoDia ? null : porDia.get(dia)?.valor ?? 0 };
  });
  const totalGraf = diasGraf.reduce((t, d) => t + (d.valor ?? 0), 0);

  // Comissões do mês: venda de cada vendedora × percentual (do cartaz de premiação do mês, ou da regra da folha)
  const regras = ((regrasR.data ?? []) as Regra[]).map((r) => ({ ...r, percentual: n(r.percentual) }));
  // O HeraDash repete as vendedoras do mês em cada loja: fica o maior valor de cada nome (não soma).
  const vendasDoMes = (m: string) => {
    const mx = new Map<string, number>();
    for (const x of ((mesesR.data ?? []) as Mes[]).filter((y) => y.mes.startsWith(m))) for (const p of x.vendedoras ?? []) mx.set(p.x, Math.max(mx.get(p.x) ?? 0, n(p.y)));
    const l = [...mx].map(([x, y]) => ({ x, y })).filter((p) => p.y);
    return l.length ? l : somarPares([...porDia].filter(([d]) => d.startsWith(m)).flatMap(([, x]) => x.vend)).filter((p) => p.y);
  };
  const vendAtual = vendasDoMes(mesAtual);
  const mesCom = vendAtual.length ? mesAtual : mesAnt; // começo do mês sem venda: mostra o mês passado
  const vendMesDias = vendAtual.length ? vendAtual : vendasDoMes(mesAnt);
  const casar = (x: string) => regras.find((r) => r.nome_vendas && (r.nome_vendas.toUpperCase().startsWith(x.toUpperCase().trim()) || x.toUpperCase().startsWith(r.nome_vendas.toUpperCase())));
  // Só quem trabalha hoje: regra de vendas ativa na folha, ou vendedora ativa sem regra (freela). A gerente fica no cartão dela.
  const cartaz = (((premR.data ?? []) as { mes: string; regras: Premiacao }[]).find((x) => x.mes.startsWith(mesCom))?.regras ?? null);
  const pctVendedora = (r: Regra, vendido: number) => (cartaz?.mensal?.length ? comissaoDoCartaz(cartaz, vendido).percentual : r.percentual);
  const comissoes = vendMesDias.filter((v) => v.y).map((v) => ({ v, r: casar(v.x) }))
    .filter(({ r }) => r && r.tipo !== "loja")
    .map(({ v, r }) => { const pct = r!.tipo === "sem_regra" ? null : pctVendedora(r!, v.y); return { nome: r!.nome, vendido: v.y, pct, freela: r!.tipo === "sem_regra", comissao: pct == null ? null : v.y * pct }; })
    .sort((a, b) => b.vendido - a.vendido);
  const maxVend = Math.max(1, ...comissoes.map((c) => c.vendido));

  // Gerente: percentual sobre o total da loja, pela meta que a loja atingiu
  const gerente = regras.find((r) => r.tipo === "loja");
  const totalLojaCom = vendMesDias.reduce((t, v) => t + v.y, 0);
  const faixas = (gerente?.metas?.length ? gerente.metas : gerente ? [{ a_partir: 0, percentual: gerente.percentual }] : []).map((f) => ({ a: n(f.a_partir), p: n(f.percentual) })).sort((a, b) => a.a - b.a);
  const faixaAtual = [...faixas].reverse().find((f) => totalLojaCom >= f.a) ?? faixas[0];
  const proxima = faixas.find((f) => f.a > totalLojaCom);
  const comGerente = faixaAtual ? totalLojaCom * faixaAtual.p : 0;
  const pctTxt = (p: number) => `${(p * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
  const totalComissoes = comissoes.reduce((t, c) => t + (c.comissao ?? 0), 0);

  // Mais vendidos do mês
  const topDo = (m: string) => ((mesesR.data ?? []) as Mes[]).filter((x) => x.mes.startsWith(m)).flatMap((x) => x.produtos ?? []).sort((a, b) => n(b.VLR_TOTAL) - n(a.VLR_TOTAL)).slice(0, 6);
  const mesTop = topDo(mesAtual).length ? mesAtual : mesAnt;
  const produtos = topDo(mesTop);

  const aniv = (anivR.data ?? []) as Aniv[];
  const anivHoje = aniv.filter((a) => a.dia === hoje);
  const retornos = (retornosR as { count: number | null }).count ?? 0;

  const colunas = (colunasR.data ?? []) as { id: string; nome: string; cor: string | null; final: boolean }[];
  const ops = (opsR.data ?? []) as { coluna_id: string; prazo: string | null; quantidade: number | null }[];
  const maxEtapa = Math.max(1, ...colunas.map((c) => ops.filter((o) => o.coluna_id === c.id).length));

  const sincFim = (sincR.data as { fim: string | null } | null)?.fim ?? null;
  const horaSinc = sincFim ? new Date(sincFim).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }) : null;
  const hora = horaSP();
  const saudacao = hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite";
  const nomeMes = (m: string) => MESES[Number(m.slice(5, 7)) - 1];
  const zap = (t: string | null) => { const d = (t ?? "").replace(/\D/g, ""); return d.length >= 10 ? `https://wa.me/${d.startsWith("55") ? d : `55${d}`}` : null; };

  return (
    <>
      <div className="ini-topo">
        <div>
          <h1>{saudacao}, {nome}</h1>
          <p>{hojeExtenso(agora)}. Assim estão as vendas da Coreto.</p>
        </div>
        <div className="acoes">
          <Link className="botao" href="/comercial/caixa"><Icone nome="caixa" />Caixa</Link>
          <Link className="botao secundario" href="/comercial/clientes"><Icone nome="clientes" />Clientes</Link>
        </div>
      </div>

      <div className="ini-grade">
        <div className="c12 ini-inds">
          <Cartao titulo="Vendas de hoje" icone="cifrao" valor={reais(vendasHoje)} nota={horaSinc ? `atualizado às ${horaSinc}` : "aguardando o HeraDash"} href="/comercial/vendas" />
          <Cartao titulo={`Vendas de ${nomeMes(mesAtual)}`} icone="diagonal" valor={reais(vendasMes)}
            selo={ritmo != null ? { texto: `${ritmo >= 0 ? "▲" : "▼"} ${Math.abs(ritmo)}%`, tipo: ritmo >= 0 ? "sobe" : "desce" } : undefined}
            nota={ritmo != null ? `vs. 1 a ${diaHoje} de ${nomeMes(mesAnt)}` : `${nomeMes(mesAnt)} fechou em ${reais(totalMes(mesAnt))}`} href="/comercial/vendas" />
          <Cartao titulo="Ticket médio" icone="caixa" valor={reais(mAt.ticket || mAn.ticket)} nota={mAt.atendimentos ? `${numero(mAt.atendimentos)} atendimentos · ${numero(mAt.pecas)} peças` : `em ${nomeMes(mesAnt)}: ${numero(mAn.atendimentos)} atendimentos`} />
          <Cartao titulo={`Comissões de ${nomeMes(mesCom)}`} icone="folha" valor={reais(totalComissoes)} nota={comissoes.length ? `${comissoes.length} ${comissoes.length === 1 ? "vendedora" : "vendedoras"} com venda` : "nenhuma venda ainda"} />
        </div>

        <section className="painel c12 ini-hoje">
          <div className="ini-hoje-total">
            <span className="ini-hoje-rot">Vendas de hoje</span>
            <strong>{reais(vendasHoje)}</strong>
            <span className="ini-hoje-hora"><i />{horaSinc ? `HeraDash às ${horaSinc}` : "aguardando a primeira atualização"}</span>
          </div>
          <div className="ini-hoje-formas">
            {formasHoje.length ? formasHoje.map((f) => (
              <span key={f.nome} className="ini-hoje-forma"><small>{f.nome}</small><b>{reais(f.valor)}</b></span>
            )) : <span className="ini-hoje-vazio">Nenhuma venda no caixa ainda hoje.</span>}
            {vendHoje.length > 0 && <span className="ini-hoje-vend">{vendHoje.map((v) => `${primeiro(v.x)} ${reais(v.y)}`).join(" · ")}</span>}
          </div>
          <Link className="botao secundario pequeno" href="/comercial/vendas">Ver vendas</Link>
        </section>

        <section className="painel c7">
          <div className="painel-topo">
            <div><h2>Vendas dia a dia · {nomeMes(mesGraf)}</h2>{mesGraf === mesAtual && mAt.previsao > 0 && <p>Previsão do mês: {reais(mAt.previsao)}</p>}</div>
            <nav className="abas" aria-label="Mês do gráfico">
              <Link href={`/?mes=${mesAnt}`} className={mesGraf === mesAnt ? "ativa" : undefined} scroll={false}>{nomeMes(mesAnt).slice(0, 3)}</Link>
              <Link href={`/?mes=${mesAtual}`} className={mesGraf === mesAtual ? "ativa" : undefined} scroll={false}>{nomeMes(mesAtual).slice(0, 3)}</Link>
            </nav>
          </div>
          <div style={{ padding: "0 20px 18px" }}>
            {totalGraf > 0 ? <GraficoMes key={mesGraf} dias={diasGraf} mes={String(mg).padStart(2, "0")} /> : <p className="sinal-vazio">Ainda não tem venda em {nomeMes(mesGraf)}. <Link href={`/?mes=${mesAnt}`}>Ver {nomeMes(mesAnt)}</Link></p>}
          </div>
        </section>

        <section className="painel c5">
          <div className="painel-topo"><div><h2>Comissões de {nomeMes(mesCom)}</h2><p>{mesCom === mesAtual ? "Vendedoras que trabalham hoje: venda × percentual da folha" : `${nomeMes(mesAtual)} ainda sem venda · mostrando o mês passado`}</p></div></div>
          {comissoes.length ? (
            <div className="etapas">
              {comissoes.map((c) => (
                <div key={c.nome} className="etapa-linha valor com-linha">
                  <span>{c.nome}<small className="mini">{reais(c.vendido)}{c.pct != null ? ` · ${(c.pct * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%` : ""}</small></span>
                  <span className="etapa-barra"><i style={{ width: `${Math.max(3, (c.vendido / maxVend) * 100)}%` }} /></span>
                  <b>{c.comissao != null ? reais(c.comissao) : <span className="mini">{c.freela ? "freela" : "sem %"}</span>}</b>
                </div>
              ))}
            </div>
          ) : <p className="sinal-vazio">Nenhuma venda lançada em {nomeMes(mesAtual)} ainda.</p>}
        </section>
        {gerente && faixaAtual && (
          <section className="painel c12 ger-com">
            <div className="painel-topo"><div><h2>Comissão da gerência · {nomeMes(mesCom)}</h2><p>{gerente.nome}: percentual sobre o total da loja, conforme a meta atingida</p></div><b className="ger-valor">{reais(comGerente)}</b></div>
            <div className="ger-corpo">
              <div className="ger-total"><small>Total da loja</small><strong>{reais(totalLojaCom)}</strong><span>{pctTxt(faixaAtual.p)} {faixaAtual.a > 0 ? "· meta batida" : "· percentual fixo"}</span></div>
              <div className="ger-faixas">
                {faixas.map((f, i) => {
                  const ok = totalLojaCom >= f.a;
                  return (
                    <div key={i} className={`ger-faixa${f === faixaAtual ? " atual" : ""}${ok ? " ok" : ""}`}>
                      <small>{f.a === 0 ? "Fixo" : `${i}ª meta`}</small>
                      <b>{f.a === 0 ? "—" : reais(f.a)}</b>
                      <span>{pctTxt(f.p)}</span>
                    </div>
                  );
                })}
              </div>
              {proxima ? (
                <p className="ger-falta">Faltam <b>{reais(proxima.a - totalLojaCom)}</b> para a próxima meta ({reais(proxima.a)} → {pctTxt(proxima.p)}, comissão de {reais(proxima.a * proxima.p)})
                  <span className="vd-meta-barra" aria-hidden><i style={{ width: `${Math.min(100, (totalLojaCom / proxima.a) * 100)}%` }} /></span></p>
              ) : <p className="ger-falta">Todas as metas da loja batidas 🎉</p>}
            </div>
          </section>
        )}

        <section className="painel c7">
          <div className="painel-topo"><div><h2>Mais vendidos de {nomeMes(mesTop)}</h2><p>Pelo valor vendido no HeraDash</p></div><Link className="botao secundario pequeno" href="/comercial/vendas">Ver tudo</Link></div>
          {produtos.length ? (
            <ul className="ini-top">
              {produtos.map((p, i) => (
                <li key={`${p.COD_PROD}-${i}`}><span className="ini-top-n">{i + 1}</span><span className="ini-top-nome">{nomeBonito(p.x)}<small className="mini">{p.REF_PROD} · {numero(n(p.QTD_VENDIDA))} {n(p.QTD_VENDIDA) === 1 ? "peça" : "peças"}</small></span><b>{reais(n(p.VLR_TOTAL))}</b></li>
              ))}
            </ul>
          ) : <p className="sinal-vazio">Os mais vendidos aparecem quando o mês tiver vendas.</p>}
        </section>

        <section className="painel c5">
          <div className="painel-topo"><div><h2>Clientes</h2><p>{numero(retornos)} {retornos === 1 ? "retorno marcado" : "retornos marcados"} até hoje · {numero(aniv.length)} aniversariantes em 7 dias</p></div><Link className="botao secundario pequeno" href="/comercial/clientes?ver=aniversariantes">Ver</Link></div>
          {anivHoje.length ? (
            <ul className="ini-aniv">
              {anivHoje.slice(0, 8).map((a) => {
                const link = zap(a.telefone);
                return <li key={a.id}><Icone nome="bolo" /><span>{nomeBonito(a.nome)}{a.vendedora && <small className="mini"> · {a.vendedora}</small>}</span>{link && <a className="botao whatsapp pequeno" href={link} target="_blank" rel="noopener noreferrer"><Icone nome="whatsapp" />Parabéns</a>}</li>;
              })}
              {anivHoje.length > 8 && <li className="mini">e mais {anivHoje.length - 8} hoje</li>}
            </ul>
          ) : <p className="sinal-vazio">Nenhuma cliente faz aniversário hoje.</p>}
        </section>

        {veProducao && colunas.length > 0 && (
          <section className="painel c12">
            <div className="painel-topo"><div><h2>O que vem da produção</h2><p>Ordens de produção em cada etapa do quadro</p></div><Link className="botao secundario pequeno" href="/producao/quadro">Abrir quadro</Link></div>
            <div className="etapas">
              {colunas.map((c) => {
                const lista = ops.filter((o) => o.coluna_id === c.id);
                return (
                  <Link key={c.id} className="etapa-linha" href="/producao/quadro">
                    <span>{c.nome}</span>
                    <span className="etapa-barra"><i style={{ width: `${(lista.length / maxEtapa) * 100}%`, background: c.cor ?? "var(--marca)" }} /></span>
                    <b>{lista.length}{lista.length ? <small className="mini"> · {numero(lista.reduce((t, o) => t + (o.quantidade ?? 0), 0))} pç</small> : null}</b>
                  </Link>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </>
  );
}
