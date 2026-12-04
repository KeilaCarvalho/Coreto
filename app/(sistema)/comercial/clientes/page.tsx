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
import { criarCliente } from "../acoes";
import { etapa, linkWhats, primeiroNome, telefoneBonito, ETAPAS } from "@/lib/clientes";
import { dataCurta, numero, reais } from "@/lib/formatos";

export const metadata = { title: "Clientes" };

type Cliente = {
  id: string; nome: string; telefone: string | null; cidade: string | null; nascimento: string | null; ultima_compra: string | null;
  total_gasto: number; qtd_compras: number; etapa: string; proximo_contato: string | null; vendedora_nome: string | null;
  vendedora: string | null; carteira: boolean;
};

const VISOES = [
  { valor: "retornos", rotulo: "Retornos de hoje" },
  { valor: "aniversariantes", rotulo: "Aniversariantes do mês" },
  { valor: "nao_contatadas", rotulo: "Não contatadas" },
  { valor: "sumidas", rotulo: "Sem comprar há 90 dias" },
  { valor: "todas", rotulo: "Todas" },
];

const hojeSP = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

export default async function Clientes({ searchParams }: { searchParams: Promise<{ ver?: string; q?: string; vendedora?: string }> }) {
  const sessao = await exigir("comercial");
  const { ver = "retornos", q = "", vendedora = "" } = await searchParams;
  const supabase = await supabaseServidor();
  const gestao = sessao.pode("comercial", "aprovar");
  const hoje = hojeSP();
  const mes = hoje.slice(5, 7);

  // Uma ida ao banco: contagens de cada aba e só a lista da aba aberta (cada vendedora só vê a carteira dela).
  const termo = q.trim().replace(/[%,()]/g, "");
  const [{ data: painelR }, { data: vendedorasR }] = await Promise.all([
    supabase.rpc("clientes_painel", { p_ver: ver, p_vendedora: gestao ? vendedora : "", p_q: termo, p_limite: 300 }),
    gestao ? supabase.from("pessoas").select("id, nome, apelido").eq("e_vendedora", true).is("arquivado_em", null).order("nome") : Promise.resolve({ data: [] }),
  ]);
  const painel = (painelR ?? { contagens: {}, total: 0, lista: [] }) as { contagens: Record<string, number>; total: number; lista: Cliente[] };
  const visao = VISOES.some((v) => v.valor === ver) ? ver : "retornos";
  const exibidas = painel.lista;
  const conta = (v: string) => Number(painel.contagens[v] ?? 0);
  const totalCarteira = conta("todas");
  const aniversario = (c: Cliente) => c.nascimento?.slice(5, 7) === mes;
  const nomeVendedora = sessao.pessoa!.nome.split(" ")[0];
  const filtroUrl = (v: string) => `/comercial/clientes?ver=${v}${q ? `&q=${encodeURIComponent(q)}` : ""}${vendedora ? `&vendedora=${vendedora}` : ""}`;

  return (
    <>
      <Cabecalho
        titulo={gestao ? "Clientes" : "Minhas clientes"}
        descricao={gestao ? "A carteira de cada vendedora, com retornos, aniversariantes e histórico de contatos." : "Sua carteira: quem chamar hoje, aniversariantes e o histórico de cada cliente."}
        acoes={<>
          
          {sessao.pode("comercial", "criar") && <Link className="botao" href={`${filtroUrl(visao)}&nova=1`} scroll={false}><Icone nome="mais" />Nova cliente</Link>}
        </>}
      />
      <Suspense><AvisoDaUrl /></Suspense>
      <div className="kpis cl-kpis">
        <Kpi destaque titulo="Retornos para hoje" valor={numero(conta("retornos"))} nota="incluindo atrasados" href={filtroUrl("retornos")} />
        <Kpi titulo="Aniversariantes do mês" valor={numero(conta("aniversariantes"))} nota="que compraram no último ano" href={filtroUrl("aniversariantes")} />
        <Kpi titulo="Não contatadas" valor={numero(conta("nao_contatadas"))} nota="ainda sem nenhum contato" href={filtroUrl("nao_contatadas")} />
        <Kpi titulo="Na carteira" valor={numero(totalCarteira)} nota={`${numero(conta("sumidas"))} sem comprar há 90 dias`} href={filtroUrl("todas")} />
      </div>

      <section className="painel">
        <div className="painel-topo">
          <nav className="abas" aria-label="Filtrar clientes">
            {VISOES.map((v) => (
              <Link key={v.valor} href={filtroUrl(v.valor)} className={visao === v.valor ? "ativa" : undefined} aria-current={visao === v.valor ? "page" : undefined}>
                {v.rotulo}<span className="contador">{conta(v.valor)}</span>
              </Link>
            ))}
          </nav>
          <form role="search" className="filtros">
            <input type="hidden" name="ver" value={visao} />
            {gestao && (
              <select className="entrada" name="vendedora" defaultValue={vendedora} aria-label="Vendedora" style={{ minWidth: 160 }}>
                <option value="">Todas as vendedoras</option>
                {((vendedorasR ?? []) as { id: string; nome: string; apelido: string | null }[]).map((v) => <option key={v.id} value={v.id}>{v.apelido || v.nome}</option>)}
                <option value="sem">Sem vendedora</option>
              </select>
            )}
            <input className="entrada" name="q" defaultValue={q} placeholder="Nome, telefone ou código" aria-label="Buscar cliente" />
            <button className="botao leve pequeno" type="submit"><Icone nome="busca" />Buscar</button>
          </form>
        </div>
        {exibidas.length ? (
          <div className="cl-lista">
            <div className="cl-cab" aria-hidden="true"><span>Cliente</span><span>Vendedora</span><span>Última compra</span><span>Total comprado</span><span>Etapa</span><span>Próximo contato</span><span /></div>
            {exibidas.map((c) => {
              const e = etapa(c.etapa);
              const msg = aniversario(c)
                ? `Oi, ${primeiroNome(c.nome)}! Aqui é a ${nomeVendedora}, da Coreto. Feliz aniversário! 🎉`
                : `Oi, ${primeiroNome(c.nome)}! Aqui é a ${nomeVendedora}, da Coreto. Tudo bem?`;
              const whats = linkWhats(c.telefone, msg);
              const atrasado = !!c.proximo_contato && c.proximo_contato < hoje;
              return (
                <div key={c.id} className="cl-linha">
                  <Link className="cl-quem" href={`/comercial/clientes/${c.id}`}>
                    <b>{c.nome}</b>
                    <small>{[aniversario(c) && c.nascimento ? `🎂 ${dataCurta(c.nascimento).slice(0, 5)}` : null, telefoneBonito(c.telefone), c.cidade].filter(Boolean).join(" · ") || " "}</small>
                  </Link>
                  <span className="cl-v" data-r="Vendedora">{c.vendedora ? <span title={c.carteira ? "Da carteira" : "Quem atendeu na última compra"}>{c.vendedora}</span> : "—"}</span>
                  <span className="cl-v" data-r="Última compra">{dataCurta(c.ultima_compra)}</span>
                  <span className="cl-v cl-num" data-r="Comprou">{reais(c.total_gasto)}<small>{numero(c.qtd_compras)} {c.qtd_compras === 1 ? "compra" : "compras"}</small></span>
                  <span className="cl-v cl-etapa"><span className={`etiqueta ${e.classe}`}>{e.rotulo}</span></span>
                  <span className={`cl-v ${atrasado ? "atrasado" : ""}`} data-r="Retorno">{c.proximo_contato ? (c.proximo_contato === hoje ? <strong>Hoje</strong> : dataCurta(c.proximo_contato)) : "—"}</span>
                  <span className="cl-acao">{whats && <a className="botao whatsapp pequeno" href={whats} target="_blank" rel="noreferrer" aria-label={`WhatsApp de ${c.nome}`}><Icone nome="whatsapp" /></a>}</span>
                </div>
              );
            })}
            {painel.total > exibidas.length && <p className="painel-corpo mini">Mostrando {numero(exibidas.length)} de {numero(painel.total)}. Use a busca para achar uma cliente.</p>}
          </div>
        ) : (
          <Vazio
            titulo={totalCarteira ? "Ninguém nesta lista" : "A carteira está vazia"}
            texto={totalCarteira ? (visao === "retornos" ? "Nenhum retorno marcado para hoje. Quando registrar um contato, escolha a data do próximo." : "Nenhuma cliente neste filtro.")
              : gestao ? "Importe os relatórios do sistema de vendas ou a carteira do sistema antigo." : "Suas clientes aparecem aqui quando a gestão importar os relatórios. Você também pode cadastrar uma cliente."}>
            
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
