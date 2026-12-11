import Link from "next/link";
import { supabaseServidor } from "@/lib/supabase/server";
import { Icone } from "@/components/icone";
import { hojeExtenso, quando, reais } from "@/lib/formatos";
import { ritmoMeta, type Metas } from "@/lib/metas";

type Painel = {
  nome: string; tem_nome_vendas: boolean; hoje: number; ontem: number; mes: number; mes_ant_ate_hoje: number; mes_ant: number;
  dias_venda: number; melhor_dia: { data: string; valor: number } | null; semana: { data: string; valor: number }[];
  atualizado: string | null; frase: string | null; ate_ontem: number; metas: Metas; dias_restantes: number; dias_mes: number;
};

const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** Tela inicial da vendedora: frase do dia, o que ela vendeu e quem chamar hoje. */
export async function PainelVendedora({ pessoa }: { pessoa?: string } = {}) {
  const sb = await supabaseServidor();
  const [{ data }, { data: hojeR }] = await Promise.all([
    sb.rpc("vendedora_painel", pessoa ? { p_pessoa: pessoa } : {}),
    sb.rpc("crm_hoje", { p_vendedora: pessoa ?? "" }),
  ]);
  const p = data as Painel | null;
  const chamar = Array.isArray(hojeR) ? hojeR.length : 0;
  if (!p) return <p className="aviso alerta">Não encontramos o seu cadastro. Fale com a administração.</p>;
  const n = (v: unknown) => Number(v ?? 0);
  const variacao = n(p.mes_ant_ate_hoje) > 0 ? (n(p.mes) / n(p.mes_ant_ate_hoje) - 1) * 100 : null;
  const maior = Math.max(1, ...p.semana.map((d) => n(d.valor)));
  const hora = Number(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hour12: false }));
  const saudacao = hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite";
  const meta = ritmoMeta(p.metas ?? {}, n(p.mes), n(p.ate_ontem), n(p.hoje), n(p.dias_restantes));
  const crm = pessoa ? `/comercial/clientes?vendedora=${pessoa}` : "/comercial/clientes";

  return (
    <div className="vd-painel">
      <header className="vd-topo">
        <p className="mini">{hojeExtenso()}</p>
        <h1>{saudacao}, {p.nome}!</h1>
      </header>

      {p.frase && (
        <blockquote className="vd-frase">
          <Icone nome="flor" />
          <p>{p.frase}</p>
        </blockquote>
      )}

      {!p.tem_nome_vendas && <p className="aviso alerta"><Icone nome="alerta" />Seu nome ainda não foi ligado ao relatório de vendas. Peça para a administração ajustar.</p>}

      <section className="vd-mes">
        <span>Você vendeu este mês</span>
        <strong>{reais(n(p.mes))}</strong>
        {variacao != null && (
          <em className={variacao >= 0 ? "sobe" : "desce"}>
            {variacao >= 0 ? "▲" : "▼"} {Math.abs(variacao).toFixed(0)}% em relação ao mesmo período do mês passado
          </em>
        )}
      </section>

      {meta ? (
        <section className="vd-meta">
          <div className="vd-meta-topo">
            <span>{meta.todas ? "Você bateu todas as metas do mês!" : `Meta ${meta.numero}${meta.lista.length > 1 ? ` de ${meta.lista.length}` : ""}: ${reais(meta.alvo)}`}</span>
            <b>{meta.pct.toFixed(0)}%</b>
          </div>
          <div className="vd-meta-barra" aria-hidden><i style={{ width: `${meta.pct}%` }} /></div>
          {meta.lista.length > 1 && (
            <div className="vd-meta-chips">
              {meta.lista.map((v, i) => <span key={i} className={n(p.mes) >= v ? "ok" : ""}>{n(p.mes) >= v ? "✓ " : ""}Meta {i + 1} · {reais(v)}</span>)}
            </div>
          )}
          {!meta.todas && (
            <div className="vd-meta-numeros">
              <div><span>Falta no mês</span><b>{reais(meta.falta)}</b></div>
              <div><span>Precisa por dia</span><b>{reais(meta.porDia)}</b><em>{n(p.dias_restantes)} dia{n(p.dias_restantes) === 1 ? "" : "s"} de loja até o fim do mês</em></div>
              <div className={meta.faltaHoje === 0 ? "ok" : ""}><span>Falta hoje</span><b>{meta.faltaHoje === 0 ? "Batida! 🎉" : reais(meta.faltaHoje)}</b></div>
            </div>
          )}
        </section>
      ) : <p className="aviso"><Icone nome="alerta" />A meta deste mês ainda não foi cadastrada.</p>}

      <div className="vd-numeros">
        <div><span>Hoje</span><b>{reais(n(p.hoje))}</b></div>
        <div><span>Ontem</span><b>{reais(n(p.ontem))}</b></div>
        <div><span>Dias com venda</span><b>{n(p.dias_venda)}</b></div>
        <div><span>Mês passado</span><b>{reais(n(p.mes_ant))}</b></div>
      </div>

      <section className="vd-semana" aria-label="Últimos 7 dias">
        <h2>Últimos 7 dias</h2>
        <div className="vd-barras">
          {p.semana.map((d) => {
            const dia = new Date(`${d.data}T12:00:00`);
            return (
              <div key={d.data} className="vd-barra" title={reais(n(d.valor))}>
                <span className="vd-barra-valor">{n(d.valor) > 0 ? `${Math.round(n(d.valor) / 100) / 10}k` : ""}</span>
                <i style={{ height: `${Math.max(4, (n(d.valor) / maior) * 100)}%` }} />
                <span className="vd-barra-dia">{DIAS[dia.getDay()]}</span>
              </div>
            );
          })}
        </div>
        {p.melhor_dia && n(p.melhor_dia.valor) > 0 && (
          <p className="mini">Seu melhor dia no mês: {p.melhor_dia.data.split("-").reverse().slice(0, 2).join("/")} com {reais(n(p.melhor_dia.valor))}.</p>
        )}
      </section>

      <Link className="vd-crm" href={crm}>
        <span><b>{chamar}</b> cliente{chamar === 1 ? "" : "s"} para chamar hoje</span>
        <span className="mini">Aniversário, pós-venda e quem está sumida</span>
        <Icone nome="direita" />
      </Link>

      {p.atualizado && <p className="mini vd-atualizado">Vendas atualizadas {quando(p.atualizado)}.</p>}
    </div>
  );
}
