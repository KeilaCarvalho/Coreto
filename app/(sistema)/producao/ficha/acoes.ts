"use server";

import { revalidatePath } from "next/cache";
import { supabaseServidor } from "@/lib/supabase/server";
import { lerValor } from "@/lib/formatos";
import type { EstadoAcao } from "@/components/form-acao";
import { moverPorEntrega } from "@/lib/producao-etapa";
import { lerSessao } from "@/lib/sessao";

/** Só quem vê o financeiro mexe nos valores da ficha (a produção e a gerente veem só as peças). */
const veValores = async () => !!(await lerSessao())?.pode("financeiro", "ver");

const CAMINHO = "/producao/ficha";
const dia = /^\d{4}-\d{2}-\d{2}$/;
const uuid = /^[0-9a-f-]{36}$/i;
const txt = (d: FormData, k: string) => String(d.get(k) ?? "").trim();

/** Valor por peça da facção numa OP (também dá para pôr na própria OP, no quadro). */
export async function salvarValorOp(_: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const id = txt(dados, "op_id");
  if (!uuid.test(id)) return { erro: "OP inválida." };
  const valor = txt(dados, "valor") ? lerValor(dados.get("valor")) : null;
  if (valor != null && (valor < 0 || valor > 100000)) return { erro: "Valor inválido." };
  const sb = await supabaseServidor();
  const { error } = await sb.from("producao_ops").update({ valor_unitario: valor, atualizado_em: new Date().toISOString() }).eq("id", id);
  if (error) return { erro: "Não deu para salvar o valor." };
  revalidatePath(CAMINHO);
  return { ok: "Valor salvo." };
}

export async function salvarGerencia(_: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const semana = txt(dados, "semana");
  if (!dia.test(semana)) return { erro: "Semana inválida." };
  const comValor = dados.has("gerencia") && (await veValores());
  const valor = lerValor(dados.get("gerencia")) ?? 0;
  if (valor < 0) return { erro: "Valor inválido." };
  const sb = await supabaseServidor();
  const { error } = await sb.from("producao_fichas").upsert({ semana, ...(comValor ? { gerencia_valor: valor } : {}), observacao: txt(dados, "observacao") || null, atualizado_em: new Date().toISOString() });
  if (error) return { erro: "Não deu para salvar." };
  revalidatePath(CAMINHO);
  return { ok: "Salvo." };
}

/** Linha avulsa: peça sem OP ou ajuste (ex.: "Lenço crochê", facção Lucimar, R$ 120). */
export async function lancarExtra(_: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const semana = txt(dados, "semana");
  if (!dia.test(semana)) return { erro: "Semana inválida." };
  const descricao = txt(dados, "descricao").slice(0, 160);
  if (!descricao) return { erro: "Escreva o que foi." };
  const pecasT = txt(dados, "pecas").replace(/\D/g, "");
  const pecas = pecasT ? Number(pecasT) : null;
  const unit = txt(dados, "valor_unitario") ? lerValor(dados.get("valor_unitario")) : null;
  const totalInf = txt(dados, "total") ? lerValor(dados.get("total")) : null;
  const total = totalInf ?? (unit != null && pecas != null ? Math.round(unit * pecas * 100) / 100 : null);
  if (total == null || total < 0) return { erro: "Informe o valor por peça (com as peças) ou o total." };
  const sb = await supabaseServidor();
  const { error } = await sb.from("producao_ficha_extras").insert({ semana, descricao, faccao: txt(dados, "faccao").slice(0, 80) || null, pecas, valor_unitario: unit, total });
  if (error) return { erro: "Não deu para lançar." };
  revalidatePath(CAMINHO);
  return { ok: "Lançado." };
}

export async function excluirExtra(dados: FormData) {
  const id = Number(dados.get("id"));
  if (!Number.isInteger(id)) return;
  const sb = await supabaseServidor();
  await sb.from("producao_ficha_extras").delete().eq("id", id);
  revalidatePath(CAMINHO);
}

const msg = (m: string) => (m.includes("row-level security") ? "Seu perfil não pode mexer na ficha." : m.replace(/^.*?ERROR:\s*/, ""));
type Linha = { cor: string; q: Record<string, number> };

/** A produção lança o que a facção entregou de uma OP. Vai para a conferência na Chegada da facção. */
export async function lancarProducao(p: { op: string; data: string; grade: Linha[]; valor: number | null }): Promise<{ ok: true } | { ok: false; erro: string }> {
  if (!uuid.test(p.op)) return { ok: false, erro: "Escolha a OP." };
  if (!dia.test(p.data)) return { ok: false, erro: "Data inválida." };
  const grade = (Array.isArray(p.grade) ? p.grade : []).map((l) => ({
    cor: String(l.cor ?? "").trim().slice(0, 60),
    q: Object.fromEntries(Object.entries(l.q ?? {}).filter(([t, v]) => /^[\w-]{1,6}$/.test(t) && Number.isInteger(v) && v > 0 && v < 100000)),
  })).filter((l) => l.cor && Object.keys(l.q).length);
  if (!grade.length) return { ok: false, erro: "Digite quantas peças chegaram." };
  if (!(await veValores())) p = { ...p, valor: null };
  if (p.valor != null && !(p.valor >= 0 && p.valor < 100000)) return { ok: false, erro: "Valor por peça inválido." };
  const sb = await supabaseServidor();
  const { error } = await sb.rpc("producao_lancar", { p_op: p.op, p_data: p.data, p_grade: grade, p_valor: p.valor });
  if (error) return { ok: false, erro: msg(error.message) };
  await moverPorEntrega(sb, p.op, true);
  revalidatePath(CAMINHO);
  revalidatePath("/producao/quadro");
  revalidatePath("/producao/recebimentos");
  return { ok: true };
}

/** Desfaz um lançamento que ainda não foi conferido. */
export async function desfazerLancamento(dados: FormData) {
  const id = txt(dados, "id");
  if (!uuid.test(id)) return;
  const sb = await supabaseServidor();
  const { data: l } = await sb.from("producao_lancamentos").select("op_id").eq("id", id).maybeSingle();
  const { error } = await sb.rpc("producao_desfazer_lancamento", { p_id: id });
  if (!error && l) await moverPorEntrega(sb, l.op_id, false);
  revalidatePath(CAMINHO);
  revalidatePath("/producao/quadro");
  revalidatePath("/producao/recebimentos");
}

/** Valor por peça de um lançamento (também grava na OP). */
export async function salvarValorLancamento(_: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const id = txt(dados, "id");
  if (!uuid.test(id)) return { erro: "Lançamento inválido." };
  if (!(await veValores())) return { erro: "Seu perfil não mexe em valores." };
  const valor = txt(dados, "valor") ? lerValor(dados.get("valor")) : null;
  if (valor != null && (valor < 0 || valor > 100000)) return { erro: "Valor inválido." };
  const sb = await supabaseServidor();
  const { error } = await sb.rpc("producao_valor_lancamento", { p_id: id, p_valor: valor });
  if (error) return { erro: msg(error.message) };
  revalidatePath(CAMINHO);
  return { ok: "Valor salvo." };
}

/** Modelo avulso (sem OP), com a mesma grade de cor e tamanho do lançamento por OP. */
export async function lancarAvulso(p: { data: string; descricao: string; faccao: string; grade: Linha[]; valor: number | null }): Promise<{ ok: true } | { ok: false; erro: string }> {
  if (!dia.test(p.data)) return { ok: false, erro: "Data inválida." };
  const descricao = String(p.descricao ?? "").trim().slice(0, 160);
  if (!descricao) return { ok: false, erro: "Escreva o modelo." };
  const grade = (Array.isArray(p.grade) ? p.grade : []).map((l) => ({
    cor: String(l.cor ?? "").trim().slice(0, 60),
    q: Object.fromEntries(Object.entries(l.q ?? {}).filter(([t, v]) => /^[\w-]{1,6}$/.test(t) && Number.isInteger(v) && v > 0 && v < 100000)),
  })).filter((l) => l.cor && Object.keys(l.q).length);
  const pecas = grade.reduce((t, l) => t + Object.values(l.q).reduce((x, y) => x + Number(y), 0), 0);
  if (!pecas) return { ok: false, erro: "Digite as peças de cada cor e tamanho." };
  const ve = await veValores();
  if (!ve) p = { ...p, valor: null };
  else if (p.valor == null || !(p.valor >= 0 && p.valor < 100000)) return { ok: false, erro: "Informe o valor por peça." };
  const [a, m, d] = p.data.split("-").map(Number);
  const dt = new Date(Date.UTC(a, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7));
  const semana = dt.toISOString().slice(0, 10);
  const sb = await supabaseServidor();
  const { error } = await sb.from("producao_ficha_extras").insert({
    semana, descricao, faccao: String(p.faccao ?? "").trim().slice(0, 80) || null, pecas, valor_unitario: p.valor,
    total: p.valor == null ? 0 : Math.round(p.valor * pecas * 100) / 100, grade,
  });
  if (error) return { ok: false, erro: "Não deu para lançar." };
  revalidatePath(CAMINHO);
  return { ok: true };
}

/** Valor por peça de uma linha avulsa (quando a produção lançou sem valor). */
export async function salvarValorExtra(_: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const id = Number(txt(dados, "id"));
  if (!Number.isInteger(id) || id <= 0) return { erro: "Linha inválida." };
  if (!(await veValores())) return { erro: "Seu perfil não mexe em valores." };
  const valor = lerValor(dados.get("valor"));
  if (valor == null || valor < 0 || valor > 100000) return { erro: "Valor inválido." };
  const sb = await supabaseServidor();
  const { data: e } = await sb.from("producao_ficha_extras").select("pecas").eq("id", id).maybeSingle();
  const { error } = await sb.from("producao_ficha_extras").update({ valor_unitario: valor, total: Math.round(valor * Number(e?.pecas ?? 0) * 100) / 100 }).eq("id", id);
  if (error) return { erro: msg(error.message) };
  revalidatePath(CAMINHO);
  return { ok: "Valor salvo." };
}
