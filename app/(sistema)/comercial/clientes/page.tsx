import Link from "next/link";
import { Suspense } from "react";
import { exigir } from "@/lib/sessao";
import { supabaseServidor } from "@/lib/supabase/server";
import { Cabecalho, Vazio } from "@/components/cabecalho";
import { Icone } from "@/components/icone";
import { Kpi } from "@/components/painel";
import { BotaoEnviar, FormAcao } from "@/components/form-acao";
import { AvisoDaUrl, CancelarJanela, JanelaLateral } from "@/components/janela-lateral";
import { CamposCliente } from "@/components/campos-cliente";
import { contatoRapido, criarCliente, encerrarCampanha, salvarCampanha } from "../acoes";
import { linkWhats, primeiroNome, telefoneBonito, ETAPAS } from "@/lib/clientes";
import { dataCurta, numero, reais } from "@/lib/formatos";

export const metadata = { title: "Clientes" };

type Cliente = {
  id: string; nome: string; telefone: string | null; cidade: string | null; nascimento: string | null; ultima_compra: string | null;
  total_gasto: number; qtd_compras: number; etapa: string; proximo_contato: string | null; vendedora_nome: string | null;
  vendedora: string | null; carteira: boolean;
};

const VISOES = [
  { valor: "hoje", rotulo: "Hoje" },
  { valor: "aniversariantes", rotulo: "Aniversariantes" },
  { valor: "sumidas", rotulo: "Reativar" },
  { valor: "lancamentos", rotulo: "Lançamentos" },
  { valor: "carteira", rotulo: "Carteira" },
  { valor: "todas", rotulo: "Todas" },
];
// O que cada aba mostra (aparece embaixo das abas).
const EXPLICA: Record<string, string> = {
  hoje: "Quem chamar hoje: retornos combinados, aniversário, pós-venda de 7 dias e clientes sumidas.",
  aniversariantes: "Clientes que fazem aniversário neste mês e compraram no último ano.",
  sumidas: "Clientes que não compram há mais de 90 dias. Vale mandar uma novidade.",
  lancamentos: "Clientes certas para cada campanha ou coleção nova.",
  carteira: "Quantas clientes cada vendedora tem e em que etapa estão.",
  todas: "A carteira inteira, de todos os tempos (não é só do mês). Use a busca para achar uma cliente.",
};
const MOTIVO: Record<string, { rotulo: string; classe: string; retorno: number }> = {
  retorno: { rotulo: "Retorno", classe: "alerta", retorno: 7 },
  aniversario: { rotulo: "Aniversário", classe: "ok", retorno: 0 },
  pos_venda: { rotulo: "Pós-venda", classe: "info", retorno: 0 },
  reativar: { rotulo: "Reativar", classe: "neutra", retorno: 15 },
};
type ItemHoje = Cliente & { motivo: string; detalhe: string };
type Resumo = { vendedora_id: string | null; vendedora: string; clientes: number; compraram_ano: number; total_ano: number; contatos_mes: number; atrasados: number;
  nao_contatada: number; em_contato: number; respondeu: number; comprou: number; sem_retorno: number };
type Campanha = { id: number; nome: string; mensagem: string; meses: number; valor_min: number; ativa: boolean; criada_em: string };

const hojeSP = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

export default async function Clientes({ searchParams }: { searchParams: Promise<{ ver?: string; q?: string; vendedora?: string; campanha?: string }> }) {
  const sessao = await exigir("comercial");
  const { ver = "hoje", q = "", vendedora = "", campanha: campSel = "" } = await searchParams;
  const supabase = await supabaseServidor();
  const gestao = sessao.pode("comercial", "aprovar");
  const hoje = hojeSP();
  const mes = hoje.slice(5, 7);

  const visao = VISOES.some((v) => v.valor === ver) ? ver : "hoje";
  const termo = q.trim().replace(/[%,()]/g, "");
  const vend = gestao ? vendedora : "";
  const listaVisao = visao === "aniversariantes" || visao === "sumidas" || visao === "todas" ? visao : "nenhuma";
  const [{ data: painelR }, { data: vendedorasR }, { data: hojeR }, { data: resumoR }, { data: campR }] = await Promise.all([
    supabase.rpc("clientes_painel", { p_ver: listaVisao, p_vendedora: vend, p_q: termo, p_limite: 300 }),
    gestao ? supabase.from("pessoas").select("id, nome, apelido").eq("e_vendedora", true).is("arquivado_em", null).order("nome") : Promise.resolve({ data: [] }),
    supabase.rpc("crm_hoje", { p_vendedora: vend }),
    visao === "carteira" ? supabase.rpc("crm_resumo") : Promise.resolve({ data: [] }),
    supabase.from("crm_campanhas").select("id, nome, mensagem, meses, valor_min, ativa, criada_em").eq("ativa", true).order("criada_em", { ascending: false }),
  ]);
  const painel = (painelR ?? { contagens: {}, total: 0, lista: [] }) as { contagens: Record<string, number>; total: number; lista: Cliente[] };
  const ordemMotivo = ["retorno", "aniversario", "pos_venda", "reativar"];
  const itensHoje = ((hojeR ?? []) as ItemHoje[]).sort((x, y) => ordemMotivo.indexOf(x.motivo) - ordemMotivo.indexOf(y.motivo) || x.nome.localeCompare(y.nome));
  const campanhas = (campR ?? []) as Campanha[];
  const campanha = campanhas.find((c) => String(c.id) === campSel) ?? campanhas[0] ?? null;
  const { data: campCliR } = visao === "lancamentos" && campanha ? await supabase.rpc("crm_campanha_clientes", { p_campanha: campanha.id, p_vendedora: vend }) : { data: [] };
  const campClientes = (campCliR ?? []) as Cliente[];
  const resumo = ((resumoR ?? []) as Resumo[]);
  const exibidasBase = visao === "hoje" ? itensHoje : visao === "lancamentos" ? campClientes : painel.lista;
  // Quem já foi chamada (hoje; nos aniversariantes, neste mês) aparece como "Chamada" e vai para o fim da lista.
  const desde = visao === "aniversariantes" ? `${hoje.slice(0, 8)}01` : hoje;
  const idsExibidas = exibidasBase.map((c) => c.id).slice(0, 300);
  const { data: jaR } = visao !== "hoje" && idsExibidas.length
    ? await supabase.from("cliente_contatos").select("cliente_id").in("cliente_id", idsExibidas).gte("contatado_em", desde)
    : { data: [] };
  const jaChamada = new Set(((jaR ?? []) as { cliente_id: string }[]).map((r) => r.cliente_id));
  const exibidas = jaChamada.size ? [...exibidasBase].sort((x, y) => Number(jaChamada.has(x.id)) - Number(jaChamada.has(y.id))) : exibidasBase;
  const conta = (v: string) => v === "hoje" ? itensHoje.length : v === "lancamentos" ? campanhas.length : Number(painel.contagens[v] ?? 0);
  const totalCarteira = conta("todas");
  const aniversario = (c: Cliente) => c.nascimento?.slice(5, 7) === mes;
  const nomeVendedora = sessao.pessoa!.nome.split(" ")[0];
  const filtroUrl = (v: string) => `/comercial/clientes?ver=${v}${q ? `&q=${encodeURIComponent(q)}` : ""}${vendedora ? `&vendedora=${vendedora}` : ""}`;
  const mensagemPara = (c: Cliente, motivo: string) => {
    const n = primeiroNome(c.nome);
    if (motivo === "campanha" && campanha) return campanha.mensagem.replace(/\{nome\}/gi, n);
    if (motivo === "aniversario" || (motivo === "lista" && aniversario(c))) return `Oi, ${n}! Aqui é a ${nomeVendedora}, da Coreto. Feliz aniversário! 🎉 Separei um presente para você aqui na loja, vem buscar!`;
    if (motivo === "pos_venda") return `Oi, ${n}! Aqui é a ${nomeVendedora}, da Coreto. Tudo bem? Passando para saber se você gostou das peças! 💛`;
    if (motivo === "reativar" || (motivo === "lista" && visao === "sumidas")) return `Oi, ${n}! Aqui é a ${nomeVendedora}, da Coreto. Que saudade! Chegaram novidades que têm a sua cara, quer que eu te mande?`;
    return `Oi, ${n}! Aqui é a ${nomeVendedora}, da Coreto. Tudo bem?`;
  };

  return (
    <>
      <Cabecalho
        titulo={gestao ? "CRM" : "Minhas clientes"}
        abas={gestao ? [{ rotulo: "Clientes", href: "/comercial/clientes", ativa: true }, { rotulo: "Acompanhamento", href: "/comercial/acompanhamento" }] : undefined}
        descricao={gestao ? "Quem cada vendedora deve chamar hoje, aniversariantes, reativação, lançamentos e a carteira de cada uma." : "Quem chamar hoje, aniversariantes, reativação e lançamentos da sua carteira."}
        acoes={<>
          
          {sessao.pode("comercial", "criar") && <Link className="botao" href={`${filtroUrl(visao)}&nova=1`} scroll={false}><Icone nome="mais" />Nova cliente</Link>}
        </>}
      />
      <Suspense><AvisoDaUrl /></Suspense>
      <div className="kpis cl-kpis">
        <Kpi destaque titulo="Para chamar hoje" valor={numero(itensHoje.length)} nota="retornos, aniversários, pós-venda e reativação" href={filtroUrl("hoje")} />
        <Kpi titulo="Aniversariantes do mês" valor={numero(conta("aniversariantes"))} nota="que compraram no último ano" href={filtroUrl("aniversariantes")} />
        <Kpi titulo="Para reativar" valor={numero(conta("sumidas"))} nota="sem comprar há 90 dias" href={filtroUrl("sumidas")} />
        <Kpi titulo="Na carteira" valor={numero(totalCarteira)} nota={gestao ? "clientes ativas" : "suas clientes"} href={filtroUrl("todas")} />
      </div>

      <section className="painel">
        <div className="painel-topo cl-topo">
          <nav className="abas cl-abas" aria-label="CRM">
            {VISOES.filter((v) => v.valor !== "carteira" || gestao).map((v) => (
              <Link key={v.valor} href={filtroUrl(v.valor)} className={visao === v.valor ? "ativa" : undefined} aria-current={visao === v.valor ? "page" : undefined}>
                {v.valor === "todas" ? (gestao ? "Todas as clientes" : "Minhas clientes") : v.rotulo}{v.valor !== "carteira" && <span className="contador">{conta(v.valor)}</span>}
              </Link>
            ))}
          </nav>
          <p className="mini cl-explica">{visao === "todas" && !gestao ? "Todas as clientes da sua carteira, de todos os tempos (não é só do mês). Use a busca para achar uma cliente." : EXPLICA[visao]}</p>
          {visao !== "carteira" && (
            <form role="search" className="filtros cl-filtros">
              <input type="hidden" name="ver" value={visao} />
              {gestao && (
                <select className="entrada" name="vendedora" defaultValue={vendedora} aria-label="Vendedora">
                  <option value="">Todas as vendedoras</option>
                  {((vendedorasR ?? []) as { id: string; nome: string; apelido: string | null }[]).map((v) => <option key={v.id} value={v.id}>{v.apelido || v.nome}</option>)}
                  <option value="sem">Sem vendedora</option>
                </select>
              )}
              {(visao === "aniversariantes" || visao === "sumidas" || visao === "todas") && <input className="entrada" name="q" defaultValue={q} placeholder="Nome ou telefone" aria-label="Buscar cliente" />}
              <button className="botao leve pequeno" type="submit"><Icone nome="busca" />Filtrar</button>
            </form>
          )}
        </div>

        {visao === "lancamentos" && (
          <div className="cl-camp">
            <div className="cl-camp-lista">
              {campanhas.map((c) => <Link key={c.id} href={`${filtroUrl("lancamentos")}&campanha=${c.id}`} className={`cl-camp-chip ${campanha?.id === c.id ? "ativa" : ""}`}>{c.nome}</Link>)}
              {gestao && (
                <details className="cl-camp-nova">
                  <summary className="botao leve pequeno"><Icone nome="mais" />Novo lançamento</summary>
                  <FormAcao acao={salvarCampanha} className="cl-camp-form">
                    <div className="campo"><label htmlFor="cn">Nome</label><input id="cn" name="nome" placeholder="Ex.: Coleção Verão 27" required /></div>
                    <div className="campo"><label htmlFor="cm">Mensagem</label><textarea id="cm" name="mensagem" rows={3} required defaultValue={"Oi, {nome}! Chegou a coleção nova da Coreto e lembrei de você 💛 Quer que eu te mande as fotos?"} /><small className="mini">Use {"{nome}"} para o primeiro nome da cliente.</small></div>
                    <div className="cl-camp-linha">
                      <div className="campo"><label htmlFor="cmes">Compraram nos últimos</label><select id="cmes" name="meses" defaultValue="12"><option value="3">3 meses</option><option value="6">6 meses</option><option value="12">12 meses</option><option value="24">24 meses</option></select></div>
                      <div className="campo"><label htmlFor="cv">Gastaram pelo menos (R$)</label><input id="cv" name="valor_min" inputMode="decimal" placeholder="0" /></div>
                    </div>
                    <BotaoEnviar enviando="Criando…">Criar lançamento</BotaoEnviar>
                  </FormAcao>
                </details>
              )}
            </div>
            {campanha ? (
              <div className="cl-camp-info">
                <p><b>{campanha.nome}</b> · clientes que compraram nos últimos {campanha.meses} meses{campanha.valor_min > 0 ? ` e gastaram ${reais(campanha.valor_min)} ou mais` : ""}. Faltam <b>{numero(campClientes.length)}</b>{campClientes.length >= 300 ? "+" : ""} para receber.</p>
                {gestao && <form action={encerrarCampanha}><input type="hidden" name="id" value={campanha.id} /><BotaoEnviar className="botao-link perigo" enviando={null} confirmar="Encerrar este lançamento? Ele sai da lista das vendedoras.">Encerrar lançamento</BotaoEnviar></form>}
              </div>
            ) : <p className="painel-corpo mini">{gestao ? "Crie um lançamento para avisar as clientes de uma coleção nova." : "Nenhum lançamento ativo agora."}</p>}
          </div>
        )}

        {visao === "carteira" ? (
          <div className="tabela-rolagem">
            <table className="tabela">
              <thead><tr><th>Vendedora</th><th className="num">Clientes</th><th className="num">Compraram no ano</th><th className="num">Vendido no ano</th><th className="num">Contatos no mês</th><th className="num">Retornos atrasados</th><th>Funil</th></tr></thead>
              <tbody>
                {resumo.map((r) => {
                  const tot = Math.max(1, r.clientes);
                  return (
                    <tr key={r.vendedora_id ?? "sem"}>
                      <td><Link className="linha-link" href={`/comercial/clientes?ver=todas&vendedora=${r.vendedora_id ?? "sem"}`}>{r.vendedora}</Link></td>
                      <td className="num">{numero(r.clientes)}</td>
                      <td className="num">{numero(r.compraram_ano)}</td>
                      <td className="num">{reais(Number(r.total_ano))}</td>
                      <td className="num">{numero(r.contatos_mes)}</td>
                      <td className={`num ${r.atrasados ? "atrasado" : ""}`}>{numero(r.atrasados)}</td>
                      <td>
                        <div className="cl-funil" title={`Não contatada ${r.nao_contatada} · Em contato ${r.em_contato} · Respondeu ${r.respondeu} · Comprou ${r.comprou} · Sem retorno ${r.sem_retorno}`}>
                          <i className="f0" style={{ width: `${(r.nao_contatada / tot) * 100}%` }} /><i className="f1" style={{ width: `${(r.em_contato / tot) * 100}%` }} />
                          <i className="f2" style={{ width: `${(r.respondeu / tot) * 100}%` }} /><i className="f3" style={{ width: `${(r.comprou / tot) * 100}%` }} /><i className="f4" style={{ width: `${(r.sem_retorno / tot) * 100}%` }} />
                        </div>
                        <small className="mini">{numero(r.em_contato)} em contato · {numero(r.respondeu)} responderam · {numero(r.comprou)} compraram</small>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="painel-corpo mini">A cliente fica com a vendedora que a atendeu por último; a comissão continua de quem vendeu no mês. Funil: <span className="cl-leg f0" /> não contatada <span className="cl-leg f1" /> em contato <span className="cl-leg f2" /> respondeu <span className="cl-leg f3" /> comprou <span className="cl-leg f4" /> sem retorno.</p>
          </div>
        ) : exibidas.length ? (
          <div className="cl-lista">
            {exibidas.map((c) => {
              const item = c as ItemHoje;
              const motivo = visao === "hoje" ? item.motivo : visao === "lancamentos" ? "campanha" : "lista";
              const m = MOTIVO[motivo];
              const whats = linkWhats(c.telefone, mensagemPara(c, motivo));
              const motivoContato = motivo === "lista" ? (visao === "aniversariantes" ? "aniversario" : visao === "sumidas" ? "reativar" : "retorno") : motivo;
              return (
                <div key={c.id} className="cl-linha cl-crm">
                  <Link className="cl-quem" href={`/comercial/clientes/${c.id}`}>
                    <b>{c.nome}</b>
                    <small>{[m ? null : aniversario(c) && c.nascimento ? `🎂 ${dataCurta(c.nascimento).slice(0, 5)}` : null, telefoneBonito(c.telefone), c.vendedora ? `de ${c.vendedora}` : null].filter(Boolean).join(" · ") || " "}</small>
                  </Link>
                  <span className="cl-motivo">
                    {m && <span className={`etiqueta ${m.classe}`}>{m.rotulo}</span>}
                    <small>{m ? item.detalhe : c.ultima_compra ? `última compra ${dataCurta(c.ultima_compra)}` : "sem compra"} · {reais(c.total_gasto)}</small>
                  </span>
                  <span className="cl-acoes">
                    {whats && <a className="botao whatsapp pequeno" href={whats} target="_blank" rel="noreferrer" aria-label={`WhatsApp de ${c.nome}`}><Icone nome="whatsapp" /><span className="cl-txt">Chamar</span></a>}
                    {sessao.pode("comercial", "criar") && jaChamada.has(c.id) ? (
                      <span className="botao leve pequeno cl-chamada" title="Já marcada como chamada"><Icone nome="certo" /><span className="cl-txt">Chamada</span></span>
                    ) : sessao.pode("comercial", "criar") && (
                      <form action={contatoRapido}>
                        <input type="hidden" name="cliente_id" value={c.id} />
                        <input type="hidden" name="motivo" value={motivoContato} />
                        {motivo === "campanha" && campanha && <input type="hidden" name="campanha_id" value={campanha.id} />}
                        <input type="hidden" name="retorno_dias" value={MOTIVO[motivoContato]?.retorno ?? 0} />
                        <BotaoEnviar className="botao leve pequeno" enviando="Salvando…"><Icone nome="certo" /><span className="cl-txt">Feito</span></BotaoEnviar>
                      </form>
                    )}
                  </span>
                </div>
              );
            })}
            {visao !== "hoje" && visao !== "lancamentos" && painel.total > exibidas.length && <p className="painel-corpo mini">Mostrando {numero(exibidas.length)} de {numero(painel.total)}. Use a busca para achar uma cliente.</p>}
          </div>
        ) : (
          <Vazio
            titulo={visao === "hoje" ? "Tudo em dia por hoje" : visao === "lancamentos" ? (campanha ? "Todas já receberam" : "Nenhum lançamento") : "Ninguém nesta lista"}
            texto={visao === "hoje" ? "Ninguém para chamar agora. Amanhã aparecem os novos aniversários, pós-vendas e retornos." : "Nenhuma cliente neste filtro."}>
          </Vazio>
        )}
      </section>
      {sessao.pode("comercial", "criar") && (
        <Suspense>
          <JanelaLateral param="nova" titulo="Nova cliente"
            subtitulo={gestao ? "Para quem ainda não aparece nos relatórios do sistema de vendas." : "A cliente entra direto na sua carteira."}>
            <FormAcao acao={criarCliente}>
              <div className="bloco-janela">
                <CamposCliente valores={{ uf: "GO", cidade: "Goiânia" }}
                  vendedoras={gestao ? ((vendedorasR ?? []) as { id: string; nome: string; apelido: string | null }[]).map((v) => ({ id: v.id, nome: v.apelido || v.nome })) : undefined} />
              </div>
              <div className="formulario-rodape"><CancelarJanela /><BotaoEnviar enviando="Cadastrando…">Cadastrar cliente</BotaoEnviar></div>
            </FormAcao>
          </JanelaLateral>
        </Suspense>
      )}
      {gestao && (
        <p className="mini" style={{ marginTop: 12 }}>Etapas: {ETAPAS.map((e) => e.rotulo).join(" → ")}. Para cada vendedora ver a própria carteira, informe em Equipe o nome dela como aparece nos relatórios.</p>
      )}
    </>
  );
}
