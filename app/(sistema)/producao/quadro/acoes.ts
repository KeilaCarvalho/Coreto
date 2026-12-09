"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { supabaseServidor } from "@/lib/supabase/server";
import { moverPorEntrega } from "@/lib/producao-etapa";

type Resposta = { ok: true; id?: string } | { ok: false; erro: string };
const msg = (m: string) => (m.includes("row-level security") ? "Seu perfil não pode mexer no quadro." : m.replace(/^.*?ERROR:\s*/, ""));

const Grade = z.array(z.object({
  cor: z.string().trim().min(1, "Escreva o nome da cor.").max(60),
  q: z.record(z.string().max(6), z.number().int().min(0).max(100000)),
})).max(60);

const Op = z.object({
  id: z.string().uuid().optional(),
  numero: z.number().int().min(0).max(999999).nullable(),
  titulo: z.string().trim().min(1, "Escreva o modelo.").max(160),
  tecido: z.string().trim().max(80).nullable(),
  faccao: z.string().trim().max(80).nullable(),
  quantidade: z.number().int().min(0).max(100000).nullable(),
  prazo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  etiqueta: z.string().max(20).nullable(),
  observacao: z.string().trim().max(2000).nullable(),
  coluna_id: z.string().min(1).max(40),
  data_corte: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  cortador: z.string().trim().max(80).nullable().optional(),
  composicao: z.string().trim().max(120).nullable().optional(),
  matriz: z.string().trim().max(120).nullable().optional(),
  tamanhos: z.array(z.string().trim().min(1).max(6)).min(1).max(15).optional(),
  grade: Grade.optional(),
  valor_unitario: z.number().min(0).max(100000).nullable().optional(),
});

/** Cria ou edita uma OP. Cartão novo entra no fim da coluna. */
export async function salvarOp(dados: unknown): Promise<Resposta> {
  const lido = Op.safeParse(dados);
  if (!lido.success) return { ok: false, erro: lido.error.issues[0].message };
  const { id, ...op } = lido.data;
  const sb = await supabaseServidor();
  if (id) {
    const { coluna_id, ...resto } = op;
    void coluna_id;
    const { error } = await sb.from("producao_ops").update({ ...resto, atualizado_em: new Date().toISOString() }).eq("id", id);
    if (error) return { ok: false, erro: msg(error.message) };
    revalidatePath("/producao/quadro");
    return { ok: true, id };
  }
  const { data: ultimo } = await sb.from("producao_ops").select("ordem").eq("coluna_id", op.coluna_id).is("arquivado_em", null).order("ordem", { ascending: false }).limit(1).maybeSingle();
  const { data, error } = await sb.from("producao_ops").insert({ ...op, ordem: (ultimo?.ordem ?? 0) + 1000 }).select("id").single();
  if (error) return { ok: false, erro: msg(error.message) };
  revalidatePath("/producao/quadro");
  return { ok: true, id: data.id };
}

/** Move o cartão para outra coluna ou posição. */
export async function moverOp(id: string, coluna: string, ordem: number): Promise<Resposta> {
  const sb = await supabaseServidor();
  const { error } = await sb.rpc("mover_op", { p_op: id, p_coluna: coluna, p_ordem: ordem });
  if (error) return { ok: false, erro: msg(error.message) };
  revalidatePath("/producao/quadro");
  return { ok: true };
}

/** Arquiva (tira do quadro sem apagar). */
export async function arquivarOp(id: string): Promise<Resposta> {
  const sb = await supabaseServidor();
  const { error } = await sb.from("producao_ops").update({ arquivado_em: new Date().toISOString() }).eq("id", id);
  if (error) return { ok: false, erro: msg(error.message) };
  revalidatePath("/producao/quadro");
  return { ok: true };
}

/** Leide avisa que a OP está pronta para entregar (com a grade do que está pronto) ou desfaz o aviso. */
export async function marcarPronta(id: string, entrega: unknown): Promise<Resposta> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, erro: "OP inválida." };
  let valor: z.infer<typeof Grade> | null = null;
  if (entrega !== null) {
    const lido = Grade.safeParse(entrega);
    if (!lido.success) return { ok: false, erro: lido.error.issues[0].message };
    if (!lido.data.length) return { ok: false, erro: "Informe as peças prontas." };
    valor = lido.data;
  }
  const sb = await supabaseServidor();
  // Pronta = lançamento da entrega (vai para a Ficha da semana e para a conferência na Chegada da facção).
  // Corrigir ou desfazer o aviso tira todos os lançamentos ainda não conferidos desta OP.
  const { data: abertos } = await sb.from("producao_lancamentos").select("id").eq("op_id", id).is("conferido_em", null);
  for (const a of abertos ?? []) {
    const { error } = await sb.rpc("producao_desfazer_lancamento", { p_id: a.id });
    if (error) return { ok: false, erro: msg(error.message) };
  }
  if (valor) {
    const { error } = await sb.rpc("producao_lancar", { p_op: id, p_data: null, p_grade: valor, p_valor: null });
    if (error) return { ok: false, erro: msg(error.message) };
  } else if (!abertos?.length) {
    await sb.from("producao_ops").update({ entrega: null, pronta_em: null, atualizado_em: new Date().toISOString() }).eq("id", id).is("conferida_em", null);
  }
  await moverPorEntrega(sb, id, !!valor);
  revalidatePath("/producao/ficha");
  revalidatePath("/producao/quadro");
  revalidatePath("/producao/recebimentos");
  return { ok: true };
}

// ——— Etapas (colunas), como as listas do Trello ———
const CorHex = z.string().regex(/^#[0-9a-f]{6}$/i).nullable();
const NomeEtapa = z.string().trim().min(1, "Escreva o nome da etapa.").max(40, "Nome muito longo.");

/** Cria uma etapa no fim do quadro (ou logo depois de outra). */
export async function criarColuna(nome: string, cor: string | null, depoisDe?: string | null): Promise<Resposta> {
  const n = NomeEtapa.safeParse(nome);
  if (!n.success) return { ok: false, erro: n.error.issues[0].message };
  const c = CorHex.safeParse(cor);
  if (!c.success) return { ok: false, erro: "Cor inválida." };
  const sb = await supabaseServidor();
  const { data: todas } = await sb.from("producao_colunas").select("id, ordem").order("ordem");
  const lista = todas ?? [];
  const base = n.data.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "etapa";
  const id = `${base}-${Math.random().toString(36).slice(2, 6)}`;
  const { error } = await sb.from("producao_colunas").insert({ id, nome: n.data, cor: c.data, ordem: (lista.at(-1)?.ordem ?? 0) + 1, final: false });
  if (error) return { ok: false, erro: msg(error.message) };
  if (depoisDe) {
    const ids = lista.map((x) => x.id);
    const i = ids.indexOf(depoisDe);
    if (i >= 0) { ids.splice(i + 1, 0, id); await sb.rpc("ordenar_colunas_producao", { p_ids: ids }); }
  }
  revalidatePath("/producao/quadro");
  revalidatePath("/");
  return { ok: true, id };
}

/** Renomeia, troca a cor ou marca como etapa final. */
export async function editarColuna(id: string, dados: { nome?: string; cor?: string | null; final?: boolean }): Promise<Resposta> {
  const mudar: Record<string, unknown> = {};
  if (dados.nome !== undefined) { const n = NomeEtapa.safeParse(dados.nome); if (!n.success) return { ok: false, erro: n.error.issues[0].message }; mudar.nome = n.data; }
  if (dados.cor !== undefined) { const c = CorHex.safeParse(dados.cor); if (!c.success) return { ok: false, erro: "Cor inválida." }; mudar.cor = c.data; }
  if (dados.final !== undefined) mudar.final = !!dados.final;
  const sb = await supabaseServidor();
  const { error } = await sb.from("producao_colunas").update(mudar).eq("id", id);
  if (error) return { ok: false, erro: msg(error.message) };
  revalidatePath("/producao/quadro");
  revalidatePath("/");
  return { ok: true };
}

/** Salva a ordem nova das etapas. */
export async function ordenarColunas(ids: string[]): Promise<Resposta> {
  if (!Array.isArray(ids) || ids.length > 60 || ids.some((x) => typeof x !== "string")) return { ok: false, erro: "Ordem inválida." };
  const sb = await supabaseServidor();
  const { error } = await sb.rpc("ordenar_colunas_producao", { p_ids: ids });
  if (error) return { ok: false, erro: msg(error.message) };
  revalidatePath("/producao/quadro");
  revalidatePath("/");
  return { ok: true };
}

/** Exclui uma etapa vazia. */
export async function excluirColuna(id: string): Promise<Resposta> {
  const sb = await supabaseServidor();
  const { error } = await sb.rpc("excluir_coluna_producao", { p_id: id });
  if (error) return { ok: false, erro: msg(error.message) };
  revalidatePath("/producao/quadro");
  revalidatePath("/");
  return { ok: true };
}

/** Move todas as OPs de uma etapa para outra (vão para o fim da etapa de destino). */
export async function moverTodasOps(de: string, para: string): Promise<Resposta> {
  if (de === para) return { ok: true };
  const sb = await supabaseServidor();
  const [{ data: origem }, { data: ultimo }] = await Promise.all([
    sb.from("producao_ops").select("id").eq("coluna_id", de).is("arquivado_em", null).order("ordem"),
    sb.from("producao_ops").select("ordem").eq("coluna_id", para).is("arquivado_em", null).order("ordem", { ascending: false }).limit(1).maybeSingle(),
  ]);
  let ordem = ultimo?.ordem ?? 0;
  for (const o of origem ?? []) {
    ordem += 1000;
    const { error } = await sb.rpc("mover_op", { p_op: o.id, p_coluna: para, p_ordem: ordem });
    if (error) return { ok: false, erro: msg(error.message) };
  }
  revalidatePath("/producao/quadro");
  return { ok: true };
}

/** Arquiva todas as OPs de uma etapa. */
export async function arquivarTodasOps(coluna: string): Promise<Resposta> {
  const sb = await supabaseServidor();
  const { error } = await sb.from("producao_ops").update({ arquivado_em: new Date().toISOString() }).eq("coluna_id", coluna).is("arquivado_em", null);
  if (error) return { ok: false, erro: msg(error.message) };
  revalidatePath("/producao/quadro");
  return { ok: true };
}

/** Reordena os cartões de uma etapa (ordenar por nº, prazo ou modelo). */
export async function ordenarOps(ids: string[]): Promise<Resposta> {
  if (!Array.isArray(ids) || ids.length > 2000) return { ok: false, erro: "Ordem inválida." };
  const sb = await supabaseServidor();
  for (let i = 0; i < ids.length; i++) {
    const { error } = await sb.from("producao_ops").update({ ordem: (i + 1) * 1000 }).eq("id", ids[i]);
    if (error) return { ok: false, erro: msg(error.message) };
  }
  revalidatePath("/producao/quadro");
  return { ok: true };
}

/** Divide a OP: parte do corte vai para outra facção/costureira numa OP filha (mesmo número, .2, .3...). */
export async function dividirOp(id: string, grade: unknown, faccao: string): Promise<{ ok: true } | { ok: false; erro: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, erro: "OP inválida." };
  const lido = Grade.safeParse(grade);
  if (!lido.success) return { ok: false, erro: lido.error.issues[0].message };
  if (!lido.data.length) return { ok: false, erro: "Escolha quantas peças vão para a outra parte." };
  const sb = await supabaseServidor();
  const { error } = await sb.rpc("producao_fracionar", { p_op: id, p_grade: lido.data, p_faccao: String(faccao ?? "").trim().slice(0, 80) });
  if (error) return { ok: false, erro: msg(error.message) };
  revalidatePath("/producao/quadro");
  revalidatePath("/producao/ficha");
  return { ok: true };
}
