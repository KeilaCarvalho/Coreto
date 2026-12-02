"use server";

import { revalidatePath } from "next/cache";
import { supabaseServidor } from "@/lib/supabase/server";
import { lerValor } from "@/lib/formatos";
import type { EstadoAcao } from "@/components/form-acao";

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
  const valor = lerValor(dados.get("gerencia")) ?? 0;
  if (valor < 0) return { erro: "Valor inválido." };
  const sb = await supabaseServidor();
  const { error } = await sb.from("producao_fichas").upsert({ semana, gerencia_valor: valor, observacao: txt(dados, "observacao") || null, atualizado_em: new Date().toISOString() });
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
