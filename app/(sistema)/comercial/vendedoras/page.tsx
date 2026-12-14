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

type Hist = { mes: string; loja: number; vendedoras: { id: string; nome: string; saiu: boolean; meta1: number | null; meta2: number | null; meta3: number | null; vendido: number }[] };

function Abas({ ver }: { ver: string }) {
  return (
    <nav className="abas" aria-label="Metas" style={{ marginBottom: 14 }}>
      <Link href="/comercial/vendedoras" className={ver !== "historico" ? "ativa" : undefined}>Este mês</Link>
      <Link href="/comercial/vendedoras?ver=historico" className={ver === "historico" ? "ativa" : undefined}>Histórico</Link>
    </nav>
  );
}

async function Historico() {
  const sb = await supabaseServidor();
  const { data } = await sb.rpc("vendedoras_metas_historico");
  const meses = (data ?? []) as Hist[];
  const nomeMes = (m: string) => new Date(`${m.slice(0, 10)}T12:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  return (
    <>
      <Cabecalho titulo="Vendedoras e metas" descricao="Histórico: a meta de cada mês, quanto cada uma vendeu e qual meta bateu." />
      <Abas ver="historico" />
      {meses.length ? meses.map((m) => (
        <section key={m.mes} className="painel" style={{ marginBottom: 16 }}>
          <div className="painel-topo"><div><h2 style={{ textTransform: "capitalize" }}>{nomeMes(m.mes)}</h2><p>Loja no mês: {reais(Number(m.loja))}</p></div></div>
          <div className="tabela-rolagem">
            <table className="tabela vm-hist">
              <thead><tr><th>Vendedora</th><th className="num">Meta 1</th><th className="num">Meta 2</th><th className="num">Meta 3</th><th className="num">Vendeu</th><th>Resultado</th></tr></thead>
              <tbody>
                {m.vendedoras.map((v) => {
                  const metas = [v.meta1, v.meta2, v.meta3].map((x) => (x == null ? null : Number(x)));
                  const vend = Number(v.vendido);
                  const bateu = metas.reduce<number>((b, x, i) => (x != null && vend >= x ? i + 1 : b), 0);
                  const prox = metas.find((x) => x != null && vend < x);
                  return (
                    <tr key={v.id}>
                      <td>{v.nome}{v.saiu && <small className="mini"> · saiu</small>}</td>
                      {metas.map((x, i) => <td key={i} className={`num${x != null && vend >= x ? " vm-ok" : ""}`}>{x != null ? reais(x) : "—"}</td>)}
                      <td className="num"><b>{reais(vend)}</b></td>
                      <td>{bateu ? <span className="etiqueta ok">bateu a meta {bateu}</span> : metas[0] != null ? <span className="etiqueta neutra">faltou {reais((prox ?? 0) - vend)}</span> : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )) : <Vazio titulo="Sem histórico ainda" texto="Quando você salvar as metas de um mês, ele aparece aqui." />}
    </>
  );
}

export default async function VendedorasMetas({ searchParams }: { searchParams: Promise<{ ver?: string }> }) {
  await exigir("comercial", "aprovar");
  const { ver = "" } = await searchParams;
  if (ver === "historico") return <Historico />;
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
      <Abas ver={ver} />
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
