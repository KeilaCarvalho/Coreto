import Link from "next/link";
import { exigir } from "@/lib/sessao";
import { supabaseServidor } from "@/lib/supabase/server";
import { Cabecalho, Vazio } from "@/components/cabecalho";
import { Kpi } from "@/components/painel";
import { numero } from "@/lib/formatos";

export const metadata = { title: "Acompanhamento do CRM" };

type Vend = { id: string; nome: string; contatos: number; primeiro: string | null; ultimo: string | null; faltam: number | null; carteira: number; semana: { dia: string; n: number }[] };
type Contato = { hora: string; vendedora: string | null; vendedora_id: string | null; cliente: string; cliente_id: string; motivo: string | null; etapa: string | null; nota: string | null };
type Dados = { dia: string; hoje: boolean; vendedoras: Vend[]; contatos: Contato[] };

const MOTIVO: Record<string, string> = { aniversario: "Aniversário", pos_venda: "Pós-venda", reativar: "Reativação", retorno: "Retorno", campanha: "Lançamento" };
const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }) : "—");
const somar = (iso: string, n: number) => new Date(new Date(`${iso}T12:00:00`).getTime() + n * 864e5).toISOString().slice(0, 10);

export default async function Acompanhamento({ searchParams }: { searchParams: Promise<{ dia?: string; vendedora?: string }> }) {
  await exigir("comercial", "aprovar");
  const { dia: diaP, vendedora } = await searchParams;
  const sb = await supabaseServidor();
  const { data } = await sb.rpc("crm_acompanhamento", diaP && /^\d{4}-\d{2}-\d{2}$/.test(diaP) ? { p_dia: diaP } : {});
  const d = data as Dados | null;
  if (!d) return <Vazio titulo="Sem dados" texto="Não consegui carregar o acompanhamento." />;
  const total = d.vendedoras.reduce((t, v) => t + v.contatos, 0);
  const faltam = d.vendedoras.reduce((t, v) => t + (v.faltam ?? 0), 0);
  const contatos = vendedora ? d.contatos.filter((c) => c.vendedora_id === vendedora) : d.contatos;
  const maior = Math.max(1, ...d.vendedoras.flatMap((v) => v.semana.map((s) => s.n)));
  const diaBR = d.dia.split("-").reverse().join("/");
  const url = (dia: string, v?: string) => `/comercial/acompanhamento?dia=${dia}${v ? `&vendedora=${v}` : ""}`;

  return (
    <>
      <Cabecalho titulo="CRM" abas={[{ rotulo: "Clientes", href: "/comercial/clientes" }, { rotulo: "Acompanhamento", href: "/comercial/acompanhamento", ativa: true }]} descricao="Quem cada vendedora chamou, a que horas, e quantas ainda faltam no dia. Conta cada vez que ela aperta “Feito” no CRM." />
      <div className="ac-dia">
        <Link className="botao pequeno leve" href={url(somar(d.dia, -1), vendedora)}>← Dia anterior</Link>
        <strong>{d.hoje ? `Hoje, ${diaBR}` : diaBR}</strong>
        {!d.hoje && <Link className="botao pequeno leve" href={url(somar(d.dia, 1), vendedora)}>Próximo dia →</Link>}
        {!d.hoje && <Link className="botao pequeno" href="/comercial/acompanhamento">Hoje</Link>}
      </div>
      <div className="kpis">
        <Kpi destaque titulo="Contatos no dia" valor={numero(total)} nota={`${d.vendedoras.filter((v) => v.contatos > 0).length} de ${d.vendedoras.length} vendedoras chamaram`} />
        {d.hoje && <Kpi titulo="Faltam hoje" valor={numero(faltam)} nota="aniversário, pós-venda, retorno e reativação" />}
        {d.hoje && <Kpi titulo="Feito" valor={`${total + faltam > 0 ? Math.round((total / (total + faltam)) * 100) : 0}%`} nota="do que estava na lista do dia" />}
      </div>

      <section className="painel">
        <div className="painel-topo"><div><h2>Por vendedora</h2><p>Toque na vendedora para ver só os contatos dela</p></div></div>
        {d.vendedoras.length ? (
          <ul className="ac-vends">
            {d.vendedoras.map((v) => {
              const lista = v.contatos + (v.faltam ?? 0);
              const pct = lista ? Math.round((v.contatos / lista) * 100) : 0;
              return (
                <li key={v.id} className={vendedora === v.id ? "sel" : ""}>
                  <Link href={vendedora === v.id ? url(d.dia) : url(d.dia, v.id)} className="ac-vend">
                    <div className="ac-vend-topo">
                      <b>{v.nome}</b>
                      <span className={`etiqueta ${v.contatos === 0 ? "erro" : d.hoje && (v.faltam ?? 0) > 0 ? "alerta" : "ok"}`}>
                        {v.contatos === 0 ? "nenhum contato" : d.hoje && (v.faltam ?? 0) === 0 ? "lista zerada" : `${v.contatos} feito${v.contatos === 1 ? "" : "s"}`}
                      </span>
                    </div>
                    <div className="ac-nums">
                      <span><em>Chamou</em><b>{v.contatos}</b></span>
                      {d.hoje && <span><em>Faltam</em><b>{v.faltam ?? 0}</b></span>}
                      <span><em>Primeiro</em><b>{hora(v.primeiro)}</b></span>
                      <span><em>Último</em><b>{hora(v.ultimo)}</b></span>
                      <span><em>Carteira</em><b>{numero(v.carteira)}</b></span>
                    </div>
                    {d.hoje && <div className="vd-meta-barra" aria-hidden><i style={{ width: `${pct}%` }} /></div>}
                    <div className="ac-semana" aria-label="Contatos nos últimos 7 dias">
                      {v.semana.map((s) => (
                        <span key={s.dia} title={`${s.dia.split("-").reverse().join("/")}: ${s.n}`}>
                          <i style={{ height: `${Math.max(3, (s.n / maior) * 100)}%` }} className={s.n ? "" : "zero"} />
                          <small>{DIAS[new Date(`${s.dia}T12:00:00`).getDay()]}</small>
                        </span>
                      ))}
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : <Vazio titulo="Nenhuma vendedora" texto="Cadastre as vendedoras em Gestão › Equipe." />}
      </section>

      <section className="painel" style={{ marginTop: 16 }}>
        <div className="painel-topo"><div><h2>Com quem falaram</h2><p>{vendedora ? `Só ${d.vendedoras.find((v) => v.id === vendedora)?.nome}` : "Todas as vendedoras"} · {diaBR}</p></div>
          {vendedora && <Link className="botao pequeno leve" href={url(d.dia)}>Ver todas</Link>}</div>
        {contatos.length ? (
          <ul className="lista-simples ac-lista">
            {contatos.map((c, i) => (
              <li key={i}>
                <span className="ac-hora">{c.hora}</span>
                <span className="ac-quem">
                  <Link href={`/comercial/clientes/${c.cliente_id}`}><b>{c.cliente}</b></Link>
                  <small>{[c.vendedora, c.motivo ? MOTIVO[c.motivo] ?? c.motivo : null].filter(Boolean).join(" · ")}</small>
                </span>
              </li>
            ))}
          </ul>
        ) : <Vazio titulo="Nenhum contato registrado" texto={d.hoje ? "Os contatos aparecem aqui quando a vendedora aperta “Feito” no CRM." : "Ninguém registrou contato neste dia."} />}
      </section>
    </>
  );
}
