"use client";

import { useState } from "react";
import { Icone } from "@/components/icone";
import { num } from "@/components/ficha-custo";
import { lerNotaFiscal } from "@/app/(sistema)/produto/insumos/acoes";

export type InsumoSalvo = { nome: string; tipo: "tecido" | "aviamento" | "outro"; unidade: string; ultimo_preco: number | null; ultimo_preco_em: string | null; ultimo_fornecedor?: string | null; gramatura?: number | null; metros_por_kg?: number | null };
type Linha = { nome: string; tipo: InsumoSalvo["tipo"]; unidade: string; quantidade: string; valor: string; metros: string };
const emKg = (u: string) => /^kg/i.test(u.trim());

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBR = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "");
const nova = (): Linha => ({ nome: "", tipo: "tecido", unidade: "m", quantidade: "", valor: "", metros: "" });

export type NotaInicial = {
  sem_nota: boolean; numero: string; fornecedor: string; data: string; observacao: string; temArquivo: boolean;
  itens: { nome: string; tipo: InsumoSalvo["tipo"]; unidade: string; quantidade: number; valor_unitario: number; metros?: number | null }[];
};
const campo = (n: number) => String(n).replace(".", ",");

/** Campos da nota de compra: cabeçalho e itens. Vai para o servidor em JSON no campo "nota". Com "inicial", edita uma nota lançada. */
export function CamposNota({ insumos, hoje, inicial }: { insumos: InsumoSalvo[]; hoje: string; inicial?: NotaInicial }) {
  const [semNota, setSemNota] = useState(inicial?.sem_nota ?? false);
  const [arquivo, setArquivo] = useState<string | null>(null);
  const [numero, setNumero] = useState(inicial?.numero ?? "");
  const [fornecedor, setFornecedor] = useState(inicial?.fornecedor ?? "");
  const [data, setData] = useState(inicial?.data ?? hoje);
  const [observacao, setObservacao] = useState(inicial?.observacao ?? "");
  const [linhas, setLinhas] = useState<Linha[]>(inicial?.itens.length
    ? inicial.itens.map((i) => ({ nome: i.nome, tipo: i.tipo, unidade: i.unidade, quantidade: inicial.sem_nota && i.quantidade === 1 ? "" : campo(i.quantidade), valor: campo(i.valor_unitario), metros: i.metros ? campo(i.metros) : "" }))
    : [nova()]);
  const [leitura, setLeitura] = useState<{ tipo: "lendo" | "ok" | "erro"; texto: string } | null>(null);
  const escolherArquivo = async (f: File | undefined) => {
    setArquivo(f?.name ?? null);
    setLeitura(null);
    if (!f || !(/pdf/i.test(f.type) || /\.pdf$/i.test(f.name))) return;
    setLeitura({ tipo: "lendo", texto: "Lendo a nota…" });
    const fd = new FormData();
    fd.append("arquivo", f);
    try {
      const r = await lerNotaFiscal(fd);
      if (!r.ok) { setLeitura({ tipo: "erro", texto: r.erro }); return; }
      const n = r.nota;
      if (n.fornecedor) setFornecedor((v) => v || n.fornecedor);
      if (n.numero) setNumero((v) => v || n.numero);
      if (n.data && n.data <= hoje) setData(n.data);
      setLinhas(n.itens.map((i) => {
        const s = achar(i.nome);
        return { nome: s?.nome ?? i.nome, tipo: s?.tipo ?? i.tipo, unidade: s?.unidade ?? i.unidade, quantidade: campo(i.quantidade), valor: campo(i.valor_unitario), metros: "" };
      }));
      const soma = n.itens.reduce((t, i) => t + i.total, 0);
      const bate = Math.abs(soma - n.total) < 0.05;
      setLeitura({ tipo: bate ? "ok" : "erro", texto: `Li ${n.itens.length} ${n.itens.length === 1 ? "item" : "itens"} da nota (${brl(soma)}).${bate ? "" : ` A nota diz ${brl(n.total)}: confira se faltou algum.`} Confira os tipos antes de salvar.` });
    } catch {
      setLeitura({ tipo: "erro", texto: "Não consegui ler o PDF agora. Preencha à mão." });
    }
  };
  const achar = (nome: string) => insumos.find((i) => i.nome.trim().toLowerCase() === nome.trim().toLowerCase());

  const mudar = (k: number, campo: keyof Linha, valor: string) => setLinhas((ls) => ls.map((l, j) => {
    if (j !== k) return l;
    const nl = { ...l, [campo]: valor };
    if (campo === "nome") {
      const s = achar(valor);
      if (s) { nl.tipo = s.tipo; nl.unidade = s.unidade; }
    }
    if (campo === "tipo" && !achar(l.nome)) nl.unidade = valor === "tecido" ? "m" : "un";
    return nl;
  }));
  const total = linhas.reduce((t, l) => t + num(l.quantidade) * num(l.valor), 0);
  const pacote = JSON.stringify({
    sem_nota: semNota, numero: semNota ? "" : numero, fornecedor, data, observacao,
    itens: linhas.filter((l) => l.nome.trim()).map((l) => ({ nome: l.nome.trim(), tipo: l.tipo, unidade: l.unidade.trim(), quantidade: num(l.quantidade) || (semNota ? 1 : 0), valor_unitario: num(l.valor), metros: emKg(l.unidade) && num(l.metros) > 0 ? num(l.metros) : null })),
  });

  return (
    <>
      <input type="hidden" name="nota" value={pacote} />
      <datalist id="insumos-salvos">{insumos.map((i) => <option key={i.nome} value={i.nome} />)}</datalist>

      <div className="escolha-liberar" role="radiogroup" aria-label="Tipo de lançamento">
        <button type="button" role="radio" aria-checked={!semNota} className={!semNota ? "marcada" : ""} onClick={() => setSemNota(false)}><b>Tenho a nota</b>Nota fiscal ou notinha da compra. Dá para anexar o PDF ou tirar foto.</button>
        <button type="button" role="radio" aria-checked={semNota} className={semNota ? "marcada" : ""} onClick={() => setSemNota(true)}><b>Sem nota</b>Compra antiga: lance só o item e o preço que você sabe.</button>
      </div>

      <div className="bloco-janela">
        <h3>{semNota ? "Da compra" : "Dados da nota"}</h3>
        <p>{semNota ? "Tudo opcional, menos os itens. Se não lembrar a data certa, coloque uma aproximada." : "Confira na nota fiscal."}</p>
        <div className="campos duas">
          <div className="campo"><label htmlFor="fornecedor">{semNota ? "Onde comprou (opcional)" : "Fornecedor"}</label><input id="fornecedor" value={fornecedor} onChange={(e) => setFornecedor(e.target.value)} placeholder="Ex.: Tecidos Goiás" required={!semNota} /></div>
          {!semNota && <div className="campo"><label htmlFor="numero">Número da nota</label><input id="numero" value={numero} onChange={(e) => setNumero(e.target.value)} placeholder="Opcional" /></div>}
          <div className="campo"><label htmlFor="data">{semNota ? "Quando comprou" : "Data da nota"}</label><input id="data" type="date" value={data} max={hoje} onChange={(e) => setData(e.target.value)} required /></div>
          <div className="campo"><label htmlFor="obs">Observação</label><input id="obs" value={observacao} onChange={(e) => setObservacao(e.target.value)} placeholder="Opcional" /></div>
        </div>
        {!semNota && (
          <label className="anexo-nota">
            <input type="file" name="arquivo" accept="application/pdf,image/*" onChange={(e) => escolherArquivo(e.target.files?.[0])} />
            <Icone nome="arquivo" />
            <span><b>{arquivo ?? (inicial?.temArquivo ? "Trocar o PDF ou a foto da nota" : "Anexar PDF ou foto da nota")}</b><small>{arquivo ? "Toque para trocar" : inicial?.temArquivo ? "O arquivo atual continua se você não trocar" : "No celular, dá para tirar a foto na hora"}</small></span>
          </label>
        )}
        {!semNota && leitura && <p className={`nota-leitura ${leitura.tipo}`} role="status">{leitura.texto}</p>}
      </div>

      <div className="bloco-janela">
        <h3>{semNota ? "Itens e preços" : "Itens da nota"}</h3>
        <p>{semNota ? "Coloque o preço por metro ou por unidade. A quantidade pode ficar em branco." : "Comece a digitar: o que já foi comprado antes aparece na lista, com o último preço pago."}</p>
        <div className={`nota-linha cab${semNota ? " sem-qtd" : ""}`}><span>Item</span><span>Tipo</span><span>Qtd.</span><span>Unid.</span><span>{semNota ? "Preço (R$)" : "Valor unit. (R$)"}</span><span>Total</span><i /></div>
        {linhas.map((l, k) => {
          const salvo = achar(l.nome);
          return (
            <div key={k} className="nota-item">
              <div className={`nota-linha${semNota ? " sem-qtd" : ""}`}>
                <input className="fx-in" list="insumos-salvos" value={l.nome} onChange={(e) => mudar(k, "nome", e.target.value)} placeholder="Ex.: Tule preto, zíper invisível 40cm" aria-label="Item" />
                <select className="fx-in" value={l.tipo} onChange={(e) => mudar(k, "tipo", e.target.value)} aria-label="Tipo">
                  <option value="tecido">Tecido</option><option value="aviamento">Aviamento</option><option value="outro">Outro</option>
                </select>
                <input className="fx-in valor" inputMode="decimal" value={l.quantidade} onChange={(e) => mudar(k, "quantidade", e.target.value)} placeholder="0" aria-label="Quantidade" />
                <input className="fx-in" value={l.unidade} onChange={(e) => mudar(k, "unidade", e.target.value)} aria-label="Unidade" />
                <input className="fx-in valor" inputMode="decimal" value={l.valor} onChange={(e) => mudar(k, "valor", e.target.value)} placeholder="0,00" aria-label="Valor unitário" />
                <b className="ficha-total">{brl(num(l.quantidade) * num(l.valor))}</b>
                <button type="button" className="fx-tirar" onClick={() => setLinhas((ls) => ls.length > 1 ? ls.filter((_, j) => j !== k) : [nova()])} aria-label="Tirar item"><Icone nome="fechar" tamanho={16} /></button>
              </div>
              {emKg(l.unidade) && (
                <div className="nota-metros">
                  <label>Metros na nota<input className="fx-in valor" inputMode="decimal" value={l.metros} onChange={(e) => mudar(k, "metros", e.target.value)} placeholder="Ex.: 32,5" aria-label={`Metros de ${l.nome || "tecido"} na nota`} /></label>
                  {num(l.metros) > 0 && num(l.quantidade) > 0
                    ? <small className="nota-dica">Rende {(num(l.metros) / num(l.quantidade)).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} m por kg · sai a <b>{brl((num(l.quantidade) * num(l.valor)) / num(l.metros))} por metro</b></small>
                    : <small className="nota-dica">Comprado por kg: coloque os metros que vêm na nota para a precificação calcular por metro.</small>}
                </div>
              )}
              {salvo?.ultimo_preco != null && (
                <small className="nota-dica">Última compra: {brl(Number(salvo.ultimo_preco))} por {salvo.unidade} em {dataBR(salvo.ultimo_preco_em)}
                  {num(l.valor) > 0 && Number(salvo.ultimo_preco) > 0 && num(l.valor) !== Number(salvo.ultimo_preco) && (
                    <b className={num(l.valor) > Number(salvo.ultimo_preco) ? "desce" : "sobe"}> · {num(l.valor) > Number(salvo.ultimo_preco) ? "subiu" : "caiu"} {Math.abs(Math.round((num(l.valor) / Number(salvo.ultimo_preco) - 1) * 100))}%</b>
                  )}
                </small>
              )}
            </div>
          );
        })}
        <button type="button" className="botao leve pequeno" style={{ marginTop: 6 }} onClick={() => setLinhas((ls) => [...ls, nova()])}><Icone nome="mais" />Adicionar item</button>
        {!semNota && <div className="fx-subtotal"><span>Total da nota</span><span>{brl(total)}</span></div>}
      </div>
    </>
  );
}
