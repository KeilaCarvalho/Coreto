"use server";

import { revalidatePath } from "next/cache";
import { supabaseServidor } from "@/lib/supabase/server";
import { lerValor } from "@/lib/formatos";
import type { EstadoAcao } from "@/components/form-acao";

export async function salvarMetas(_: EstadoAcao, d: FormData): Promise<EstadoAcao> {
  const pessoa = String(d.get("pessoa") ?? "");
  const mes = String(d.get("mes") ?? "");
  const metas = [lerValor(d.get("meta1")), lerValor(d.get("meta2")), lerValor(d.get("meta3"))];
  if (!pessoa || !/^\d{4}-\d{2}-01$/.test(mes)) return { erro: "Dados incompletos." };
  for (let i = 1; i < 3; i++) if (metas[i] != null && metas[i - 1] != null && metas[i]! <= metas[i - 1]!) return { erro: `A meta ${i + 1} tem que ser maior que a meta ${i}.` };
  const sb = await supabaseServidor();
  const { error } = await sb.from("vendedora_metas").upsert({ pessoa_id: pessoa, mes, meta1: metas[0], meta2: metas[1], meta3: metas[2], atualizado_em: new Date().toISOString() });
  if (error) return { erro: error.message.includes("row-level") ? "Seu perfil não pode mudar as metas." : error.message };
  revalidatePath("/comercial/vendedoras");
  return { ok: "Metas salvas." };
}
