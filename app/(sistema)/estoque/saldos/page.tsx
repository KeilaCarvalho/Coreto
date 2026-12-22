import Link from "next/link";
import { exigir } from "@/lib/sessao";
import { supabaseServidor } from "@/lib/supabase/server";
import { Cabecalho, Vazio } from "@/components/cabecalho";
import { numero } from "@/lib/formatos";

export const metadata = { title: "Saldos de estoque" };

type Variante = { id: string; sku: string; tamanho: string; produtos: { id: string; referencia: string; nome: string } | null; cores: { nome: string; hex: string | null } | null };

export default async function Saldos({ searchParams }: { searchParams: Promise<{ local?: string; q?: string }> }) {
  const sessao = await exigir("estoque");
  const { local, q = "" } = await searchParams;
  const busca = q.trim().toLowerCase();
  const supabase = await supabaseServidor();
  const { data: locais } = await supabase.from("locais_estoque").select("id, nome, tipo").is("arquivado_em", null).order("tipo").order("nome");
  // O banco devolve no máximo 1.000 linhas por vez: lê em páginas.
  const saldos: { variante_id: string; local_id: string; saldo: number }[] = [];
  for (let de = 0; ; de += 1000) {
    const { data } = await supabase.from("saldos_estoque").select("variante_id, local_id, saldo").order("variante_id").order("local_id").range(de, de + 999);
    saldos.push(...((data ?? []) as typeof saldos));
    if (!data || data.length < 1000) break;
  }
  const listaLocais = (locais ?? []) as { id: string; nome: string; tipo: string }[];
  const colunas = local ? listaLocais.filter((l) => l.id === local) : listaLocais.filter((l) => saldos.some((s) => s.local_id === l.id));
  const ids = [...new Set(saldos.filter((s) => !local || s.local_id === local).map((s) => s.variante_id as string))];
  const pedacos = Array.from({ length: Math.ceil(ids.length / 150) }, (_, i) => ids.slice(i * 150, i * 150 + 150));
  const lidas = await Promise.all(pedacos.map((p) => supabase.from("variantes").select("id, sku, tamanho, produtos(id, referencia, nome), cores(nome, hex)").in("id", p)));
  const linhas = (lidas.flatMap((r) => r.data ?? []) as unknown as Variante[])
    .sort((a, b) => (a.produtos?.nome ?? "").localeCompare(b.produtos?.nome ?? "", "pt-BR") || (a.cores?.nome ?? "").localeCompare(b.cores?.nome ?? "", "pt-BR") || a.sku.localeCompare(b.sku));
  const mapa = new Map(saldos.map((s) => [`${s.variante_id}|${s.local_id}`, s.saldo]));
  const valor = (v: string, l: string) => mapa.get(`${v}|${l}`) ?? 0;
  const totalLocal = (l: string) => saldos.filter((s) => s.local_id === l).reduce((t, s) => t + s.saldo, 0);

  // Agrupa por produto: uma linha por modelo, com a grade cor × tamanho aberta ao tocar.
  type Grupo = { id: string; ref: string; nome: string; porLocal: Map<string, number>; total: number; cores: Map<string, { hex: string | null; tam: Map<string, number> }>; tamanhos: Set<string> };
  const grupos = new Map<string, Grupo>();
  for (const v of linhas) {
    const pid = v.produtos?.id ?? v.id;
    const g = grupos.get(pid) ?? { id: pid, ref: v.produtos?.referencia ?? "", nome: v.produtos?.nome ?? v.sku, porLocal: new Map(), total: 0, cores: new Map(), tamanhos: new Set() };
    let tv = 0;
    for (const l of colunas) { const q = valor(v.id, l.id); g.porLocal.set(l.id, (g.porLocal.get(l.id) ?? 0) + q); tv += q; }
    g.total += tv;
    const cor = v.cores?.nome ?? "—";
    const c = g.cores.get(cor) ?? { hex: v.cores?.hex ?? null, tam: new Map() };
    c.tam.set(v.tamanho, (c.tam.get(v.tamanho) ?? 0) + tv);
    g.cores.set(cor, c);
    g.tamanhos.add(v.tamanho);
    grupos.set(pid, g);
  }
  const produtos = [...grupos.values()].filter((g) => !busca || `${g.ref} ${g.nome}`.toLowerCase().includes(busca));
  const ORDEM = ["PP", "P", "M", "G", "GG", "XG", "U", "UN"];
  const ordemTam = (t: string) => { const i = ORDEM.indexOf(t.toUpperCase()); return i < 0 ? 50 + (Number(t) || 0) : i; };

  return (
    <>
      <Cabecalho titulo="Estoque" abas={[{ rotulo: "Saldos", href: "/estoque/saldos", ativa: true }, { rotulo: "Movimentações", href: "/estoque/movimentacoes" }]} descricao="Quantas peças existem em cada lugar agora, calculado a partir de todas as movimentações."
        acoes={sessao.pode("estoque", "criar") && <Link className="botao" href="/estoque/movimentacoes">Registrar movimentação</Link>} />
      <section className="painel">
        <div className="painel-topo">
          <form className="filtros sd-filtros">
            <input name="q" className="entrada" defaultValue={q} placeholder="Buscar modelo ou referência" aria-label="Buscar modelo ou referência" />
            <select name="local" className="entrada" defaultValue={local ?? ""} aria-label="Local">
              <option value="">Todos os locais</option>
              {listaLocais.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
            </select>
            <button className="botao leve pequeno" type="submit">Filtrar</button>
          </form>
          <span className="sd-conta">{numero(produtos.length)} modelos · {numero(produtos.reduce((t, g) => t + g.total, 0))} peças</span>
        </div>
        {produtos.length ? (
          <div className="sd-lista">
            <div className="sd-cab" aria-hidden="true" style={{ gridTemplateColumns: `minmax(0, 1fr) repeat(${colunas.length + 1}, minmax(64px, auto))` }}><span>Modelo</span>{colunas.map((l) => <span key={l.id}>{l.nome}</span>)}<span>Total</span></div>
            {produtos.map((g) => {
              const tams = [...g.tamanhos].sort((a, b) => ordemTam(a) - ordemTam(b) || a.localeCompare(b));
              return (
                <details key={g.id} className="sd-prod">
                  <summary style={{ gridTemplateColumns: `minmax(0, 1fr) repeat(${colunas.length + 1}, minmax(64px, auto))` }}>
                    <span className="sd-nome"><b>{g.nome}</b><small>{g.ref} · {g.cores.size} {g.cores.size === 1 ? "cor" : "cores"}</small></span>
                    {colunas.map((l) => <span key={l.id} className="sd-n" data-r={l.nome}>{numero(g.porLocal.get(l.id) ?? 0)}</span>)}
                    <span className="sd-n sd-total" data-r="Total"><b>{numero(g.total)}</b></span>
                  </summary>
                  <div className="sd-grade tabela-rolagem">
                    <table>
                      <thead><tr><th>Cor</th>{tams.map((t) => <th key={t}>{t}</th>)}<th>Total</th></tr></thead>
                      <tbody>
                        {[...g.cores.entries()].map(([cor, c]) => (
                          <tr key={cor}>
                            <td><i className="amostra" style={{ background: c.hex ?? "#fff", marginRight: 6 }} />{cor}</td>
                            {tams.map((t) => <td key={t} className={c.tam.get(t) ? "" : "zero"}>{c.tam.get(t) ? numero(c.tam.get(t)!) : "·"}</td>)}
                            <td><b>{numero([...c.tam.values()].reduce((x, y) => x + y, 0))}</b></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <Link className="botao-link" href={`/produto/catalogo/${g.id}`}>Abrir no catálogo</Link>
                  </div>
                </details>
              );
            })}
            {!busca && <div className="sd-rodape" style={{ gridTemplateColumns: `minmax(0, 1fr) repeat(${colunas.length + 1}, minmax(64px, auto))` }}><span>Total</span>{colunas.map((l) => <span key={l.id} data-r={l.nome}>{numero(totalLocal(l.id))}</span>)}<b data-r="Total">{numero(colunas.reduce((t, l) => t + totalLocal(l.id), 0))}</b></div>}
          </div>
        ) : (
          <Vazio titulo={busca ? "Nada encontrado" : "Nenhuma peça em estoque"} texto="O saldo aparece aqui quando a primeira entrada de produção ou ajuste de inventário for registrada.">
            {sessao.pode("estoque", "criar") && <Link className="botao" href="/estoque/movimentacoes">Registrar entrada</Link>}
          </Vazio>
        )}
      </section>
    </>
  );
}
