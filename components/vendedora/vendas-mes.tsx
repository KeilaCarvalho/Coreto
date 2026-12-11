import { supabaseServidor } from "@/lib/supabase/server";
import { reais } from "@/lib/formatos";

type Dia = { data: string; valor: number; aberto: boolean };
const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

/** Vendas da vendedora no mês, dia a dia (do relatório diário de vendas). */
export async function VendasMes({ pessoa }: { pessoa?: string } = {}) {
  const sb = await supabaseServidor();
  const { data } = await sb.rpc("vendedora_painel", pessoa ? { p_pessoa: pessoa } : {});
  const p = data as { nome: string; mes: number; mes_dias: Dia[]; dias_venda: number } | null;
  if (!p) return <p className="aviso alerta">Não encontramos o cadastro.</p>;
  const dias = (p.mes_dias ?? []).filter((d) => d.aberto || Number(d.valor) > 0);
  const mesNome = new Date().toLocaleDateString("pt-BR", { month: "long", timeZone: "America/Sao_Paulo" });
  const comVenda = dias.filter((d) => Number(d.valor) > 0);
  const media = comVenda.length ? Number(p.mes) / comVenda.length : 0;
  return (
    <div className="vd-painel">
      <header className="vd-topo"><p className="mini">Vendas de {mesNome}</p><h1>{reais(Number(p.mes))}</h1></header>
      <div className="vd-numeros">
        <div><span>Dias com venda</span><b>{comVenda.length}</b></div>
        <div><span>Média por dia com venda</span><b>{reais(media)}</b></div>
      </div>
      <ul className="vd-dias">
        {dias.map((d) => {
          const dt = new Date(`${d.data}T12:00:00`);
          return (
            <li key={d.data} className={Number(d.valor) > 0 ? "" : "zero"}>
              <span><b>{d.data.slice(8, 10)}/{d.data.slice(5, 7)}</b> <span className="mini">{DIAS[dt.getDay()]}</span></span>
              <b>{Number(d.valor) > 0 ? reais(Number(d.valor)) : "—"}</b>
            </li>
          );
        })}
      </ul>
      <p className="mini vd-atualizado">Valores do relatório diário de vendas, por vendedora.</p>
    </div>
  );
}
