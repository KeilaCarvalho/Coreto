import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Estrutura } from "@/components/menu";
import { sair } from "@/app/acoes/auth";
import { sairVendedora } from "@/app/acesso/acoes";
import { lerSessao } from "@/lib/sessao";
import { menuPara, type GrupoMenu } from "@/lib/navegacao";
import { supabaseServidor } from "@/lib/supabase/server";
import { eCelular } from "@/lib/vendedora";

// Telas que a vendedora pode abrir: o painel dela e o CRM da carteira dela.
const TELAS_VENDEDORA = ["/", "/comercial/clientes", "/minhas-vendas", "/conta"];
const MENU_VENDEDORA: GrupoMenu[] = [{ rotulo: "Minha área", itens: [
  { rotulo: "CRM", href: "/comercial/clientes", modulo: "comercial", icone: "clientes" },
  { rotulo: "Minhas vendas", href: "/minhas-vendas", modulo: "comercial", icone: "quadro" },
] }];

export default async function LayoutSistema({ children }: { children: React.ReactNode }) {
  const sessao = await lerSessao();
  if (!sessao) redirect("/entrar");
  if (!sessao.pessoa?.acesso_ativo) redirect("/aguardando");

  if (sessao.pessoa.perfil_id === "vendedora") {
    const h = await headers();
    const caminho = h.get("x-caminho") ?? "/";
    if (!TELAS_VENDEDORA.some((t) => caminho === t || (t !== "/" && caminho.startsWith(t + "/")))) redirect("/");
    if (!eCelular(h.get("user-agent"))) {
      return (
        <main className="vd-bloqueio">
          <h1>Abra no seu celular</h1>
          <p>O acesso das vendedoras funciona só pelo celular cadastrado.</p>
          <form action={sairVendedora}><button className="botao leve" type="submit">Sair</button></form>
        </main>
      );
    }
    return (
      <Estrutura tarefas={false} grupos={MENU_VENDEDORA} nome={sessao.pessoa.nome} email="" sair={sairVendedora} pendencias={0}>
        {children}
      </Estrutura>
    );
  }

  let pendencias = 0;
  if (sessao.pode("configuracoes", "editar")) {
    const supabase = await supabaseServidor();
    const { count } = await supabase.from("pessoas").select("id", { count: "exact", head: true })
      .not("usuario_id", "is", null).eq("acesso_ativo", false).is("arquivado_em", null);
    pendencias = count ?? 0;
  }
  return (
    <Estrutura tarefas={sessao.pode("tarefas", "ver")} grupos={menuPara((m, a) => sessao.pode(m, a), sessao.perfilNome)} nome={sessao.pessoa.nome} email={sessao.pessoa.email ?? ""} sair={sair} pendencias={pendencias}>
      {children}
    </Estrutura>
  );
}
