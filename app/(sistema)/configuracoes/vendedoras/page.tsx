import { exigir } from "@/lib/sessao";
import { supabaseServidor } from "@/lib/supabase/server";
import { Cabecalho, Vazio } from "@/components/cabecalho";
import { LinkAcesso } from "@/components/vendedora/link-acesso";
import { NomeVendas } from "@/components/vendedora/nome-vendas";
import { quando } from "@/lib/formatos";

export const metadata = { title: "Celular das vendedoras" };

type Pessoa = { id: string; nome: string; apelido: string | null; nome_vendas: string | null; perfil_id: string | null; acesso_ativo: boolean };
type Aparelho = { pessoa_id: string; criado_em: string; ultimo_uso: string | null; revogado_em: string | null; tentativas: number; descricao: string | null };
type Convite = { pessoa_id: string; expira_em: string; usado_em: string | null };

export default async function CelularVendedoras() {
  await exigir("configuracoes", "editar");
  const sb = await supabaseServidor();
  const [{ data: pR }, { data: aR }, { data: cR }] = await Promise.all([
    sb.from("pessoas").select("id, nome, apelido, nome_vendas, perfil_id, acesso_ativo").eq("e_vendedora", true).is("arquivado_em", null).order("nome"),
    sb.from("vendedora_aparelhos").select("pessoa_id, criado_em, ultimo_uso, revogado_em, tentativas, descricao").order("criado_em", { ascending: false }),
    sb.from("vendedora_convites").select("pessoa_id, expira_em, usado_em").order("criado_em", { ascending: false }),
  ]);
  // Só vendedoras de verdade: quem já tem outro perfil (ex.: gerente) entra com e-mail.
  const pessoas = ((pR ?? []) as Pessoa[]).filter((p) => !p.perfil_id || p.perfil_id === "vendedora").filter((p) => !/nuvemshop/i.test(p.nome));
  const aparelhos = (aR ?? []) as Aparelho[];
  const convites = (cR ?? []) as Convite[];
  const agora = new Date().toISOString();

  return (
    <>
      <Cabecalho titulo="Acesso das vendedoras" descricao="Cada vendedora entra com um PIN de 4 números, pelo celular dela e, se quiser, também pelo computador. Ela abre o link no celular e cria o PIN; para entrar pelo computador, abre o mesmo link lá e digita o mesmo PIN." />
      <section className="painel">
        {pessoas.length ? (
          <ul className="adm-lista">
            {pessoas.map((p) => {
              const ativos = aparelhos.filter((a) => a.pessoa_id === p.id && !a.revogado_em);
              const ativo = ativos[0];
              const ultimoBloq = aparelhos.find((a) => a.pessoa_id === p.id && a.revogado_em);
              const pendente = convites.find((c) => c.pessoa_id === p.id && !c.usado_em && c.expira_em > agora);
              const status = ativo ? { t: ativos.length > 1 ? `${ativos.length} aparelhos` : "aparelho cadastrado", c: "ok" } : pendente ? { t: "link enviado, aguardando", c: "info" } : ultimoBloq ? { t: "bloqueado", c: "erro" } : { t: "sem acesso", c: "neutra" };
              return (
                <li key={p.id} className="adm-item">
                  <div className="adm-item-topo">
                    <div>
                      <strong>{p.apelido || p.nome}</strong>
                      <p className="mini">
                        {ativo ? `${ativos.map((a) => /Android|iPhone|iPad|Mobile/i.test(a.descricao ?? "") ? "celular" : "computador").join(" e ")} · cadastrado ${quando(ativo.criado_em)}${ativo.ultimo_uso ? ` · último PIN ${quando(ativo.ultimo_uso)}` : ""}` : pendente ? `link vale até ${quando(pendente.expira_em)}` : "ainda não entrou"}
                      </p>
                    </div>
                    <span className={`etiqueta ${status.c}`}>{status.t}</span>
                  </div>
                  <NomeVendas pessoa={p.id} valor={p.nome_vendas} />
                  <LinkAcesso pessoa={p.id} nome={(p.apelido || p.nome).split(" ")[0]} temCelular={!!ativo} />
                </li>
              );
            })}
          </ul>
        ) : <Vazio titulo="Nenhuma vendedora" texto="Marque as vendedoras em Gestão › Equipe." />}
      </section>
      <p className="mini" style={{ marginTop: 12 }}>
        A vendedora vê só o painel com as vendas dela e o CRM da carteira dela. O link vale 3 dias para o primeiro acesso. Depois disso, o mesmo link continua servindo para cadastrar outro aparelho com o PIN dela (até 3 aparelhos). Gerar um link novo cancela o antigo. No computador da loja, cada vendedora escolhe o nome dela antes do PIN. Se esquecer o PIN, gere um link novo. Cinco PINs errados bloqueiam aquele aparelho.
      </p>
    </>
  );
}
