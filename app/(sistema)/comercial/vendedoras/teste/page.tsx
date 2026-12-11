import Link from "next/link";
import { exigir } from "@/lib/sessao";
import { supabaseServidor } from "@/lib/supabase/server";
import { PainelVendedora } from "@/components/vendedora/painel";
import { VendasMes } from "@/components/vendedora/vendas-mes";

export const metadata = { title: "Teste: tela da vendedora" };

/** Para a gestão testar o que cada vendedora vê no celular, sem precisar do celular dela. */
export default async function TesteVendedora({ searchParams }: { searchParams: Promise<{ pessoa?: string; aba?: string; mes?: string }> }) {
  await exigir("comercial", "aprovar");
  const { pessoa = "", aba = "resumo", mes } = await searchParams;
  const sb = await supabaseServidor();
  const { data } = await sb.from("pessoas").select("id, nome, apelido").eq("e_vendedora", true).is("arquivado_em", null).order("nome");
  const vendedoras = ((data ?? []) as { id: string; nome: string; apelido: string | null }[]).filter((v) => !/nuvemshop/i.test(v.nome));
  const atual = vendedoras.find((v) => v.id === pessoa) ?? vendedoras[0];
  const url = (a: string) => `/comercial/vendedoras/teste?pessoa=${atual?.id}&aba=${a}`;

  return (
    <>
      <div className="vt-barra">
        <span className="etiqueta alerta">Modo teste</span>
        <form className="filtros" action="/comercial/vendedoras/teste">
          <select className="entrada" name="pessoa" defaultValue={atual?.id} aria-label="Vendedora">
            {vendedoras.map((v) => <option key={v.id} value={v.id}>{v.apelido || v.nome}</option>)}
          </select>
          <input type="hidden" name="aba" value={aba} />
          <button className="botao pequeno leve" type="submit">Ver</button>
        </form>
        <Link className="botao pequeno leve" href="/comercial/vendedoras">Voltar às metas</Link>
      </div>
      {atual ? (
        <>
          <nav className="abas vt-abas" aria-label="Telas da vendedora">
            <Link href={url("resumo")} className={aba === "resumo" ? "ativa" : undefined}>Resumo</Link>
            <Link href={`/comercial/clientes?vendedora=${atual.id}`}>CRM</Link>
            <Link href={url("vendas")} className={aba === "vendas" ? "ativa" : undefined}>Vendas no mês</Link>
          </nav>
          <div className="vt-celular">
            {aba === "vendas" ? <VendasMes pessoa={atual.id} mes={mes} link={(m) => `${url("vendas")}&mes=${m}`} /> : <PainelVendedora pessoa={atual.id} />}
          </div>
          <p className="mini" style={{ textAlign: "center", marginTop: 12 }}>É exatamente o que {(atual.apelido || atual.nome).split(" ")[0]} vê no celular. No CRM, você vê a carteira dela com as suas ferramentas de gestão.</p>
        </>
      ) : <p className="aviso">Nenhuma vendedora cadastrada.</p>}
    </>
  );
}
