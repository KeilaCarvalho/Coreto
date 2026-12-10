import { exigir } from "@/lib/sessao";
import { supabaseServidor } from "@/lib/supabase/server";
import { Cabecalho, Vazio } from "@/components/cabecalho";
import { Icone } from "@/components/icone";
import { BotaoEnviar, FormAcao } from "@/components/form-acao";
import { CamposLogin, type Login } from "@/components/adm/campos";
import { CATEGORIAS_LOGIN } from "@/lib/adm";
import { arquivarLogin, salvarLogin } from "../acoes";

export const metadata = { title: "Logins e contas" };

const linkSite = (s: string | null) => (!s ? null : /^https?:\/\//i.test(s) ? s : `https://${s}`);

export default async function Logins() {
  const sessao = await exigir("administrativo");
  const sb = await supabaseServidor();
  const { data } = await sb.from("adm_acessos").select("id, nome, categoria, site, login, quem_usa, onde_senha, dois_fatores, observacao").is("arquivado_em", null).order("nome");
  const lista = (data ?? []) as Login[];
  const grupos = Object.entries(CATEGORIAS_LOGIN).map(([k, r]) => ({ k, r, itens: lista.filter((l) => l.categoria === k) })).filter((g) => g.itens.length);
  const pode = sessao.pode("administrativo", "editar");
  const semCofre = lista.filter((l) => !l.onde_senha).length;

  return (
    <>
      <Cabecalho titulo="Logins e contas" descricao="Mapa de todos os acessos da empresa: qual login, quem usa, para quem vai o código de segurança e onde a senha está guardada." />
      <p className="aviso adm-aviso-cofre">
        <Icone nome="acessos" />
        <span>As senhas ficam no cofre de senhas (ex.: Bitwarden), não aqui nem em planilha. Este cadastro diz <b>onde</b> cada uma está, para ninguém ficar perdido.
          {semCofre > 0 && <> <b>{semCofre}</b> acesso{semCofre > 1 ? "s" : ""} ainda sem o lugar da senha.</>}</span>
      </p>
      <div className={pode ? "grade-lateral" : undefined}>
        <div className="adm-coluna">
          {grupos.length ? grupos.map((g) => (
            <section key={g.k} className="painel">
              <div className="painel-topo"><div><h2>{g.r}</h2></div><span className="etiqueta neutra">{g.itens.length}</span></div>
              <ul className="adm-lista">
                {g.itens.map((l) => (
                  <li key={l.id} className="adm-item">
                    <div className="adm-item-topo">
                      <div>
                        <strong>{l.nome}</strong>
                        {l.site && <a className="mini adm-site" href={linkSite(l.site)!} target="_blank" rel="noreferrer"> · abrir site</a>}
                        <p className="mini">{[l.login ? `login: ${l.login}` : null, l.quem_usa ? `usa: ${l.quem_usa}` : null].filter(Boolean).join(" · ") || "sem login informado"}</p>
                      </div>
                      <span className={`etiqueta ${l.onde_senha ? "ok" : "alerta"}`}>{l.onde_senha ? `senha: ${l.onde_senha}` : "senha: onde?"}</span>
                    </div>
                    {(l.dois_fatores || l.observacao) && <p className="mini">{[l.dois_fatores ? `código vai para ${l.dois_fatores}` : null, l.observacao].filter(Boolean).join(" · ")}</p>}
                    {pode && (
                      <div className="adm-acoes">
                        <details className="adm-abrir">
                          <summary className="botao pequeno leve">Editar</summary>
                          <FormAcao acao={salvarLogin} className="campos adm-form"><CamposLogin l={l} /><BotaoEnviar>Salvar</BotaoEnviar></FormAcao>
                          <FormAcao acao={arquivarLogin} className="adm-remover">
                            <input type="hidden" name="id" value={l.id} />
                            <BotaoEnviar className="botao pequeno leve" enviando="Removendo…">Remover</BotaoEnviar>
                          </FormAcao>
                        </details>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )) : (
            <section className="painel"><Vazio titulo="Nenhum acesso cadastrado" texto="Cadastre bancos, Conta Azul, HeraERP, prefeitura, e-mails e redes sociais, com quem usa cada um." /></section>
          )}
        </div>
        {pode && (
          <section className="painel">
            <div className="painel-topo"><div><h2>Novo acesso</h2></div></div>
            <div className="painel-corpo">
              <FormAcao acao={salvarLogin} className="campos" limparAoSalvar><CamposLogin /><BotaoEnviar>Cadastrar</BotaoEnviar></FormAcao>
            </div>
          </section>
        )}
      </div>
    </>
  );
}
