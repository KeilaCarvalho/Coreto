import Link from "next/link";
import { exigir } from "@/lib/sessao";
import { supabaseServidor } from "@/lib/supabase/server";
import { Cabecalho, Vazio } from "@/components/cabecalho";
import { BotaoEnviar, FormAcao } from "@/components/form-acao";
import { reais } from "@/lib/formatos";
import { ritmoMeta } from "@/lib/metas";
import { salvarMetas } from "./acoes";

export const metadata = { title: "Vendedoras e metas" };

type Linha = { id: string; nome: string; perfil: string | null; mes: number; ate_ontem: number; hoje: number; meta1: number | null; meta2: number | null; meta3: number | null };

export default async function VendedorasMetas() {
  await exigir("comercial", "aprovar");
  const sb = await supabaseServidor();
  const [{ data }, { data: info }] = await Promise.all([sb.rpc("vendedoras_mes"), sb.rpc("vendedoras_mes_info")]);
  const lista = (data ?? []) as Linha[];
  const dias = Number((info as { dias_restantes: number } | null)?.dias_restantes ?? 0);
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const mes = `${hoje.slice(0, 7)}-01`;
  const mesNome = new Date().toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "America/Sao_Paulo" });
  const val = (v: number | null) => (v == null ? "" : String(v).replace(".", ","));

  return (
    <>
      <Cabecalho titulo="Vendedoras e metas" descricao={`Metas de ${mesNome}, quanto cada uma já vendeu e quanto precisa por dia. Faltam ${dias} dia${dias === 1 ? "" : "s"} de loja (seg. a sáb.).`} />
      <section className="painel">
        {lista.length ? (
          <ul className="adm-lista">
            {lista.map((v) => {
              const r = ritmoMeta(v, Number(v.mes), Number(v.ate_ontem), Number(v.hoje), dias);
              return (
                <li key={v.id} className="adm-item">
                  <div className="adm-item-topo">
                    <div>
                      <strong>{v.nome}</strong>
                      <p className="mini">vendeu {reais(Number(v.mes))} no mês · {reais(Number(v.hoje))} hoje</p>
                    </div>
                    {r ? (
                      <span className={`etiqueta ${r.todas ? "ok" : r.faltaHoje === 0 ? "ok" : "info"}`}>
                        {r.todas ? "bateu todas" : `meta ${r.numero}: falta ${reais(r.falta)} · ${reais(r.porDia)}/dia`}
                      </span>
                    ) : <span className="etiqueta neutra">sem meta</span>}
                  </div>
                  {r && <div className="vd-meta-barra" aria-hidden><i style={{ width: `${r.pct}%` }} /></div>}
                  <FormAcao acao={salvarMetas} className="vm-form">
                    <input type="hidden" name="pessoa" value={v.id} />
                    <input type="hidden" name="mes" value={mes} />
                    <label className="campo"><span>Meta 1</span><input name="meta1" inputMode="decimal" defaultValue={val(v.meta1)} placeholder="R$" /></label>
                    <label className="campo"><span>Meta 2</span><input name="meta2" inputMode="decimal" defaultValue={val(v.meta2)} placeholder="opcional" /></label>
                    <label className="campo"><span>Meta 3</span><input name="meta3" inputMode="decimal" defaultValue={val(v.meta3)} placeholder="opcional" /></label>
                    <BotaoEnviar className="botao pequeno">Salvar</BotaoEnviar>
                    <Link className="botao pequeno leve" href={`/comercial/vendedoras/teste?pessoa=${v.id}`}>Testar como ela</Link>
                  </FormAcao>
                </li>
              );
            })}
          </ul>
        ) : <Vazio titulo="Nenhuma vendedora" texto="Marque as vendedoras em Gestão › Equipe." />}
      </section>
      <p className="mini" style={{ marginTop: 12 }}>O valor por dia é recalculado a cada venda: (meta − o que já vendeu até ontem) ÷ dias de loja que faltam, contando hoje. Folgas da escala de cada uma não entram na conta.</p>
    </>
  );
}
