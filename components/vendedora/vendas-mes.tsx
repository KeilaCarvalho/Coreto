import Link from "next/link";
import { supabaseServidor } from "@/lib/supabase/server";
import { reais } from "@/lib/formatos";

type Dia = { data: string; valor: number; aberto: boolean };
type Dados = {
  nome: string; mes: string; atual: boolean; total: number; mes_ant: number; dias_venda: number;
  melhor_dia: { data: string; valor: number } | null; meta1: number | null;
  meses: { mes: string; valor: number }[]; dias: Dia[];
};

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const MESES_LONGO = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const SEMANA = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];
const k = (v: number) => (v >= 1000 ? `${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: v >= 10000 ? 0 : 1 })}k` : v > 0 ? String(Math.round(v)) : "");

/** Vendas da vendedora: o ano em barras (cada barra abre o mês) e o mês escolhido em calendário. */
export async function VendasMes({ pessoa, mes, link }: { pessoa?: string; mes?: string; link: (mes: string) => string }) {
  const sb = await supabaseServidor();
  const args = { ...(pessoa ? { p_pessoa: pessoa } : {}), ...(mes && /^\d{4}-\d{2}$/.test(mes) ? { p_mes: `${mes}-01` } : {}) };
  const [{ data }, { data: listaR }] = await Promise.all([sb.rpc("vendedora_vendas", args), sb.rpc("vendedora_vendas_lista", args)]);
  const d = data as Dados | null;
  const vendas = (listaR ?? []) as { data: string; cliente: string | null; valor: number; codigo: string | null }[];
  const porDia = new Map<string, typeof vendas>();
  for (const v of vendas) porDia.set(v.data, [...(porDia.get(v.data) ?? []), v]);
  if (!d) return <p className="aviso alerta">Não encontramos o cadastro.</p>;

  const n = (v: unknown) => Number(v ?? 0);
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const [ano, mm] = d.mes.split("-").map(Number);
  const maiorMes = Math.max(1, ...d.meses.map((x) => n(x.valor)));
  const maiorDia = Math.max(1, ...d.dias.map((x) => n(x.valor)));
  const variacao = n(d.mes_ant) > 0 ? (n(d.total) / n(d.mes_ant) - 1) * 100 : null;
  const media = n(d.dias_venda) ? n(d.total) / n(d.dias_venda) : 0;
  const pctMeta = d.meta1 ? Math.min(100, (n(d.total) / n(d.meta1)) * 100) : null;
  // Calendário começa na segunda-feira.
  const primeiro = new Date(`${d.mes}T12:00:00`).getDay();
  const vazios = (primeiro + 6) % 7;

  return (
    <div className="vv">
      <section className="vv-ano" aria-label="Últimos 12 meses">
        <div className="vv-ano-topo"><h2>Seus últimos 12 meses</h2><span className="mini">toque num mês para ver</span></div>
        <div className="vv-barras">
          {d.meses.map((x) => {
            const [a, m] = x.mes.split("-").map(Number);
            const sel = x.mes.slice(0, 7) === d.mes.slice(0, 7);
            return (
              <Link key={x.mes} href={link(x.mes.slice(0, 7))} className={`vv-barra${sel ? " sel" : ""}`} aria-current={sel ? "true" : undefined} aria-label={`${MESES_LONGO[m - 1]} ${a}: ${reais(n(x.valor))}`}>
                <span className="vv-barra-valor">{k(n(x.valor))}</span>
                <span className="vv-barra-trilho"><i style={{ height: `${Math.max(3, (n(x.valor) / maiorMes) * 100)}%` }} /></span>
                <span className="vv-barra-mes">{MESES[m - 1]}{m === 1 ? <em>{String(a).slice(2)}</em> : null}</span>
              </Link>
            );
          })}
        </div>
      </section>

      <section className="vv-destaque">
        <span className="vv-destaque-mes">{MESES_LONGO[mm - 1]} {ano}{d.atual ? " · até hoje" : ""}</span>
        <strong>{reais(n(d.total))}</strong>
        <div className="vv-destaque-rodape">
          {variacao != null && <span className={variacao >= 0 ? "sobe" : "desce"}>{variacao >= 0 ? "▲" : "▼"} {Math.abs(variacao).toFixed(0)}% vs. mês anterior</span>}
          {pctMeta != null && <span>{pctMeta.toFixed(0)}% da meta 1</span>}
        </div>
        {pctMeta != null && <div className="vv-destaque-barra" aria-hidden><i style={{ width: `${pctMeta}%` }} /></div>}
      </section>

      <div className="vv-stats">
        <div><span>Dias com venda</span><b>{n(d.dias_venda)}</b></div>
        <div><span>Média por dia</span><b>{reais(media)}</b></div>
        <div><span>Melhor dia</span><b>{d.melhor_dia && n(d.melhor_dia.valor) > 0 ? `${d.melhor_dia.data.slice(8, 10)}/${d.melhor_dia.data.slice(5, 7)}` : "—"}</b>
          {d.melhor_dia && n(d.melhor_dia.valor) > 0 && <em>{reais(n(d.melhor_dia.valor))}</em>}</div>
      </div>

      <section className="vv-cal" aria-label={`Calendário de ${MESES_LONGO[mm - 1]}`}>
        <div className="vv-cal-semana">{SEMANA.map((s) => <span key={s}>{s}</span>)}</div>
        <div className="vv-cal-grade">
          {Array.from({ length: vazios }, (_, i) => <span key={`v${i}`} className="vv-dia vazio" />)}
          {d.dias.map((x) => {
            const v = n(x.valor);
            const futuro = x.data > hoje;
            const intensidade = v > 0 ? 0.18 + 0.82 * (v / maiorDia) : 0;
            const temLista = porDia.has(x.data);
            const Tag = temLista ? "a" : "span";
            return (
              <Tag key={x.data} title={v > 0 ? reais(v) : undefined} {...(temLista ? { href: `#d-${x.data}` } : {})}
                className={`vv-dia${futuro ? " futuro" : ""}${!x.aberto ? " fechado" : ""}${x.data === hoje ? " hoje" : ""}${v > 0 ? " venda" : ""}`}
                style={v > 0 ? { ["--forca" as string]: intensidade.toFixed(2) } : undefined}>
                <span className="vv-dia-n">{Number(x.data.slice(8, 10))}</span>
                <span className="vv-dia-v">{k(v)}</span>
              </Tag>
            );
          })}
        </div>
        <p className="mini">Quanto mais forte a cor, mais você vendeu no dia. Toque no dia para ver as vendas dele.</p>
      </section>

      <section className="vv-vendas" aria-label="Vendas uma a uma">
        <h2>Vendas uma a uma</h2>
        {vendas.length ? (
          [...porDia.entries()].map(([dia, itens]) => (
            <div key={dia} id={`d-${dia}`} className="vv-vendas-dia">
              <div className="vv-vendas-cab">
                <span>{Number(dia.slice(8, 10))} de {MESES_LONGO[Number(dia.slice(5, 7)) - 1].toLowerCase()}</span>
                <b>{reais(itens.reduce((t, i) => t + n(i.valor), 0))}</b>
              </div>
              <ul>
                {itens.map((i, j) => (
                  <li key={`${i.codigo ?? j}-${j}`}>
                    <span className="vv-cliente">{i.cliente ? i.cliente.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()) : "Cliente não informada"}</span>
                    <b>{reais(n(i.valor))}</b>
                  </li>
                ))}
              </ul>
            </div>
          ))
        ) : (
          <p className="mini">As vendas uma a uma deste mês ainda não chegaram. Elas aparecem quando o relatório de vendas por vendedora do Hera é importado no sistema. Os totais por dia acima já estão certos.</p>
        )}
      </section>
    </div>
  );
}
