import { exigir } from "@/lib/sessao";
import { supabaseServidor } from "@/lib/supabase/server";
import { Cabecalho, Vazio } from "@/components/cabecalho";
import { BotaoEnviar, FormAcao } from "@/components/form-acao";
import { CamposEmpresa, Telefone, type Empresa } from "@/components/adm/campos";
import { TIPOS_CONTATO } from "@/lib/adm";
import { apagarPessoaContato, arquivarEmpresa, salvarEmpresa, salvarPessoaContato } from "../acoes";

export const metadata = { title: "Fornecedores e contatos" };

type Pessoa = { id: string; parceiro_id: string; nome: string; funcao: string | null; telefone: string | null; email: string | null; observacao: string | null };

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export default async function Contatos({ searchParams }: { searchParams: Promise<{ tipo?: string; q?: string }> }) {
  const sessao = await exigir("administrativo");
  const { tipo, q = "" } = await searchParams;
  const sb = await supabaseServidor();
  const [{ data: empresasR }, { data: pessoasR }] = await Promise.all([
    sb.from("parceiros").select("id, tipo, nome, o_que_faz, contato, telefone, email, site, cidade, documento, pix, observacao").is("arquivado_em", null).order("nome"),
    sb.from("parceiro_contatos").select("id, parceiro_id, nome, funcao, telefone, email, observacao").order("criado_em"),
  ]);
  const pessoas = (pessoasR ?? []) as Pessoa[];
  const porEmpresa = new Map<string, Pessoa[]>();
  for (const p of pessoas) porEmpresa.set(p.parceiro_id, [...(porEmpresa.get(p.parceiro_id) ?? []), p]);
  const todas = (empresasR ?? []) as Empresa[];
  const termo = semAcento(q.trim());
  const lista = todas.filter((e) => (!tipo || e.tipo === tipo) && (!termo || semAcento([e.nome, e.o_que_faz, e.contato, e.telefone, e.cidade,
    ...(porEmpresa.get(e.id) ?? []).flatMap((p) => [p.nome, p.funcao, p.telefone])].filter(Boolean).join(" ")).includes(termo)));
  const contagem = new Map<string, number>();
  for (const e of todas) contagem.set(e.tipo, (contagem.get(e.tipo) ?? 0) + 1);
  const pode = sessao.pode("administrativo", "editar");
  const link = (t?: string) => `/adm/contatos?${new URLSearchParams({ ...(t ? { tipo: t } : {}), ...(q ? { q } : {}) })}`;

  return (
    <>
      <Cabecalho titulo="Fornecedores e contatos" descricao="Quem fornece, quem conserta, quem atende: o que cada um faz e o telefone de cada pessoa." />
      <div className={pode ? "grade-lateral" : undefined}>
        <section className="painel">
          <div className="painel-topo adm-topo">
            <form className="filtros" action="/adm/contatos">
              {tipo && <input type="hidden" name="tipo" value={tipo} />}
              <input className="entrada" name="q" defaultValue={q} placeholder="Buscar nome, serviço ou telefone" aria-label="Buscar" />
            </form>
            <nav className="filtros adm-chips" aria-label="Filtrar por tipo">
              <a className={`botao pequeno${tipo ? " leve" : ""}`} href={link()}>Todos · {todas.length}</a>
              {Object.entries(TIPOS_CONTATO).filter(([k]) => contagem.has(k)).map(([k, r]) => (
                <a key={k} className={`botao pequeno${tipo === k ? "" : " leve"}`} href={link(k)}>{r} · {contagem.get(k)}</a>
              ))}
            </nav>
          </div>
          {lista.length ? (
            <ul className="adm-cartoes">
              {lista.map((e) => {
                const gente = porEmpresa.get(e.id) ?? [];
                return (
                  <li key={e.id} className="adm-cartao">
                    <div className="adm-cartao-topo">
                      <div>
                        <strong>{e.nome}</strong> <span className="etiqueta neutra">{TIPOS_CONTATO[e.tipo] ?? e.tipo}</span>
                        {e.o_que_faz && <p className="adm-faz">{e.o_que_faz}</p>}
                      </div>
                      <Telefone numero={e.telefone} />
                    </div>
                    {(e.email || e.site || e.pix || e.cidade) && (
                      <p className="mini adm-detalhes">
                        {[e.cidade, e.email, e.site, e.pix ? `Pix: ${e.pix}` : null, e.documento].filter(Boolean).join(" · ")}
                      </p>
                    )}
                    {e.observacao && <p className="mini">{e.observacao}</p>}
                    {gente.length > 0 && (
                      <ul className="adm-pessoas">
                        {gente.map((p) => (
                          <li key={p.id}>
                            <span><b>{p.nome}</b>{p.funcao && <span className="mini"> · {p.funcao}</span>}{p.email && <span className="mini"> · {p.email}</span>}</span>
                            <span className="adm-pessoa-acoes">
                              <Telefone numero={p.telefone} />
                              {pode && (
                                <FormAcao acao={apagarPessoaContato}>
                                  <input type="hidden" name="id" value={p.id} />
                                  <BotaoEnviar className="adm-x" enviando="…">×</BotaoEnviar>
                                </FormAcao>
                              )}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {pode && (
                      <div className="adm-acoes">
                        <details className="adm-abrir">
                          <summary className="botao pequeno leve">+ Pessoa</summary>
                          <FormAcao acao={salvarPessoaContato} className="campos adm-form" limparAoSalvar>
                            <input type="hidden" name="parceiro_id" value={e.id} />
                            <div className="campos duas">
                              <div className="campo"><label>Nome</label><input name="nome" required /></div>
                              <div className="campo"><label>O que essa pessoa faz</label><input name="funcao" placeholder="Ex.: vendedora, financeiro, técnico" /></div>
                            </div>
                            <div className="campos duas">
                              <div className="campo"><label>Telefone</label><input name="telefone" inputMode="tel" /></div>
                              <div className="campo"><label>E-mail</label><input name="email" type="email" /></div>
                            </div>
                            <BotaoEnviar>Adicionar pessoa</BotaoEnviar>
                          </FormAcao>
                        </details>
                        <details className="adm-abrir">
                          <summary className="botao pequeno leve">Editar</summary>
                          <FormAcao acao={salvarEmpresa} className="campos adm-form"><CamposEmpresa e={e} /><BotaoEnviar>Salvar</BotaoEnviar></FormAcao>
                          <FormAcao acao={arquivarEmpresa} className="adm-remover">
                            <input type="hidden" name="id" value={e.id} />
                            <BotaoEnviar className="botao pequeno leve" enviando="Removendo…">Remover da lista</BotaoEnviar>
                          </FormAcao>
                        </details>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <Vazio titulo={todas.length ? "Ninguém encontrado" : "Nenhum contato ainda"}
              texto={todas.length ? "Tente outra busca ou outro tipo." : "Cadastre a empresa ao lado e depois adicione as pessoas de cada uma com o que elas fazem."} />
          )}
        </section>
        {pode && (
          <section className="painel">
            <div className="painel-topo"><div><h2>Nova empresa ou pessoa</h2><p>Fornecedor, técnico, banco, contador…</p></div></div>
            <div className="painel-corpo">
              <FormAcao acao={salvarEmpresa} className="campos" limparAoSalvar>
                <CamposEmpresa tipo={tipo} />
                <BotaoEnviar>Cadastrar</BotaoEnviar>
              </FormAcao>
            </div>
          </section>
        )}
      </div>
    </>
  );
}
