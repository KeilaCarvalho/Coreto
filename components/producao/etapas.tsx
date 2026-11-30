"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icone } from "@/components/icone";
import type { Coluna } from "@/components/producao/quadro";

export const CORES_ETAPA = ["#0ea5a4", "#2563eb", "#7c3aed", "#db2777", "#d97706", "#dc2626", "#16a34a", "#0891b2", "#64748b", "#111827"];

export type Ordenacao = "numero" | "prazo" | "modelo" | "antigas";

/** Menu "⋯" de uma etapa — as ações da lista do Trello. */
export function MenuEtapa({ coluna, colunas, total, podeCriar, podeEditar, podeArquivar, recolhida, aoAdicionar, aoRenomear, aoCor, aoDeslocar, aoOrdenar, aoMoverTodas, aoArquivarTodas, aoFinal, aoRecolher, aoExcluir }: {
  coluna: Coluna; colunas: Coluna[]; total: number; podeCriar: boolean; podeEditar: boolean; podeArquivar: boolean; recolhida: boolean;
  aoAdicionar: () => void; aoRenomear: () => void; aoCor: (cor: string) => void; aoDeslocar: (dir: -1 | 1) => void;
  aoOrdenar: (o: Ordenacao) => void; aoMoverTodas: (para: string) => void; aoArquivarTodas: () => void; aoFinal: (v: boolean) => void;
  aoRecolher: () => void; aoExcluir: () => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [tela, setTela] = useState<"menu" | "mover" | "cor" | "ordenar" | "arquivar" | "excluir">("menu");
  const caixa = useRef<HTMLDivElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  // O menu flutua por cima de tudo (position: fixed), para não ser cortado pela rolagem do quadro.
  const [pos, setPos] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
  const posicionar = () => {
    const r = botao.current?.getBoundingClientRect();
    if (!r) return;
    const largura = 290, margem = 12;
    const left = Math.max(margem, Math.min(r.left - 8, window.innerWidth - largura - margem));
    let top = r.bottom + 6;
    const desejado = Math.min(520, window.innerHeight * 0.7);
    if (window.innerHeight - top - margem < Math.min(desejado, 320)) top = Math.max(margem, window.innerHeight - margem - desejado);
    setPos({ left, top, maxHeight: Math.max(200, Math.min(desejado, window.innerHeight - top - margem)) });
  };
  const i = colunas.findIndex((c) => c.id === coluna.id);

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: PointerEvent) => { const t = e.target as Node; if (!caixa.current?.contains(t) && !pop.current?.contains(t)) setAberto(false); };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") setAberto(false); };
    const fecha = () => setAberto(false);
    const rolou = (e: Event) => { if (!pop.current?.contains(e.target as Node)) fecha(); };
    window.addEventListener("pointerdown", fora);
    window.addEventListener("keydown", tecla);
    window.addEventListener("resize", fecha);
    window.addEventListener("scroll", rolou, true);
    return () => {
      window.removeEventListener("pointerdown", fora); window.removeEventListener("keydown", tecla);
      window.removeEventListener("resize", fecha); window.removeEventListener("scroll", rolou, true);
    };
  }, [aberto]);

  const fazer = (f: () => void) => () => { f(); setAberto(false); };
  const titulo = { menu: "Ações da etapa", mover: "Mover todas as OPs para…", cor: "Cor da etapa", ordenar: "Ordenar OPs por…", arquivar: "Arquivar todas as OPs?", excluir: "Excluir etapa?" }[tela];

  return (
    <div className="et-menu" ref={caixa}>
      <button type="button" ref={botao} className="et-mais" aria-label={`Ações da etapa ${coluna.nome}`} aria-expanded={aberto}
        onClick={() => { setTela("menu"); if (!aberto) posicionar(); setAberto((v) => !v); }} onPointerDown={(e) => e.stopPropagation()}>
        <span aria-hidden>•••</span>
      </button>
      {aberto && pos && createPortal(
        <div className="et-pop" ref={pop} role="menu" style={pos ? { left: pos.left, top: pos.top, maxHeight: pos.maxHeight } : undefined} onPointerDown={(e) => e.stopPropagation()}>
          <div className="et-pop-topo">
            {tela !== "menu" ? <button type="button" className="icone-botao" onClick={() => setTela("menu")} aria-label="Voltar"><Icone nome="esquerda" tamanho={16} /></button> : <span />}
            <strong>{titulo}</strong>
            <button type="button" className="icone-botao" onClick={() => setAberto(false)} aria-label="Fechar"><Icone nome="fechar" tamanho={16} /></button>
          </div>

          {tela === "menu" && <>
            {podeCriar && <button type="button" role="menuitem" onClick={fazer(aoAdicionar)}>Adicionar OP</button>}
            {podeEditar && <>
              <button type="button" role="menuitem" onClick={fazer(aoRenomear)}>Renomear etapa</button>
              <button type="button" role="menuitem" onClick={() => setTela("cor")}>Mudar a cor<i className="et-bola" style={{ background: coluna.cor ?? "var(--marca)" }} /></button>
              <hr />
              <button type="button" role="menuitem" disabled={i <= 0} onClick={fazer(() => aoDeslocar(-1))}>Mover etapa para a esquerda</button>
              <button type="button" role="menuitem" disabled={i >= colunas.length - 1} onClick={fazer(() => aoDeslocar(1))}>Mover etapa para a direita</button>
              <hr />
              <button type="button" role="menuitem" disabled={total < 2} onClick={() => setTela("ordenar")}>Ordenar OPs por…</button>
              <button type="button" role="menuitem" disabled={!total} onClick={() => setTela("mover")}>Mover todas as OPs desta etapa</button>
            </>}
            {podeArquivar && <button type="button" role="menuitem" disabled={!total} onClick={() => setTela("arquivar")}>Arquivar todas as OPs desta etapa</button>}
            {podeEditar && <>
              <hr />
              <label className="et-marca">
                <input type="checkbox" checked={coluna.final} onChange={(e) => aoFinal(e.target.checked)} />
                <span>Etapa final<small>As OPs aqui não contam como “em produção” nem ficam atrasadas.</small></span>
              </label>
            </>}
            <button type="button" role="menuitem" onClick={fazer(aoRecolher)}>{recolhida ? "Abrir etapa" : "Recolher etapa"}</button>
            {podeEditar && <>
              <hr />
              <button type="button" role="menuitem" className="perigo" onClick={() => setTela("excluir")}>Excluir etapa</button>
            </>}
          </>}

          {tela === "cor" && (
            <div className="et-cores">
              {CORES_ETAPA.map((c) => <button key={c} type="button" aria-label={`Cor ${c}`} aria-pressed={coluna.cor === c} style={{ background: c }} onClick={fazer(() => aoCor(c))} />)}
            </div>
          )}

          {tela === "ordenar" && ([
            ["numero", "Nº da OP (menor primeiro)"], ["prazo", "Prazo (mais perto primeiro)"], ["modelo", "Nome do modelo (A–Z)"], ["antigas", "Há mais tempo na etapa"],
          ] as [Ordenacao, string][]).map(([k, t]) => <button key={k} type="button" role="menuitem" onClick={fazer(() => aoOrdenar(k))}>{t}</button>)}

          {tela === "mover" && colunas.filter((c) => c.id !== coluna.id).map((c) => (
            <button key={c.id} type="button" role="menuitem" onClick={fazer(() => aoMoverTodas(c.id))}><i className="et-bola esq" style={{ background: c.cor ?? "var(--marca)" }} />{c.nome}</button>
          ))}

          {tela === "arquivar" && (
            <div className="et-confirma">
              <p>As {total} OPs saem do quadro, mas não são apagadas.</p>
              <button type="button" className="botao perigo pequeno" onClick={fazer(aoArquivarTodas)}>Arquivar {total} {total === 1 ? "OP" : "OPs"}</button>
            </div>
          )}

          {tela === "excluir" && (
            <div className="et-confirma">
              {total
                ? <p>Essa etapa ainda tem {total} {total === 1 ? "OP" : "OPs"}. Mova ou arquive antes de excluir.</p>
                : <><p>A etapa “{coluna.nome}” sai do quadro. Isso não dá para desfazer.</p>
                  <button type="button" className="botao perigo pequeno" onClick={fazer(aoExcluir)}>Excluir etapa</button></>}
            </div>
          )}
        </div>,
        document.body
      )}
    </div>
  );
}

/** Nome da etapa: vira campo de texto ao clicar (Trello). */
export function NomeEtapa({ coluna, editando, podeEditar, aoEditar, aoSalvar }: {
  coluna: Coluna; editando: boolean; podeEditar: boolean; aoEditar: (v: boolean) => void; aoSalvar: (nome: string) => void;
}) {
  const [valor, setValor] = useState(coluna.nome);
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => { if (editando) { setValor(coluna.nome); requestAnimationFrame(() => campo.current?.select()); } }, [editando, coluna.nome]);
  const terminar = () => { const v = valor.trim(); if (v && v !== coluna.nome) aoSalvar(v); aoEditar(false); };
  if (editando) return (
    <input ref={campo} className="et-nome-campo" value={valor} maxLength={40} aria-label="Nome da etapa"
      onChange={(e) => setValor(e.target.value)} onBlur={terminar} onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => { if (e.key === "Enter") terminar(); if (e.key === "Escape") aoEditar(false); }} />
  );
  return (
    <span className="et-nome">
      <i style={{ background: coluna.cor ?? "var(--marca)" }} />
      {podeEditar
        ? <button type="button" className="et-nome-botao" onClick={() => aoEditar(true)} onPointerDown={(e) => e.stopPropagation()} title="Clique para renomear">{coluna.nome}</button>
        : coluna.nome}
    </span>
  );
}

/** "+ Adicionar etapa" no fim do quadro. */
export function NovaEtapa({ aoCriar, abertoInicial = false }: { aoCriar: (nome: string) => void; abertoInicial?: boolean }) {
  const [aberto, setAberto] = useState(abertoInicial);
  useEffect(() => { if (abertoInicial) setAberto(true); }, [abertoInicial]);
  const [nome, setNome] = useState("");
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => { if (aberto) campo.current?.focus(); }, [aberto]);
  if (!aberto) return <button type="button" className="et-nova" onClick={() => setAberto(true)}><Icone nome="mais" />Adicionar etapa</button>;
  const criar = () => { if (!nome.trim()) return; aoCriar(nome.trim()); setNome(""); campo.current?.focus(); };
  return (
    <form className="et-nova-form" onSubmit={(e) => { e.preventDefault(); criar(); }}>
      <input ref={campo} value={nome} maxLength={40} onChange={(e) => setNome(e.target.value)} placeholder="Nome da etapa" aria-label="Nome da etapa"
        onKeyDown={(e) => { if (e.key === "Escape") { setAberto(false); setNome(""); } }} />
      <div>
        <button type="submit" className="botao pequeno" disabled={!nome.trim()}>Adicionar etapa</button>
        <button type="button" className="icone-botao" aria-label="Cancelar" onClick={() => { setAberto(false); setNome(""); }}><Icone nome="fechar" /></button>
      </div>
    </form>
  );
}
