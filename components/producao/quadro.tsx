"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Icone } from "@/components/icone";
import { arquivarOp, arquivarTodasOps, criarColuna, dividirOp, editarColuna, excluirColuna, marcarPronta, moverOp, moverTodasOps, ordenarColunas, ordenarOps, salvarOp } from "@/app/(sistema)/producao/quadro/acoes";
import { CORES_ETAPA, MenuEtapa, NomeEtapa, NovaEtapa, type Ordenacao } from "@/components/producao/etapas";
import { VistaCalendario, VistaCronograma, VistaPainel, VistaTabela } from "@/components/producao/vistas";
import { GradeOp, totalGradeOp, type LinhaGradeOp } from "@/components/producao/grade-op";
import { ETIQUETAS, corEtiqueta, dataCurta, haQuanto, hojeISO } from "@/components/producao/comum";

export type Coluna = { id: string; nome: string; ordem: number; cor: string | null; final: boolean };
export type Op = {
  id: string; numero: number | null; titulo: string; tecido: string | null; faccao: string | null; quantidade: number | null;
  prazo: string | null; etiqueta: string | null; observacao: string | null; coluna_id: string; ordem: number; movido_em: string; criado_em: string;
  data_corte: string | null; cortador: string | null; composicao: string | null; matriz: string | null;
  tamanhos: string[]; grade: LinhaGradeOp[]; entrega: LinhaGradeOp[] | null; pronta_em: string | null; conferida_em: string | null;
  entregue?: LinhaGradeOp[] | null;
  valor_unitario?: number | null;
  parte?: number | null;
  op_mae_id?: string | null;
};
export type Pendencia = { id: string; op_id: string | null; modelo: string; cor: string; tamanho: string; quantidade: number; criado_em: string; numero: number | null };

const numOp = (o: Pick<Op, "numero" | "parte">) => (o.numero != null ? `OP ${o.numero}${o.parte ? `.${o.parte}` : ""}` : null);
const nomeOp = (o: Pick<Op, "numero" | "titulo" | "parte">) => (o.numero != null ? `${numOp(o)} · ${o.titulo}` : o.titulo);

type Rascunho = Omit<Op, "id" | "ordem" | "movido_em" | "criado_em"> & { id?: string };

type Vista = "quadro" | "tabela" | "calendario" | "cronograma" | "painel" | "pendencias";
const VISTAS: { id: Vista; nome: string; icone: "quadro" | "ficha" | "calendario" | "relogio" | "diagonal" | "alerta" }[] = [
  { id: "quadro", nome: "Quadro", icone: "quadro" },
  { id: "tabela", nome: "Tabela", icone: "ficha" },
  { id: "calendario", nome: "Calendário", icone: "calendario" },
  { id: "cronograma", nome: "Cronograma", icone: "relogio" },
  { id: "painel", nome: "Painel", icone: "diagonal" },
];
/** O que ainda falta entregar do corte (grade − o que já foi conferido nas entregas picadas). */
function restante(grade: LinhaGradeOp[], entregue: LinhaGradeOp[] | null | undefined): LinhaGradeOp[] {
  const ja = new Map((entregue ?? []).map((l) => [l.cor.trim().toLowerCase(), l.q]));
  return grade.map((l) => {
    const q = ja.get(l.cor.trim().toLowerCase()) ?? {};
    return { cor: l.cor, q: Object.fromEntries(Object.entries(l.q).map(([t, v]) => [t, Math.max(0, (Number(v) || 0) - (Number(q[t]) || 0))]).filter(([, v]) => Number(v) > 0)) };
  }).filter((l) => Object.keys(l.q).length);
}

const FALHOU = "Não salvou: o sistema foi atualizado enquanto a página estava aberta. Recarregue a página e tente de novo.";
const lerLocal = (k: string) => { try { return window.localStorage.getItem(k); } catch { return null; } };
const gravarLocal = (k: string, v: string) => { try { window.localStorage.setItem(k, v); } catch { /* sem armazenamento */ } };

export function Quadro({ colunas: colunasIniciais, ops: inicial, pendencias, podeCriar, podeEditar, podeArquivar }: {
  colunas: Coluna[]; ops: Op[]; pendencias: Pendencia[]; podeCriar: boolean; podeEditar: boolean; podeArquivar: boolean;
}) {
  const [vista, setVistaEstado] = useState<Vista>("quadro");
  useEffect(() => { const v = lerLocal("coreto-quadro-vista") as Vista | null; if (v && (VISTAS.some((x) => x.id === v) || v === "pendencias")) setVistaEstado(v); }, []);
  const setVista = (v: Vista) => { setVistaEstado(v); gravarLocal("coreto-quadro-vista", v); };
  const [colunas, setColunas] = useState(colunasIniciais);
  useEffect(() => setColunas(colunasIniciais), [colunasIniciais]);
  const [recolhidas, setRecolhidas] = useState<Set<string>>(new Set());
  useEffect(() => { try { setRecolhidas(new Set(JSON.parse(lerLocal("coreto-quadro-recolhidas") ?? "[]"))); } catch { /* ignora */ } }, []);
  const alternarRecolhida = (id: string) => setRecolhidas((r) => { const n = new Set(r); if (n.has(id)) n.delete(id); else n.add(id); gravarLocal("coreto-quadro-recolhidas", JSON.stringify([...n])); return n; });
  const [renomeando, setRenomeando] = useState<string | null>(null);
  const [arrastaEtapa, setArrastaEtapa] = useState<{ id: string; para: number } | null>(null);
  const [ops, setOps] = useState(inicial);
  useEffect(() => setOps(inicial), [inicial]);
  const [busca, setBusca] = useState("");
  const [colunaCel, setColunaCel] = useState(colunas[0]?.id ?? "");
  const [aberto, setAberto] = useState<Rascunho | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  // OP que não chegou a salvar (o sistema foi atualizado com a página aberta): reabre para salvar de novo.
  useEffect(() => {
    const p = lerLocal("coreto-op-pendente");
    if (!p) return;
    try { window.localStorage.removeItem("coreto-op-pendente"); } catch { /* ignora */ }
    try { setAberto(JSON.parse(p)); setErro("Essa OP não tinha salvado. Confira e toque em Salvar de novo."); } catch { /* ignora */ }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [aviso, setAviso] = useState<string | null>(null);
  useEffect(() => { if (!aviso) return; const t = window.setTimeout(() => setAviso(null), 2600); return () => window.clearTimeout(t); }, [aviso]);
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [alvo, setAlvo] = useState<{ coluna: string; antes: string | null } | null>(null);
  const [, iniciar] = useTransition();

  const termo = busca.trim().toLowerCase();
  const porColuna = useMemo(() => {
    const m = new Map<string, Op[]>(colunas.map((c) => [c.id, []]));
    for (const o of [...ops].sort((a, b) => a.ordem - b.ordem)) {
      if (termo && !`${o.numero ?? ""} ${o.titulo} ${o.tecido ?? ""} ${o.faccao ?? ""}`.toLowerCase().includes(termo)) continue;
      m.get(o.coluna_id)?.push(o);
    }
    return m;
  }, [ops, colunas, termo]);
  const visiveis = useMemo(() => (termo ? ops.filter((o) => `${o.numero ?? ""} ${o.titulo} ${o.tecido ?? ""} ${o.faccao ?? ""}`.toLowerCase().includes(termo)) : ops), [ops, termo]);
  const proximoNumero = Math.max(0, ...ops.map((o) => o.numero ?? 0)) + 1;

  function mover(id: string, coluna: string, antes: string | null) {
    const lista = ops.filter((o) => o.coluna_id === coluna && o.id !== id).sort((a, b) => a.ordem - b.ordem);
    const i = antes ? lista.findIndex((o) => o.id === antes) : lista.length;
    const anterior = i > 0 ? lista[i - 1].ordem : (lista[0]?.ordem ?? 1000) - 1000;
    const seguinte = i >= 0 && i < lista.length ? lista[i].ordem : anterior + 2000;
    const ordem = (anterior + seguinte) / 2;
    const atual = ops.find((o) => o.id === id);
    if (!atual || (atual.coluna_id === coluna && atual.ordem === ordem)) return;
    const antesDeMover = ops;
    setOps((l) => l.map((o) => (o.id === id ? { ...o, coluna_id: coluna, ordem, movido_em: o.coluna_id !== coluna ? new Date().toISOString() : o.movido_em } : o)));
    iniciar(async () => {
      const r = await moverOp(id, coluna, ordem).catch(() => ({ ok: false as const, erro: FALHOU }));
      if (!r.ok) { setOps(antesDeMover); setErro(r.erro); }
    });
  }

  // ——— Etapas (como as listas do Trello) ———
  function salvarEtapas(novas: Coluna[], pedido: Promise<{ ok: boolean; erro?: string }>, aviso?: string) {
    const antes = colunas;
    setColunas(novas);
    if (aviso) setAviso(aviso);
    pedido.then((r) => { if (!r.ok) { setColunas(antes); setErro(r.erro ?? "Não deu para salvar."); } }).catch(() => { setColunas(antes); setErro(FALHOU); });
  }
  const mudarEtapa = (id: string, dados: Partial<Pick<Coluna, "nome" | "cor" | "final">>) =>
    salvarEtapas(colunas.map((c) => (c.id === id ? { ...c, ...dados } : c)), editarColuna(id, dados));
  function reordenarEtapas(ids: string[]) {
    const novas = ids.map((id, i) => ({ ...colunas.find((c) => c.id === id)!, ordem: i + 1 }));
    salvarEtapas(novas, ordenarColunas(ids));
  }
  function deslocarEtapa(id: string, dir: -1 | 1) {
    const ids = colunas.map((c) => c.id);
    const i = ids.indexOf(id), j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    reordenarEtapas(ids);
  }
  function criarEtapa(nome: string) {
    const cor = CORES_ETAPA[colunas.length % CORES_ETAPA.length];
    const temp: Coluna = { id: `nova-${Date.now()}`, nome, cor, ordem: colunas.length + 1, final: false };
    const antes = colunas;
    setColunas([...colunas, temp]);
    if (colunaCel === "__nova") setColunaCel(temp.id);
    setAviso("Etapa criada");
    criarColuna(nome, cor).then((r) => {
      if (!r.ok) { setColunas(antes); setErro(r.erro); return; }
      setColunas((l) => l.map((c) => (c.id === temp.id ? { ...c, id: r.id! } : c)));
      setColunaCel((x) => (x === temp.id ? r.id! : x));
    }).catch(() => { setColunas(antes); setErro(FALHOU); });
  }
  function excluirEtapa(id: string) {
    if (colunaCel === id) setColunaCel(colunas.find((c) => c.id !== id)?.id ?? "");
    salvarEtapas(colunas.filter((c) => c.id !== id), excluirColuna(id), "Etapa excluída");
  }
  function ordenarEtapa(id: string, como: Ordenacao) {
    const lista = ops.filter((o) => o.coluna_id === id);
    const chave = (o: Op): string | number => como === "numero" ? (o.numero ?? Number.MAX_SAFE_INTEGER) : como === "prazo" ? (o.prazo ?? "9999") : como === "modelo" ? o.titulo.toLowerCase() : o.movido_em;
    lista.sort((a, b) => { const x = chave(a), y = chave(b); return x < y ? -1 : x > y ? 1 : 0; });
    const novaOrdem = new Map(lista.map((o, i) => [o.id, (i + 1) * 1000]));
    const antes = ops;
    setOps((l) => l.map((o) => (novaOrdem.has(o.id) ? { ...o, ordem: novaOrdem.get(o.id)! } : o)));
    ordenarOps(lista.map((o) => o.id)).then((r) => { if (!r.ok) { setOps(antes); setErro(r.erro); } }).catch(() => { setOps(antes); setErro(FALHOU); });
  }
  function moverTodas(de: string, para: string) {
    const antes = ops;
    const base = Math.max(0, ...ops.filter((o) => o.coluna_id === para).map((o) => o.ordem));
    const agora = new Date().toISOString();
    let n = 0;
    setOps((l) => [...l].sort((a, b) => a.ordem - b.ordem).map((o) => (o.coluna_id === de ? { ...o, coluna_id: para, ordem: base + 1000 * ++n, movido_em: agora } : o)));
    setAviso(`OPs movidas para ${colunas.find((c) => c.id === para)?.nome ?? para}`);
    moverTodasOps(de, para).then((r) => { if (!r.ok) { setOps(antes); setErro(r.erro); } }).catch(() => { setOps(antes); setErro(FALHOU); });
  }
  function arquivarTodas(coluna: string) {
    const antes = ops;
    setOps((l) => l.filter((o) => o.coluna_id !== coluna));
    setAviso("OPs arquivadas");
    arquivarTodasOps(coluna).then((r) => { if (!r.ok) { setOps(antes); setErro(r.erro); } }).catch(() => { setOps(antes); setErro(FALHOU); });
  }

  // Arrastar a etapa pelo topo (computador), como as listas do Trello.
  function comecarEtapa(e: React.PointerEvent<HTMLElement>, id: string) {
    if (!podeEditar || e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button, input, select, a")) return;
    const x0 = e.clientX, y0 = e.clientY;
    let ativo = false;
    const toque = e.pointerType !== "mouse";
    let pronto = !toque;
    const bloqueia = (ev: TouchEvent) => { if (ativo) ev.preventDefault(); };
    const segura = toque ? window.setTimeout(() => { pronto = true; ativo = true; document.body.classList.add("qd-arrastando"); setArrastaEtapa({ id, para }); try { navigator.vibrate?.(12); } catch { /* sem vibração */ } }, 320) : 0;
    if (toque) document.addEventListener("touchmove", bloqueia, { passive: false });
    let para = colunas.findIndex((c) => c.id === id);
    const rolagem = (e.currentTarget.closest(".qd-colunas") as HTMLElement | null);
    let rolar = 0;
    const timer = window.setInterval(() => { if (rolar && rolagem) rolagem.scrollLeft += rolar; }, 16);
    const mexe = (ev: PointerEvent) => {
      if (!ativo) {
        if (toque) { if (!pronto && Math.hypot(ev.clientX - x0, ev.clientY - y0) > 10) fim(); return; }
        if (Math.abs(ev.clientX - x0) < 8) return;
        ativo = true; document.body.classList.add("qd-arrastando");
      }
      if (rolagem) { const r = rolagem.getBoundingClientRect(); rolar = ev.clientX > r.right - 60 ? 14 : ev.clientX < r.left + 60 ? -14 : 0; }
      const secoes = [...(rolagem?.querySelectorAll<HTMLElement>("[data-coluna]") ?? [])];
      const k = secoes.findIndex((s) => { const r = s.getBoundingClientRect(); return ev.clientX < r.left + r.width / 2; });
      para = k < 0 ? secoes.length : k;
      setArrastaEtapa({ id, para });
    };
    function fim() {
      window.clearTimeout(segura);
      document.removeEventListener("touchmove", bloqueia);
      window.removeEventListener("pointermove", mexe);
      window.removeEventListener("pointerup", fim);
      window.removeEventListener("pointercancel", fim);
      window.clearInterval(timer);
      document.body.classList.remove("qd-arrastando");
      setArrastaEtapa(null);
      if (!ativo) return;
      const ids = colunas.map((c) => c.id);
      const de = ids.indexOf(id);
      const destino = para > de ? para - 1 : para;
      if (destino === de) return;
      ids.splice(de, 1);
      ids.splice(destino, 0, id);
      reordenarEtapas(ids);
    }
    window.addEventListener("pointermove", mexe);
    window.addEventListener("pointerup", fim);
    window.addEventListener("pointercancel", fim);
  }

  // Arrastar: no computador é direto; no celular, segure o cartão um instante. O cartão segue o dedo/ponteiro e mostra onde vai cair.
  const soltouAgora = useRef(false);
  const fantasma = useRef<HTMLElement | null>(null);
  function comecar(e: React.PointerEvent<HTMLElement>, o: Op) {
    if (!podeEditar || e.button !== 0) return;
    const origem = e.currentTarget;
    const x0 = e.clientX, y0 = e.clientY;
    const caixa = origem.getBoundingClientRect();
    let ativo = false;
    // No celular/tablet: segure o cartão um instante e arraste (rolar a tela continua normal).
    const toque = e.pointerType !== "mouse";
    let pronto = !toque, ultimo = { x: x0, y: y0 };
    const bloqueia = (ev: TouchEvent) => { if (ativo) ev.preventDefault(); };
    const segura = toque ? window.setTimeout(() => { pronto = true; ativar(); posicionar(ultimo.x, ultimo.y); try { navigator.vibrate?.(12); } catch { /* sem vibração */ } }, 320) : 0;
    if (toque) document.addEventListener("touchmove", bloqueia, { passive: false });
    function ativar() {
      ativo = true;
      setArrastando(o.id);
      const f = origem.cloneNode(true) as HTMLElement;
      f.classList.add("qd-fantasma");
      f.style.width = `${caixa.width}px`;
      document.body.appendChild(f);
      fantasma.current = f;
      document.body.classList.add("qd-arrastando");
    }
    function posicionar(x: number, y: number) {
      const f = fantasma.current;
      if (f) f.style.transform = `translate(${x - (x0 - caixa.left)}px, ${y - (y0 - caixa.top)}px) rotate(2deg)`;
    }
    let destino: { coluna: string; antes: string | null } | null = null;
    const rolagem = origem.closest(".qd-colunas") as HTMLElement | null;
    let rolar = 0;
    const timer = window.setInterval(() => { if (rolar && rolagem) rolagem.scrollLeft += rolar; }, 16);
    const mexe = (ev: PointerEvent) => {
      ultimo = { x: ev.clientX, y: ev.clientY };
      if (!ativo) {
        const andou = Math.hypot(ev.clientX - x0, ev.clientY - y0);
        if (toque) { if (!pronto && andou > 10) fim(); return; } // mexeu antes de segurar: é rolagem
        if (andou < 6) return;
        ativar();
      }
      posicionar(ev.clientX, ev.clientY);
      if (rolagem) { const r = rolagem.getBoundingClientRect(); rolar = ev.clientX > r.right - 60 ? 14 : ev.clientX < r.left + 60 ? -14 : 0; }
      const el = document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null;
      const col = el?.closest<HTMLElement>("[data-coluna]");
      if (!col) { destino = null; setAlvo(null); return; }
      const cartoes = [...col.querySelectorAll<HTMLElement>("[data-op]")].filter((c) => c.dataset.op !== o.id);
      const depois = cartoes.find((c) => { const r = c.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; });
      destino = { coluna: col.dataset.coluna!, antes: depois?.dataset.op ?? null };
      setAlvo(destino);
    };
    function fim() {
      window.clearTimeout(segura);
      document.removeEventListener("touchmove", bloqueia);
      window.removeEventListener("pointermove", mexe);
      window.removeEventListener("pointerup", fim);
      window.removeEventListener("pointercancel", fim);
      window.clearInterval(timer);
      fantasma.current?.remove(); fantasma.current = null;
      document.body.classList.remove("qd-arrastando");
      if (ativo) {
        soltouAgora.current = true;
        window.setTimeout(() => { soltouAgora.current = false; }, 50);
        if (destino) mover(o.id, destino.coluna, destino.antes);
      }
      setArrastando(null); setAlvo(null);
    }
    window.addEventListener("pointermove", mexe);
    window.addEventListener("pointerup", fim);
    window.addEventListener("pointercancel", fim);
  }

  function novo(coluna: string) {
    setAberto({ numero: proximoNumero, titulo: "", tecido: null, faccao: null, quantidade: null, prazo: null, etiqueta: null, observacao: null, coluna_id: coluna,
      data_corte: hojeISO(), cortador: null, composicao: null, matriz: null, tamanhos: ["PP", "P", "M", "G"], grade: [{ cor: "", q: {} }], entrega: null, pronta_em: null, conferida_em: null });
  }

  const colunaAtualCel = colunaCel === "__nova" ? undefined : colunas.find((c) => c.id === colunaCel) ?? colunas[0];

  return (
    <div className="qd">
      <header className="qd-topo">
        <div>
          <h1>Quadro de produção</h1>
          <p>{ops.length} {ops.length === 1 ? "ordem" : "ordens"} de produção<span className="so-pc"> · arraste os cartões entre as etapas</span><span className="so-cel"> · toque no cartão para mover</span></p>
        </div>
        <div className="qd-acoes">
          <label className="qd-busca"><Icone nome="busca" /><input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar OP, modelo, tecido…" aria-label="Buscar" /></label>
          {podeCriar && colunas.length > 0 && <button type="button" className="botao" onClick={() => novo(colunas[0].id)}><Icone nome="mais" />Nova OP</button>}
        </div>
      </header>

      {erro && <p className="aviso erro" role="alert" onClick={() => setErro(null)}><Icone nome="alerta" />{erro}</p>}

      <div className="abas qd-vistas" role="tablist">
        {VISTAS.map((v) => (
          <button key={v.id} type="button" role="tab" aria-selected={vista === v.id} className={vista === v.id ? "ativa" : ""} onClick={() => setVista(v.id)}><Icone nome={v.icone} tamanho={15} />{v.nome}</button>
        ))}
        <button type="button" role="tab" aria-selected={vista === "pendencias"} className={vista === "pendencias" ? "ativa" : ""} onClick={() => setVista("pendencias")}>
          Pendências da facção{pendencias.length > 0 && <b className="qd-conta">{pendencias.reduce((t, p) => t + p.quantidade, 0)}</b>}
        </button>
      </div>

      {vista === "pendencias" ? <ListaPendencias pendencias={pendencias} />
      : vista === "tabela" ? <VistaTabela ops={visiveis} colunas={colunas} abrir={(o) => setAberto({ ...o })} podeEditar={podeEditar} mover={(id, c) => { mover(id, c, null); setAviso(`Movida para ${colunas.find((x) => x.id === c)?.nome ?? c}`); }} />
      : vista === "calendario" ? <VistaCalendario ops={visiveis} colunas={colunas} abrir={(o) => setAberto({ ...o })} />
      : vista === "cronograma" ? <VistaCronograma ops={visiveis} colunas={colunas} abrir={(o) => setAberto({ ...o })} />
      : vista === "painel" ? <VistaPainel ops={visiveis} colunas={colunas} />
      : <>

      {/* Celular: uma etapa por vez, escolhida nas abas */}
      <nav className="qd-abas" aria-label="Etapas">
        {colunas.map((c) => (
          <button key={c.id} type="button" aria-pressed={c.id === colunaAtualCel?.id} onClick={() => setColunaCel(c.id)}>
            <i style={{ background: c.cor ?? "var(--marca)" }} />{c.nome}<b>{porColuna.get(c.id)?.length ?? 0}</b>
          </button>
        ))}
        {podeEditar && <button type="button" className="qd-aba-nova" aria-pressed={colunaCel === "__nova"} onClick={() => setColunaCel("__nova")}><Icone nome="mais" tamanho={14} />Etapa</button>}
      </nav>

      <div className="qd-colunas">
        {colunas.map((c, ci) => {
          const lista = porColuna.get(c.id) ?? [];
          const recolhida = recolhidas.has(c.id);
          const menu = (
            <MenuEtapa coluna={c} colunas={colunas} total={ops.filter((o) => o.coluna_id === c.id).length} recolhida={recolhida}
              podeCriar={podeCriar} podeEditar={podeEditar} podeArquivar={podeArquivar}
              aoAdicionar={() => novo(c.id)} aoRenomear={() => setRenomeando(c.id)} aoCor={(cor) => mudarEtapa(c.id, { cor })}
              aoDeslocar={(d) => deslocarEtapa(c.id, d)} aoOrdenar={(o) => ordenarEtapa(c.id, o)} aoMoverTodas={(para) => moverTodas(c.id, para)}
              aoArquivarTodas={() => arquivarTodas(c.id)} aoFinal={(v) => mudarEtapa(c.id, { final: v })} aoRecolher={() => alternarRecolhida(c.id)}
              aoExcluir={() => excluirEtapa(c.id)} />
          );
          const marcaEtapa = arrastaEtapa && arrastaEtapa.para === ci && arrastaEtapa.id !== c.id ? " marca-antes" : "";
          if (recolhida) return (
            <section key={c.id} className={`qd-coluna recolhida${c.id === colunaAtualCel?.id ? " atual" : ""}${arrastaEtapa?.id === c.id ? " movendo" : ""}${marcaEtapa}`} data-coluna={c.id}
              onPointerDown={(e) => comecarEtapa(e, c.id)}>
              <button type="button" className="qd-recolhida" onClick={() => alternarRecolhida(c.id)} title="Abrir etapa">
                <i style={{ background: c.cor ?? "var(--marca)" }} /><span>{c.nome}</span><b>{lista.length}</b>
              </button>
            </section>
          );
          return (
            <section
              key={c.id}
              className={`qd-coluna${c.id === colunaAtualCel?.id ? " atual" : ""}${alvo?.coluna === c.id && arrastando ? " alvo" : ""}${arrastaEtapa?.id === c.id ? " movendo" : ""}${marcaEtapa}`}
              data-coluna={c.id}
            >
              <div className={`qd-coluna-topo${podeEditar ? " arrasta" : ""}`} onPointerDown={(e) => comecarEtapa(e, c.id)}>
                <NomeEtapa coluna={c} podeEditar={podeEditar} editando={renomeando === c.id} aoEditar={(v) => setRenomeando(v ? c.id : null)} aoSalvar={(nome) => mudarEtapa(c.id, { nome })} />
                <span className="qd-topo-dir"><b>{lista.length}</b>{menu}</span>
              </div>
              <div className="qd-lista">
                {lista.map((o) => {
                  const atrasada = o.prazo && !c.final && o.prazo < hojeISO();
                  return (
                    <article
                      key={o.id}
                      className={`qd-cartao${arrastando === o.id ? " arrastando" : ""}${alvo?.antes === o.id ? " antes" : ""}`}
                      data-op={o.id}
                      data-arrasta={podeEditar ? "1" : undefined}
                      onPointerDown={(e) => comecar(e, o)}
                      onClick={() => { if (!soltouAgora.current) setAberto({ ...o }); }}
                      tabIndex={0}
                      onKeyDown={(e) => { if (e.key === "Enter") setAberto({ ...o }); }}
                    >
                      {o.etiqueta && <span className="qd-etiqueta" style={{ background: corEtiqueta(o.etiqueta) }} />}
                      <div className="qd-cartao-num">{numOp(o) ?? "Sem número"}{o.parte ? <em className="qd-parte" title="OP dividida">parte {o.parte}</em> : null}<span>{haQuanto(o.movido_em)}</span></div>
                      <h3>{o.titulo}</h3>
                      <div className="qd-cartao-info">
                        {o.tecido && <span className="qd-chip">{o.tecido}</span>}
                        {(totalGradeOp(o.grade, o.tamanhos) || o.quantidade) ? <span className="qd-chip">{totalGradeOp(o.grade, o.tamanhos) || o.quantidade} pç</span> : null}
                        {!o.conferida_em && totalGradeOp(o.entregue, o.tamanhos) > 0 && <span className="qd-chip pronta" title="Entrega picada: o que já chegou e foi conferido">{totalGradeOp(o.entregue, o.tamanhos)} de {totalGradeOp(o.grade, o.tamanhos)} entregues</span>}
                        {o.conferida_em ? <span className="qd-chip ok"><Icone nome="certo" tamanho={12} />Conferida</span>
                          : o.pronta_em ? <span className="qd-chip pronta"><Icone nome="certo" tamanho={12} />Pronta p/ entregar</span> : null}
                        {o.faccao && <span className="qd-chip leve"><Icone nome="costura" tamanho={12} />{o.faccao}</span>}
                        {o.prazo && <span className={`qd-chip${atrasada ? " atraso" : " leve"}`}><Icone nome="calendario" tamanho={12} />{dataCurta(o.prazo)}</span>}
                        {o.observacao && <span className="qd-chip leve" title="Tem observação"><Icone nome="ficha" tamanho={12} /></span>}
                      </div>
                    </article>
                  );
                })}
                {alvo?.coluna === c.id && alvo.antes === null && arrastando && <div className="qd-marca-fim" />}
                {!lista.length && !arrastando && <p className="qd-vazio">{termo ? "Nada encontrado aqui" : "Nenhuma OP nesta etapa"}</p>}
              </div>
              {podeCriar && <button type="button" className="qd-adicionar" onClick={() => novo(c.id)}><Icone nome="mais" />Adicionar OP</button>}
            </section>
          );
        })}
        {arrastaEtapa && arrastaEtapa.para === colunas.length && <div className="qd-marca-etapa-fim" />}
        {podeEditar && <div className={`qd-coluna-nova${colunaCel === "__nova" ? " atual" : ""}`}><NovaEtapa abertoInicial={colunaCel === "__nova"} aoCriar={(nome) => { criarEtapa(nome); }} /></div>}
      </div>

      </>}

      {aviso && <div className="qd-aviso" role="status"><Icone nome="certo" />{aviso}</div>}

      {aberto && (
        <JanelaOp
          rascunho={aberto}
          colunas={colunas}
          podeEditar={aberto.id ? podeEditar : podeCriar}
          podeMover={podeEditar && !!aberto.id}
          podeArquivar={podeArquivar && !!aberto.id}
          fechar={() => setAberto(null)}
          aoSalvar={(op, pedido) => {
            const antes = ops;
            setOps((l) => (l.some((x) => x.id === op.id) ? l.map((x) => (x.id === op.id ? { ...x, ...op } : x)) : [...l, op]));
            setAviso(antes.some((x) => x.id === op.id) ? "OP salva" : "OP criada");
            pedido.then((res) => {
              if (!res.ok) { setOps(antes); setErro(res.erro); return; }
              if (res.id && res.id !== op.id) setOps((l) => l.map((x) => (x.id === op.id ? { ...x, id: res.id! } : x)));
            }).catch(() => {
              // Não chegou ao servidor (o sistema foi atualizado com a página aberta): guarda e recarrega para salvar de novo.
              gravarLocal("coreto-op-pendente", JSON.stringify({ ...op, id: op.id.startsWith("novo-") ? undefined : op.id }));
              setOps(antes); setErro(FALHOU);
              window.location.reload();
            });
          }}
          aoMover={(id, coluna) => { mover(id, coluna, null); setAberto(null); setAviso(`Movida para ${colunas.find((c) => c.id === coluna)?.nome ?? coluna}`); }}
          aoArquivar={(id) => setOps((l) => l.filter((x) => x.id !== id))}
          aoPronta={(id, entrega) => {
            const antes = ops;
            const final = colunas.find((c) => c.final)?.id;
            setOps((l) => l.map((x) => (x.id === id ? { ...x, entrega, pronta_em: entrega ? new Date().toISOString() : null, ...(entrega && final ? { coluna_id: final, movido_em: new Date().toISOString() } : {}) } : x)));
            setAberto(null);
            setAviso(entrega ? "Avisado: foi para Produção finalizada, esperando a conferência" : "Aviso de pronta desfeito");
            marcarPronta(id, entrega).then((res) => { if (!res.ok) { setOps(antes); setErro(res.erro); } }).catch(() => { setOps(antes); setErro(FALHOU); });
          }}
        />
      )}
    </div>
  );
}

function JanelaOp({ rascunho, colunas, podeEditar, podeMover, podeArquivar, fechar, aoSalvar, aoMover, aoArquivar, aoPronta }: {
  rascunho: Rascunho; colunas: Coluna[]; podeEditar: boolean; podeMover: boolean; podeArquivar: boolean;
  fechar: () => void; aoSalvar: (op: Op, pedido: ReturnType<typeof salvarOp>) => void; aoMover: (id: string, coluna: string) => void; aoArquivar: (id: string) => void;
  aoPronta: (id: string, entrega: LinhaGradeOp[] | null) => void;
}) {
  const [r, setR] = useState(rascunho);
  const [modoPronta, setModoPronta] = useState(false);
  const [modoDividir, setModoDividir] = useState(false);
  const [parteGrade, setParteGrade] = useState<LinhaGradeOp[]>(() => (rascunho.grade ?? []).map((l) => ({ cor: l.cor, q: {} })));
  const [parteFaccao, setParteFaccao] = useState("");
  const [dividindo, setDividindo] = useState(false);
  const [entrega, setEntrega] = useState<LinhaGradeOp[]>(() => (rascunho.entrega ?? restante(rascunho.grade ?? [], rascunho.entregue)).map((l) => ({ cor: l.cor, q: { ...l.q } })));
  const totalCorte = totalGradeOp(r.grade, r.tamanhos);
  const [erro, setErro] = useState<string | null>(null);
  const salvando = false;
  const [confirmar, setConfirmar] = useState(false);
  const primeiro = useRef<HTMLInputElement>(null);
  const novo = !r.id;
  const coluna = colunas.find((c) => c.id === r.coluna_id);

  useEffect(() => {
    if (novo) primeiro.current?.focus();
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") fechar(); };
    window.addEventListener("keydown", tecla);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", tecla); document.body.style.overflow = ""; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const muda = <K extends keyof Rascunho>(k: K, v: Rascunho[K]) => setR((x) => ({ ...x, [k]: v }));
  const texto = (v: string) => (v.trim() ? v : null);

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (!podeEditar) return fechar();
    if (!r.titulo.trim()) { setErro("Escreva o modelo."); return; }
    const grade = r.grade.filter((l) => l.cor.trim() || Object.keys(l.q).length).map((l) => ({ cor: l.cor.trim(), q: l.q }));
    if (grade.some((l) => !l.cor)) { setErro("Escreva o nome da cor em todas as linhas da grade."); return; }
    const dados: Rascunho = { ...r, grade, quantidade: grade.length ? totalGradeOp(grade, r.tamanhos) : r.quantidade };
    // Fecha na hora e mostra o cartão; o servidor confirma por trás (se der erro, aparece o aviso).
    const agora = new Date().toISOString();
    const temp = dados.id ?? `novo-${Date.now()}`;
    const { entrega: _e, pronta_em: _p, conferida_em: _c, ...envio } = dados;
    void _e; void _p; void _c;
    aoSalvar({ ...(dados as Op), id: temp, ordem: (r as Op).ordem ?? Number.MAX_SAFE_INTEGER, movido_em: (r as Op).movido_em ?? agora, criado_em: (r as Op).criado_em ?? agora }, salvarOp(envio));
    fechar();
  }

  return (
    <div className="fx-janela-fundo" onMouseDown={(e) => { if (e.target === e.currentTarget) fechar(); }}>
      <form className="fx-janela qd-janela" role="dialog" aria-modal="true" aria-label={novo ? "Nova OP" : nomeOp(r)} onSubmit={salvar}>
        <div className="fx-janela-topo">
          <div>
            <h2>{novo ? "Nova ordem de produção" : nomeOp(r)}</h2>
            <p><i className="qd-ponto" style={{ background: coluna?.cor ?? "var(--marca)" }} />{coluna?.nome}</p>
          </div>
          <button type="button" className="icone-botao" onClick={fechar} aria-label="Fechar"><Icone nome="fechar" /></button>
        </div>
        <div className="fx-janela-corpo janela-generica">
          {erro && <p className="aviso erro" role="alert"><Icone nome="alerta" />{erro}</p>}

          {podeMover && (
            <div className="qd-mover">
              <span>Mover para</span>
              <div>
                {colunas.map((c) => (
                  <button key={c.id} type="button" aria-pressed={c.id === r.coluna_id} disabled={c.id === r.coluna_id}
                    onClick={() => { aoMover(r.id!, c.id); muda("coluna_id", c.id); }}>
                    <i style={{ background: c.cor ?? "var(--marca)" }} />{c.nome}
                  </button>
                ))}
              </div>
            </div>
          )}

          {!novo && (r.conferida_em ? (
            <p className="aviso ok"><Icone nome="certo" />Conferida na chegada em {dataCurta(r.conferida_em.slice(0, 10))}. As peças que faltaram estão em Pendências da facção.</p>
          ) : r.pronta_em && !modoPronta ? (
            <div className="qd-pronta">
              <div><strong>Pronta para entregar</strong><span>Avisada em {dataCurta(r.pronta_em.slice(0, 10))} · {totalGradeOp(r.entrega, r.tamanhos)} peças</span></div>
              {podeEditar && <><button type="button" className="botao leve pequeno" onClick={() => setModoPronta(true)}>Corrigir</button><button type="button" className="botao leve pequeno" onClick={() => aoPronta(r.id!, null)}>Desfazer</button></>}
            </div>
          ) : modoPronta ? (
            <div className="qd-pronta-form">
              <strong>Quantas peças estão prontas para entregar?</strong>
              {totalGradeOp(r.entregue, r.tamanhos) > 0 && <span className="mini" style={{ display: "block", marginTop: 4 }}>Já chegaram {totalGradeOp(r.entregue, r.tamanhos)} de {totalCorte} peças. A grade abaixo já mostra só o que falta.</span>}
              <p>Já vem preenchido com o corte. Ajuste o que estiver diferente.</p>
              <GradeOp linhas={entrega} tamanhos={r.tamanhos} aoMudar={setEntrega} referencia={r.grade} />
              <div className="qd-pronta-botoes">
                <button type="button" className="botao secundario" onClick={() => setModoPronta(false)}>Voltar</button>
                <button type="button" className="botao" disabled={!totalGradeOp(entrega, r.tamanhos)}
                  onClick={() => aoPronta(r.id!, entrega.filter((l) => l.cor.trim() && totalGradeOp([l], r.tamanhos) > 0))}>
                  Avisar: {totalGradeOp(entrega, r.tamanhos)} peças prontas
                </button>
              </div>
            </div>
          ) : podeEditar && totalCorte > 0 ? (
            <button type="button" className="botao qd-botao-pronta" onClick={() => setModoPronta(true)}><Icone nome="certo" />Pronta p/ entregar</button>
          ) : null)}

          {!novo && podeEditar && !r.conferida_em && totalCorte > 0 && !modoPronta && (modoDividir ? (
            <div className="qd-pronta-form qd-dividir">
              <strong>Dividir a OP</strong>
              <p>Digite quanto deste corte vai para outra facção ou costureira. Sai daqui e vira a {r.numero != null ? `OP ${r.numero}.` : "parte "}seguinte, ligada a esta.</p>
              <div className="campo"><label htmlFor="dv-fac">Facção / costureira da nova parte</label><input id="dv-fac" value={parteFaccao} onChange={(e) => setParteFaccao(e.target.value)} placeholder="Ex.: Lucimar" /></div>
              <GradeOp linhas={parteGrade} tamanhos={r.tamanhos} aoMudar={setParteGrade} referencia={r.grade} />
              <div className="qd-pronta-botoes">
                <button type="button" className="botao secundario" onClick={() => setModoDividir(false)}>Voltar</button>
                <button type="button" className="botao" disabled={dividindo || !totalGradeOp(parteGrade, r.tamanhos) || !parteFaccao.trim()}
                  onClick={async () => {
                    setDividindo(true); setErro(null);
                    try {
                      const res = await dividirOp(r.id!, parteGrade.filter((l) => l.cor.trim() && totalGradeOp([l], r.tamanhos) > 0), parteFaccao);
                      if (!res.ok) { setErro(res.erro); setDividindo(false); return; }
                      window.location.reload();
                    } catch { setErro(FALHOU); setDividindo(false); }
                  }}>
                  {dividindo ? "Dividindo…" : `Criar nova parte com ${totalGradeOp(parteGrade, r.tamanhos)} peças`}
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="botao leve pequeno qd-botao-dividir" onClick={() => setModoDividir(true)}><Icone nome="costura" />Dividir OP entre facções</button>
          ))}

          {!modoPronta && !modoDividir && <>
          <fieldset disabled={!podeEditar} className="qd-campos">
            <div className="campos duas">
              <div className="campo"><label htmlFor="op-num">Nº da OP</label><input id="op-num" inputMode="numeric" value={r.numero ?? ""} onChange={(e) => muda("numero", e.target.value.replace(/\D/g, "") ? Number(e.target.value.replace(/\D/g, "")) : null)} /></div>
              <div className="campo"><label htmlFor="op-corte">Data do corte</label><input id="op-corte" type="date" value={r.data_corte ?? ""} onChange={(e) => muda("data_corte", e.target.value || null)} /></div>
            </div>
            <div className="campo"><label htmlFor="op-titulo">Modelo</label><input id="op-titulo" ref={primeiro} value={r.titulo} onChange={(e) => muda("titulo", e.target.value)} placeholder="Ex.: Vestido Mabelle" required /></div>
            <div className="campos duas">
              <div className="campo"><label htmlFor="op-matriz">Matriz do tecido</label><input id="op-matriz" value={r.matriz ?? ""} onChange={(e) => muda("matriz", texto(e.target.value))} placeholder="Ex.: 2 m por peça" /></div>
            </div>
            <div className="campos duas">
              <div className="campo"><label htmlFor="op-tecido">Tecido</label><input id="op-tecido" value={r.tecido ?? ""} onChange={(e) => muda("tecido", texto(e.target.value))} placeholder="Ex.: Linho" /></div>
              <div className="campo"><label htmlFor="op-comp">Composição</label><input id="op-comp" value={r.composicao ?? ""} onChange={(e) => muda("composicao", texto(e.target.value))} placeholder="Ex.: 100% viscose" /></div>
            </div>
            <div className="campo">
              <span className="rotulo-campo">Grade do corte {totalCorte > 0 && <b className="qd-total-grade">{totalCorte} peças</b>}</span>
              <GradeOp linhas={r.grade} tamanhos={r.tamanhos} somenteLer={!podeEditar}
                aoMudar={(g) => muda("grade", g)} aoMudarTamanhos={(t) => muda("tamanhos", t)} />
            </div>
            <div className="campos duas">
              <div className="campo"><label htmlFor="op-faccao">Facção</label><input id="op-faccao" value={r.faccao ?? ""} onChange={(e) => muda("faccao", texto(e.target.value))} placeholder="Para qual facção foi" /></div>
              <div className="campo">
                <label htmlFor="op-valor">Valor por peça (facção)</label>
                <input id="op-valor" inputMode="decimal" placeholder="0,00" defaultValue={r.valor_unitario != null ? String(r.valor_unitario).replace(".", ",") : ""}
                  onChange={(e) => { const v = e.target.value.replace(/\./g, "").replace(",", "."); muda("valor_unitario", v.trim() === "" || Number.isNaN(Number(v)) ? null : Number(v)); }} />
                {r.valor_unitario != null && (totalCorte || r.quantidade) ? <span className="ajuda">Total: {(Number(r.valor_unitario) * (totalCorte || r.quantidade || 0)).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} ({totalCorte || r.quantidade} peças)</span> : null}
              </div>
            </div>
            <div className="campos duas">
              <div className="campo"><label htmlFor="op-prazo">Prazo</label><input id="op-prazo" type="date" value={r.prazo ?? ""} onChange={(e) => muda("prazo", e.target.value || null)} /></div>
              <div className="campo">
                <span className="rotulo-campo">Etiqueta</span>
                <div className="qd-cores" role="radiogroup" aria-label="Etiqueta">
                  <button type="button" role="radio" aria-checked={!r.etiqueta} className="sem" onClick={() => muda("etiqueta", null)} title="Sem etiqueta"><Icone nome="fechar" tamanho={12} /></button>
                  {ETIQUETAS.map((e) => <button key={e.id} type="button" role="radio" aria-checked={r.etiqueta === e.id} title={e.nome} style={{ background: e.cor }} onClick={() => muda("etiqueta", e.id)} />)}
                </div>
              </div>
            </div>
            <div className="campo"><label htmlFor="op-obs">Observação</label><textarea id="op-obs" rows={4} value={r.observacao ?? ""} onChange={(e) => muda("observacao", texto(e.target.value))} placeholder="Detalhes, pendências, o que falta…" /></div>
          </fieldset>
          </>}

          <div className="qd-rodape">
            {podeArquivar && (confirmar
              ? <span className="qd-confirma">Tirar do quadro? <button type="button" className="botao perigo pequeno" onClick={async () => { const res = await arquivarOp(r.id!); if (!res.ok) { setErro(res.erro); return; } aoArquivar(r.id!); fechar(); }}>Arquivar</button><button type="button" className="botao leve pequeno" onClick={() => setConfirmar(false)}>Não</button></span>
              : <button type="button" className="botao leve pequeno" onClick={() => setConfirmar(true)}>Arquivar OP</button>)}
            <span style={{ flex: 1 }} />
            <button type="button" className="botao secundario" onClick={fechar}>{podeEditar ? "Cancelar" : "Fechar"}</button>
            {podeEditar && <button type="submit" className="botao" disabled={salvando}>{salvando ? "Salvando…" : novo ? "Criar OP" : "Salvar"}</button>}
          </div>
        </div>
      </form>
    </div>
  );
}

function ListaPendencias({ pendencias }: { pendencias: Pendencia[] }) {
  if (!pendencias.length) return <section className="painel"><p className="sinal-vazio">Nenhuma peça pendente. Quando faltar peça na conferência da chegada, ela aparece aqui.</p></section>;
  const porOp = new Map<string, Pendencia[]>();
  for (const p of pendencias) { const k = `${p.numero ?? ""}|${p.modelo}`; porOp.set(k, [...(porOp.get(k) ?? []), p]); }
  return (
    <div className="qd-pend">
      {[...porOp].map(([k, lista]) => (
        <section key={k} className="painel qd-pend-op">
          <div className="painel-topo"><div><h2>{lista[0].numero != null ? `OP ${lista[0].numero} · ` : ""}{lista[0].modelo}</h2><p>Faltou na chegada de {dataCurta(lista[0].criado_em.slice(0, 10))} · {lista.reduce((t, p) => t + p.quantidade, 0)} peças</p></div></div>
          <ul>{lista.map((p) => <li key={p.id}><span>{p.cor}</span><b>{p.tamanho}</b><em>{p.quantidade} {p.quantidade === 1 ? "peça" : "peças"}</em></li>)}</ul>
        </section>
      ))}
    </div>
  );
}
