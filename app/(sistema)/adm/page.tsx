import Link from "next/link";
import { exigir } from "@/lib/sessao";
import { supabaseServidor } from "@/lib/supabase/server";
import { Cabecalho, Vazio } from "@/components/cabecalho";
import { Kpi } from "@/components/painel";
import { Telefone } from "@/components/adm/campos";
import { hojeSP, somarDias } from "@/lib/tarefas";
import { dataCurta, hojeExtenso, reais } from "@/lib/formatos";
import { CATEGORIAS_VENC, diasAte, quandoVence } from "@/lib/adm";

export const metadata = { title: "Painel administrativo" };

type V = { id: string; titulo: string; categoria: string; vence_em: string; avisar_dias: number; valor: number | null; parceiro_id: string | null };
type M = { id: string; titulo: string; local: string | null; tipo: string; prioridade: string; proxima_data: string | null; parceiro_id: string | null };
type C = { id: string; nome: string; telefone: string | null };

export default async function PainelAdm() {
  await exigir("administrativo");
  const hoje = hojeSP();
  const sb = await supabaseServidor();
  // Garante que os avisos do dia já estejam em Tarefas.
  await sb.rpc("adm_atualizar_tarefas");
  const [{ data: vR }, { data: mR }, { data: cR }, { data: lR }] = await Promise.all([
    sb.from("adm_vencimentos").select("id, titulo, categoria, vence_em, avisar_dias, valor, parceiro_id").is("arquivado_em", null).lte("vence_em", somarDias(hoje, 45)).order("vence_em"),
    sb.from("adm_manutencoes").select("id, titulo, local, tipo, prioridade, proxima_data, parceiro_id").is("arquivado_em", null).neq("status", "feito"),
    sb.from("parceiros").select("id, nome, telefone").is("arquivado_em", null),
    sb.from("adm_acessos").select("id, onde_senha").is("arquivado_em", null),
  ]);
  const venc = (vR ?? []) as V[];
  const manut = (mR ?? []) as M[];
  const contato = new Map(((cR ?? []) as C[]).map((c) => [c.id, c]));
  const logins = (lR ?? []) as { id: string; onde_senha: string | null }[];

  const limite = somarDias(hoje, 15);
  const manutProx = manut.filter((m) => m.proxima_data && m.proxima_data <= limite).sort((a, b) => a.proxima_data!.localeCompare(b.proxima_data!));
  const chamadosSemData = manut.filter((m) => m.tipo === "chamado" && !m.proxima_data);
  const vencidos = venc.filter((v) => v.vence_em < hoje).length;

  const Chamar = ({ id }: { id: string | null }) => {
    const c = id ? contato.get(id) : undefined;
    return c ? <span className="adm-chamar-mini"><span className="mini">{c.nome}</span><Telefone numero={c.telefone} /></span> : null;
  };

  return (
    <>
      <Cabecalho titulo="Painel administrativo" descricao={`${hojeExtenso()} · o que vence, o que precisa de manutenção e quem chamar.`} />
      <div className="kpis">
        <Kpi destaque titulo="Vence em 45 dias" valor={venc.length} chip={vencidos ? `${vencidos} vencido${vencidos > 1 ? "s" : ""} · ` : undefined}
          nota={reais(venc.reduce((t, v) => t + Number(v.valor ?? 0), 0))} href="/adm/vencimentos" />
        <Kpi titulo="Manutenção em 15 dias" valor={manutProx.length} nota={`${chamadosSemData.length} chamado(s) sem data`} href="/adm/manutencao" />
        <Kpi titulo="Contatos" valor={contato.size} nota="fornecedores e prestadores" href="/adm/contatos" />
        <Kpi titulo="Logins e contas" valor={logins.length} nota={`${logins.filter((l) => !l.onde_senha).length} sem o lugar da senha`} href="/adm/logins" />
      </div>
      <div className="grade-2">
        <section className="painel">
          <div className="painel-topo"><div><h2>Vence logo</h2><p>Vencidos e os próximos 45 dias</p></div><Link className="botao pequeno leve" href="/adm/vencimentos">Ver todos</Link></div>
          {venc.length ? (
            <ul className="lista-simples adm-painel-lista">
              {venc.map((v) => {
                const q = quandoVence(v.vence_em, hoje);
                return (
                  <li key={v.id}>
                    <span className="adm-quem"><b>{v.titulo}</b>
                      <span className="mini">{CATEGORIAS_VENC[v.categoria]}{v.valor != null ? " · " + reais(Number(v.valor)) : ""}{diasAte(v.vence_em, hoje) <= v.avisar_dias ? " · em Tarefas" : ""}</span>
                      <Chamar id={v.parceiro_id} />
                    </span>
                    <span className={`etiqueta ${q.classe}`}>{dataCurta(v.vence_em).slice(0, 5)} · {q.texto}</span>
                  </li>
                );
              })}
            </ul>
          ) : <Vazio titulo="Nada vencendo" texto="Cadastre contratos, alvarás e o certificado digital em Vencimentos." />}
        </section>
        <section className="painel">
          <div className="painel-topo"><div><h2>Manutenção</h2><p>Próximos 15 dias e chamados abertos</p></div><Link className="botao pequeno leve" href="/adm/manutencao">Ver todas</Link></div>
          {manutProx.length + chamadosSemData.length ? (
            <ul className="lista-simples adm-painel-lista">
              {[...manutProx, ...chamadosSemData].map((m) => {
                const q = quandoVence(m.proxima_data, hoje);
                return (
                  <li key={m.id}>
                    <span className="adm-quem"><b>{m.titulo}</b>
                      <span className="mini">{[m.local, m.tipo === "recorrente" ? "programada" : "chamado", m.prioridade === "alta" ? "urgente" : null].filter(Boolean).join(" · ")}</span>
                      <Chamar id={m.parceiro_id} />
                    </span>
                    <span className={`etiqueta ${q.classe}`}>{m.proxima_data ? `${dataCurta(m.proxima_data).slice(0, 5)} · ${q.texto}` : "sem data"}</span>
                  </li>
                );
              })}
            </ul>
          ) : <Vazio titulo="Tudo em ordem" texto="Nenhuma manutenção nos próximos 15 dias." />}
        </section>
      </div>
      <section className="painel" style={{ marginTop: 16 }}>
        <div className="painel-topo"><div><h2>Quem chamar?</h2><p>Busque pelo nome, pelo serviço ou pelo que quebrou</p></div></div>
        <div className="painel-corpo">
          <form className="filtros" action="/adm/contatos">
            <input className="entrada" name="q" placeholder="Ex.: ar-condicionado, eletricista, tecido" aria-label="Buscar contato" />
            <button className="botao" type="submit">Buscar</button>
          </form>
        </div>
      </section>
    </>
  );
}
