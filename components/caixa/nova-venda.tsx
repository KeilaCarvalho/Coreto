"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Icone } from "@/components/icone";
import { reais } from "@/lib/formatos";
import { FORMAS, MAQUINAS, maquinaMaisBarata, r2, rotuloPagamento, type Forma, type Maquina } from "@/lib/caixa";
import { buscarClientes, buscarPecas, registrarVenda, type ClienteCaixa, type Peca, type PagamentoVenda } from "@/app/(sistema)/comercial/caixa/acoes";

type Linha = { chave: string; variante_id: string; descricao: string; cor: string | null; hex: string | null; tamanho: string; preco: number; quantidade: number; tipo: "venda" | "troca"; saldo: number };
type Vendedora = { id: string; nome: string };

const lerNumero = (s: string) => { const t = s.replace(/R\$|\s/g, ""); const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t); return Number.isFinite(n) ? n : 0; };
const fmt = (n: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function NovaVenda({ vendedoras, eu }: { vendedoras: Vendedora[]; eu: string | null }) {
  const router = useRouter();
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [modoTroca, setModoTroca] = useState(false);
  const [vendedora, setVendedora] = useState(vendedoras.find((v) => v.id === eu)?.id ?? (vendedoras.length === 1 ? vendedoras[0].id : ""));
  const [cliente, setCliente] = useState<ClienteCaixa | null>(null);
  const [clienteAvulso, setClienteAvulso] = useState("");
  const [desconto, setDesconto] = useState("");
  const [pagamentos, setPagamentos] = useState<PagamentoVenda[]>([]);
  const [obs, setObs] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [semSaldo, setSemSaldo] = useState<string | null>(null);
  const [pronta, setPronta] = useState<{ numero: number; total: number; troco: number; pagamentos: PagamentoVenda[]; linhas: Linha[] } | null>(null);
  const [enviando, iniciar] = useTransition();

  const bruto = r2(linhas.filter((l) => l.tipo === "venda").reduce((t, l) => t + l.preco * l.quantidade, 0));
  const trocas = r2(linhas.filter((l) => l.tipo === "troca").reduce((t, l) => t + l.preco * l.quantidade, 0));
  const desc = Math.min(r2(lerNumero(desconto)), Math.max(bruto - trocas, 0));
  const total = r2(Math.max(bruto - trocas - desc, 0));
  const pago = r2(pagamentos.reduce((t, p) => t + p.valor, 0));
  const falta = r2(total - pago);
  const dinheiro = r2(pagamentos.filter((p) => p.forma === "dinheiro").reduce((t, p) => t + p.valor, 0));
  const troco = falta < 0 ? -falta : 0;
  const trocoInvalido = troco > dinheiro + 0.001;
  const pecas = linhas.filter((l) => l.tipo === "venda").reduce((t, l) => t + l.quantidade, 0);
  const pode = !!vendedora && linhas.some((l) => l.tipo === "venda") && falta <= 0 && !trocoInvalido && bruto - trocas >= 0;

  function adicionar(p: Peca) {
    const tipo = modoTroca ? "troca" : "venda";
    setLinhas((ls) => {
      const i = ls.findIndex((l) => l.variante_id === p.variante_id && l.tipo === tipo);
      if (i >= 0) return ls.map((l, k) => (k === i ? { ...l, quantidade: l.quantidade + 1 } : l));
      return [...ls, { chave: `${p.variante_id}-${tipo}`, variante_id: p.variante_id, descricao: `${p.referencia} · ${p.nome}`, cor: p.cor, hex: p.hex, tamanho: p.tamanho, preco: Number(p.preco ?? 0), quantidade: 1, tipo, saldo: p.saldo }];
    });
    setPagamentos([]);
  }
  const mudar = (chave: string, f: (l: Linha) => Linha | null) => { setLinhas((ls) => ls.map((l) => (l.chave === chave ? f(l) : l)).filter(Boolean) as Linha[]); setPagamentos([]); };

  function finalizar(forcar = false) {
    setErro(null);
    iniciar(async () => {
      const r = await registrarVenda({
        vendedora_id: vendedora, cliente_id: cliente?.id ?? null, cliente_nome: cliente?.nome ?? (clienteAvulso.trim() || null),
        desconto: desc, observacao: obs, forcar,
        itens: linhas.map((l) => ({ variante_id: l.variante_id, quantidade: l.quantidade, preco: l.preco, tipo: l.tipo })),
        pagamentos,
      });
      if (!r.ok) { if (r.semSaldo) setSemSaldo(r.erro); else setErro(r.erro); return; }
      setSemSaldo(null);
      setPronta({ numero: r.numero, total: r.total, troco: r.troco, pagamentos, linhas });
      router.refresh();
    });
  }

  function recomecar() {
    setLinhas([]); setCliente(null); setClienteAvulso(""); setDesconto(""); setPagamentos([]); setObs(""); setErro(null); setPronta(null); setModoTroca(false);
  }

  if (pronta) {
    return (
      <section className="pdv-pronta painel">
        <div className="pdv-pronta-topo">
          <span className="pdv-ok"><Icone nome="certo" /></span>
          <div><h2>Venda nº {pronta.numero}</h2><p>{reais(pronta.total)}{pronta.troco > 0 && <> · <strong>troco {reais(pronta.troco)}</strong></>}</p></div>
        </div>
        <div className="pdv-comprovante" id="comprovante">
          <p className="pdv-comp-loja">CORETO · comprovante de venda nº {pronta.numero}</p>
          <p className="mini">{new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })} · não é documento fiscal</p>
          <table>
            <tbody>
              {pronta.linhas.map((l) => (
                <tr key={l.chave}><td>{l.tipo === "troca" && "Troca: "}{l.quantidade}× {l.descricao} {l.cor} {l.tamanho}</td><td className="num">{l.tipo === "troca" ? "−" : ""}{fmt(l.preco * l.quantidade)}</td></tr>
              ))}
              <tr className="pdv-comp-total"><td>Total</td><td className="num">{fmt(pronta.total)}</td></tr>
              {pronta.pagamentos.map((p, i) => <tr key={i}><td>{rotuloPagamento(p)}</td><td className="num">{fmt(p.valor)}</td></tr>)}
              {pronta.troco > 0 && <tr><td>Troco</td><td className="num">{fmt(pronta.troco)}</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="pdv-pronta-botoes">
          <button className="botao" type="button" onClick={recomecar}><Icone nome="mais" />Nova venda</button>
          <button className="botao secundario" type="button" onClick={() => window.print()}>Imprimir comprovante</button>
        </div>
      </section>
    );
  }

  return (
    <div className="pdv">
      <section className="painel pdv-bloco">
        <div className="pdv-bloco-topo">
          <h2><span className="pdv-num">1</span>Peças</h2>
          <button type="button" className={`chip${modoTroca ? " marcada" : ""}`} onClick={() => setModoTroca((v) => !v)} aria-pressed={modoTroca}>
            {modoTroca ? "Lançando troca (peça volta)" : "Tem troca?"}
          </button>
        </div>
        <BuscaPecas onEscolher={adicionar} troca={modoTroca} />
        {linhas.length > 0 && (
          <ul className="pdv-linhas">
            {linhas.map((l) => (
              <li key={l.chave} className={l.tipo === "troca" ? "troca" : ""}>
                <i className="amostra" style={{ background: l.hex ?? "#fff" }} />
                <div className="pdv-linha-nome">
                  <strong>{l.tipo === "troca" && <span className="etiqueta info">Troca</span>} {l.descricao}</strong>
                  <span className="mini">{l.cor} · {l.tamanho}{l.tipo === "venda" && l.saldo < l.quantidade && <span className="pdv-sem"> · loja tem {l.saldo}</span>}</span>
                </div>
                <div className="pdv-qtd">
                  <button type="button" aria-label="Menos uma" onClick={() => mudar(l.chave, (x) => (x.quantidade > 1 ? { ...x, quantidade: x.quantidade - 1 } : null))}>−</button>
                  <span>{l.quantidade}</span>
                  <button type="button" aria-label="Mais uma" onClick={() => mudar(l.chave, (x) => ({ ...x, quantidade: x.quantidade + 1 }))}>+</button>
                </div>
                <label className="pdv-preco">
                  <span className="sr">Preço</span>
                  <input inputMode="decimal" defaultValue={fmt(l.preco)} onBlur={(e) => mudar(l.chave, (x) => ({ ...x, preco: r2(lerNumero(e.target.value)) }))} />
                </label>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="painel pdv-bloco">
        <div className="pdv-bloco-topo"><h2><span className="pdv-num">2</span>Quem vendeu e para quem</h2></div>
        <p className="rotulo-campo">Vendedora</p>
        <div className="chips pdv-chips">
          {vendedoras.map((v) => <button key={v.id} type="button" className={`chip${vendedora === v.id ? " marcada" : ""}`} onClick={() => setVendedora(v.id)}>{v.nome}</button>)}
          {!vendedoras.length && <span className="mini">Nenhuma vendedora cadastrada em Pessoas.</span>}
        </div>
        <p className="rotulo-campo" style={{ marginTop: 16 }}>Cliente <span className="mini">(opcional)</span></p>
        {cliente ? (
          <div className="pdv-cliente">
            <div><strong>{cliente.nome}</strong><span className="mini">{cliente.telefone ?? cliente.cpf ?? ""}</span></div>
            <button type="button" className="botao-link" onClick={() => setCliente(null)}>Trocar</button>
          </div>
        ) : (
          <BuscaCliente onEscolher={setCliente} avulso={clienteAvulso} setAvulso={setClienteAvulso} />
        )}
      </section>

      <section className="painel pdv-bloco">
        <div className="pdv-bloco-topo"><h2><span className="pdv-num">3</span>Pagamento</h2></div>
        <div className="pdv-contas">
          <div><span>Peças ({pecas})</span><strong>{reais(bruto)}</strong></div>
          {trocas > 0 && <div><span>Trocas</span><strong>− {reais(trocas)}</strong></div>}
          <div className="pdv-desconto">
            <label htmlFor="pdv-desc">Desconto</label>
            <div className="pdv-desc-campo">
              <input id="pdv-desc" inputMode="decimal" placeholder="0,00" value={desconto} onChange={(e) => { setDesconto(e.target.value); setPagamentos([]); }} />
              {[5, 10].map((p) => <button key={p} type="button" className="chip" onClick={() => { setDesconto(fmt(r2((bruto - trocas) * p / 100))); setPagamentos([]); }}>{p}%</button>)}
            </div>
          </div>
          <div className="pdv-total"><span>Total</span><strong>{reais(total)}</strong></div>
        </div>
        {bruto - trocas < 0 && <p className="aviso alerta"><Icone nome="alerta" />A troca vale mais que as peças novas. Dê a diferença num Voucher Coreto (lance a peça nova ou ajuste o preço).</p>}
        <Pagamentos falta={Math.max(falta, 0)} pagamentos={pagamentos} setPagamentos={setPagamentos} />
        {troco > 0 && <p className={`aviso ${trocoInvalido ? "erro" : "ok"}`}><Icone nome={trocoInvalido ? "alerta" : "certo"} />{trocoInvalido ? `Passou ${reais(troco)} do total. Só dá troco do que foi pago em dinheiro.` : `Troco: ${reais(troco)}`}</p>}
        <div className="campo" style={{ marginTop: 14 }}>
          <label htmlFor="pdv-obs">Observação <span className="mini">(opcional)</span></label>
          <input id="pdv-obs" value={obs} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: cliente volta para buscar a barra" />
        </div>
      </section>

      {erro && <p className="aviso erro" role="alert"><Icone nome="alerta" />{erro}</p>}
      {semSaldo && (
        <div className="aviso alerta pdv-semsaldo" role="alert">
          <Icone nome="alerta" />
          <div>
            <strong>O sistema não tem essa peça na Loja.</strong> {semSaldo}
            <p>Se a peça está na mão da cliente, pode vender: o estoque é acertado e fica anotado.</p>
            <div className="pdv-pronta-botoes">
              <button className="botao" type="button" disabled={enviando} onClick={() => finalizar(true)}>Vender mesmo assim</button>
              <button className="botao secundario" type="button" onClick={() => setSemSaldo(null)}>Voltar</button>
            </div>
          </div>
        </div>
      )}

      <div className="pdv-rodape">
        <div className="pdv-rodape-valor">
          <span>{falta > 0 && pagamentos.length ? `Falta ${reais(falta)}` : !vendedora ? "Escolha a vendedora" : "Total"}</span>
          <strong>{reais(total)}</strong>
        </div>
        <button className="botao" type="button" disabled={!pode || enviando} onClick={() => finalizar(false)}>
          {enviando ? "Registrando…" : "Finalizar venda"}
        </button>
      </div>
    </div>
  );
}

/** Busca de peça: código de barras/SKU (Enter adiciona direto quando acha uma só), referência ou nome. */
function BuscaPecas({ onEscolher, troca }: { onEscolher: (p: Peca) => void; troca: boolean }) {
  const [busca, setBusca] = useState("");
  const [achadas, setAchadas] = useState<Peca[]>([]);
  const [carregando, iniciar] = useTransition();
  const ultimo = useRef("");
  const campo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = busca.trim();
    if (t.length < 2) { setAchadas([]); return; }
    const id = setTimeout(() => { ultimo.current = t; iniciar(async () => { const r = await buscarPecas(t); if (ultimo.current === t) setAchadas(r); }); }, 250);
    return () => clearTimeout(id);
  }, [busca]);

  const produtos = useMemo(() => {
    const m = new Map<string, { ref: string; nome: string; preco: number | null; cores: Map<string, { cor: string | null; hex: string | null; itens: Peca[] }> }>();
    for (const p of achadas) {
      const g = m.get(p.produto_id) ?? { ref: p.referencia, nome: p.nome, preco: p.preco, cores: new Map() };
      const c = g.cores.get(p.cor ?? "") ?? { cor: p.cor, hex: p.hex, itens: [] };
      c.itens.push(p); g.cores.set(p.cor ?? "", c); m.set(p.produto_id, g);
    }
    return [...m.entries()];
  }, [achadas]);

  async function enter(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const t = busca.trim();
    if (!t) return;
    const r = await buscarPecas(t);
    const exata = r.filter((p) => p.variante_id && r.length === 1);
    if (exata.length === 1) { onEscolher(exata[0]); setBusca(""); setAchadas([]); campo.current?.focus(); }
    else setAchadas(r);
  }

  return (
    <div className="pdv-busca">
      <div className="busca pdv-busca-campo">
        <Icone nome="busca" />
        <input ref={campo} value={busca} onChange={(e) => setBusca(e.target.value)} onKeyDown={enter} autoFocus
          placeholder={troca ? "Peça que a cliente está devolvendo" : "Código de barras, referência ou nome"} aria-label="Buscar peça" enterKeyHint="search" />
        {carregando && <span className="mini">…</span>}
      </div>
      {busca.trim().length >= 2 && !carregando && !produtos.length && <p className="mini pdv-nada">Nenhuma peça com “{busca.trim()}”.</p>}
      {produtos.length > 0 && (
        <ul className="pdv-achados">
          {produtos.map(([id, g]) => (
            <li key={id}>
              <div className="pdv-achado-topo"><strong>{g.ref} · {g.nome}</strong><span>{reais(g.preco)}</span></div>
              {[...g.cores.values()].map((c) => (
                <div key={c.cor ?? ""} className="pdv-cor">
                  <span className="pdv-cor-nome"><i className="amostra" style={{ background: c.hex ?? "#fff" }} />{c.cor ?? "Sem cor"}</span>
                  <div className="pdv-tams">
                    {c.itens.map((p) => (
                      <button key={p.variante_id} type="button" className={`pdv-tam${p.saldo <= 0 ? " zerado" : ""}`} onClick={() => onEscolher(p)}
                        title={`${p.saldo} na loja`}>
                        <b>{p.tamanho}</b><small>{p.saldo > 0 ? p.saldo : "0"}</small>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function BuscaCliente({ onEscolher, avulso, setAvulso }: { onEscolher: (c: ClienteCaixa) => void; avulso: string; setAvulso: (s: string) => void }) {
  const [achados, setAchados] = useState<ClienteCaixa[]>([]);
  useEffect(() => {
    const t = avulso.trim();
    if (t.length < 2) { setAchados([]); return; }
    const id = setTimeout(async () => setAchados(await buscarClientes(t)), 300);
    return () => clearTimeout(id);
  }, [avulso]);
  return (
    <div className="pdv-busca">
      <div className="busca pdv-busca-campo">
        <Icone nome="clientes" />
        <input value={avulso} onChange={(e) => setAvulso(e.target.value)} placeholder="Nome, CPF ou telefone" aria-label="Cliente" />
      </div>
      {achados.length > 0 && (
        <ul className="pdv-clientes">
          {achados.map((c) => (
            <li key={c.id}><button type="button" onClick={() => { onEscolher(c); setAvulso(""); }}><strong>{c.nome}</strong><span className="mini">{c.telefone ?? c.cpf ?? ""}</span></button></li>
          ))}
        </ul>
      )}
      {avulso.trim().length >= 2 && !achados.length && <p className="mini pdv-nada">Sem cadastro com esse nome: a venda fica com o nome digitado.</p>}
    </div>
  );
}

function Pagamentos({ falta, pagamentos, setPagamentos }: { falta: number; pagamentos: PagamentoVenda[]; setPagamentos: (p: PagamentoVenda[]) => void }) {
  const [forma, setForma] = useState<Forma | "">("");
  const [maquina, setMaquina] = useState<Maquina | "">("");
  const [parcelas, setParcelas] = useState(1);
  const [valor, setValor] = useState("");
  const def = FORMAS.find((f) => f.id === forma);
  const sugestao = forma === "credito" ? maquinaMaisBarata(parcelas) : null;

  useEffect(() => { setValor(falta > 0 ? fmt(falta) : ""); }, [falta, pagamentos.length]);

  function escolher(f: Forma) {
    setForma(f); setParcelas(1);
    const d = FORMAS.find((x) => x.id === f);
    setMaquina(f === "credito" ? maquinaMaisBarata(1).maquina : (d?.maquinas?.[0] ?? ""));
  }
  function incluir() {
    const v = r2(lerNumero(valor));
    if (!forma || v <= 0) return;
    setPagamentos([...pagamentos, { forma, maquina: def?.maquinas ? maquina || null : null, parcelas: def?.parcelas ? parcelas : 1, valor: v }]);
    setForma(""); setMaquina(""); setParcelas(1);
  }

  return (
    <div className="pdv-pag">
      {pagamentos.length > 0 && (
        <ul className="pdv-pags">
          {pagamentos.map((p, i) => (
            <li key={i}><span>{rotuloPagamento(p)}</span><strong>{reais(p.valor)}</strong>
              <button type="button" className="icone-botao" aria-label="Tirar pagamento" onClick={() => setPagamentos(pagamentos.filter((_, k) => k !== i))}><Icone nome="fechar" /></button></li>
          ))}
        </ul>
      )}
      {falta > 0 && (
        <>
          <p className="rotulo-campo">{pagamentos.length ? `Falta ${reais(falta)}: como paga o resto?` : "Forma de pagamento"}</p>
          <div className="chips pdv-chips">
            {FORMAS.map((f) => <button key={f.id} type="button" className={`chip${forma === f.id ? " marcada" : ""}`} onClick={() => escolher(f.id)}>{f.nome}</button>)}
          </div>
          {forma && (
            <div className="pdv-pag-detalhe">
              {def?.parcelas && (
                <div className="campo">
                  <label htmlFor="pdv-parc">Parcelas</label>
                  <select id="pdv-parc" value={parcelas} onChange={(e) => { const n = Number(e.target.value); setParcelas(n); if (forma === "credito") setMaquina(maquinaMaisBarata(n).maquina); }}>
                    {Array.from({ length: def.parcelas }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n === 1 ? "À vista" : `${n}x`}{n > 1 && lerNumero(valor) > 0 ? ` de ${reais(r2(lerNumero(valor) / n))}` : ""}</option>)}
                  </select>
                </div>
              )}
              {def?.maquinas && (
                <div className="campo">
                  <span className="rotulo">Máquina</span>
                  <div className="chips" style={{ marginTop: 0 }}>
                    {def.maquinas.map((m) => <button key={m} type="button" className={`chip${maquina === m ? " marcada" : ""}`} onClick={() => setMaquina(m)}>{MAQUINAS[m]}</button>)}
                  </div>
                  {sugestao && <span className="ajuda">Mais barata em {parcelas === 1 ? "crédito à vista" : `${parcelas}x`}: {MAQUINAS[sugestao.maquina]} ({sugestao.taxa.toLocaleString("pt-BR")}% com antecipação)</span>}
                </div>
              )}
              <div className="campo">
                <label htmlFor="pdv-valor">Valor</label>
                <div className="pdv-desc-campo">
                  <input id="pdv-valor" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); incluir(); } }} />
                  <button type="button" className="botao" onClick={incluir} disabled={!(lerNumero(valor) > 0) || (!!def?.maquinas && !maquina)}>Incluir</button>
                </div>
                {forma === "dinheiro" && <span className="ajuda">Digite o que a cliente entregou: o troco aparece embaixo.</span>}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
