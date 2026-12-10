import { exigir } from "@/lib/sessao";
import { supabaseServidor } from "@/lib/supabase/server";
import { Cabecalho, Vazio } from "@/components/cabecalho";
import { Kpi } from "@/components/painel";
import { BotaoEnviar, FormAcao } from "@/components/form-acao";
import { CamposVencimento, Telefone, type Opcao, type Vencimento } from "@/components/adm/campos";
import { hojeSP } from "@/lib/tarefas";
import { dataCurta, reais } from "@/lib/formatos";
import { CATEGORIAS_VENC, diasAte, quandoVence, rotuloRepetir } from "@/lib/adm";
import { arquivarVencimento, renovarVencimento, salvarVencimento } from "../acoes";

export const metadata = { title: "Vencimentos" };

type Contato = Opcao & { telefone: string | null };

export default async function Vencimentos() {
  const sessao = await exigir("administrativo");
  const hoje = hojeSP();
  const sb = await supabaseServidor();
  const [{ data: vR }, { data: cR }] = await Promise.all([
    sb.from("adm_vencimentos").select("id, titulo, categoria, vence_em, avisar_dias, repetir_meses, parceiro_id, valor, observacao").is("arquivado_em", null).order("vence_em"),
    sb.from("parceiros").select("id, nome, telefone").is("arquivado_em", null).order("nome"),
  ]);
  const lista = ((vR ?? []) as Vencimento[]).map((v) => ({ ...v, valor: v.valor == null ? null : Number(v.valor) }));
  const contatos = (cR ?? []) as Contato[];
  const contato = new Map(contatos.map((c) => [c.id, c]));
  const atrasados = lista.filter((v) => v.vence_em < hoje);
  const emAviso = lista.filter((v) => v.vence_em >= hoje && diasAte(v.vence_em, hoje) <= v.avisar_dias);
  const em90 = lista.filter((v) => v.vence_em >= hoje && diasAte(v.vence_em, hoje) <= 90);
  const pode = sessao.pode("administrativo", "editar");

  return (
    <>
      <Cabecalho titulo="Vencimentos" descricao="Contratos, aluguel, alvarás, certificado digital, seguros e assinaturas. No prazo de aviso, entra uma tarefa para você renovar." />
      <div className="kpis">
        <Kpi destaque titulo="Vencidos" valor={atrasados.length} nota={atrasados.length ? "renove ou atualize a data" : "nada vencido"} />
        <Kpi titulo="No prazo de aviso" valor={emAviso.length} nota="já estão em Tarefas" />
        <Kpi titulo="Próximos 90 dias" valor={em90.length} nota={reais(em90.reduce((t, v) => t + (v.valor ?? 0), 0))} />
      </div>
      <div className={pode ? "grade-lateral" : undefined}>
        <section className="painel">
          <div className="painel-topo"><div><h2>Tudo o que vence</h2><p>Do mais próximo para o mais distante</p></div></div>
          {lista.length ? (
            <ul className="adm-lista">
              {lista.map((v) => {
                const q = quandoVence(v.vence_em, hoje);
                const c = v.parceiro_id ? contato.get(v.parceiro_id) : undefined;
                return (
                  <li key={v.id} className="adm-item">
                    <div className="adm-item-topo">
                      <div>
                        <strong>{v.titulo}</strong> <span className="etiqueta neutra">{CATEGORIAS_VENC[v.categoria] ?? v.categoria}</span>
                        <p className="mini">{[v.valor != null ? reais(v.valor) : null, rotuloRepetir(v.repetir_meses), `aviso ${v.avisar_dias} dias antes`].filter(Boolean).join(" · ")}</p>
                      </div>
                      <span className={`etiqueta ${q.classe}`}>{dataCurta(v.vence_em)} · {q.texto}</span>
                    </div>
                    {c && <p className="adm-chamar"><span className="mini">Renovar com</span> <b>{c.nome}</b> <Telefone numero={c.telefone} /></p>}
                    {v.observacao && <p className="mini">{v.observacao}</p>}
                    {pode && (
                      <div className="adm-acoes">
                        <details className="adm-abrir">
                          <summary className="botao pequeno">Renovei</summary>
                          <FormAcao acao={renovarVencimento} className="campos adm-form">
                            <input type="hidden" name="id" value={v.id} />
                            <div className="campo">
                              <label>Novo vencimento</label>
                              <input type="date" name="nova" required={!v.repetir_meses} />
                              {v.repetir_meses && <span className="ajuda">Em branco: soma {rotuloRepetir(v.repetir_meses)?.toLowerCase()} à data atual.</span>}
                            </div>
                            <BotaoEnviar>Salvar renovação</BotaoEnviar>
                          </FormAcao>
                        </details>
                        <details className="adm-abrir">
                          <summary className="botao pequeno leve">Editar</summary>
                          <FormAcao acao={salvarVencimento} className="campos adm-form"><CamposVencimento v={v} contatos={contatos} /><BotaoEnviar>Salvar</BotaoEnviar></FormAcao>
                          <FormAcao acao={arquivarVencimento} className="adm-remover">
                            <input type="hidden" name="id" value={v.id} />
                            <BotaoEnviar className="botao pequeno leve" enviando="Removendo…">Remover</BotaoEnviar>
                          </FormAcao>
                        </details>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : <Vazio titulo="Nenhum vencimento cadastrado" texto="Comece pelo que não pode passar: certificado digital, alvará, aluguel e seguros." />}
        </section>
        {pode && (
          <section className="painel">
            <div className="painel-topo"><div><h2>Novo vencimento</h2></div></div>
            <div className="painel-corpo">
              <FormAcao acao={salvarVencimento} className="campos" limparAoSalvar>
                <CamposVencimento contatos={contatos} />
                <BotaoEnviar>Cadastrar</BotaoEnviar>
              </FormAcao>
            </div>
          </section>
        )}
      </div>
    </>
  );
}
