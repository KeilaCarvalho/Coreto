import { supabaseServidor } from "@/lib/supabase/server";

type Sb = Awaited<ReturnType<typeof supabaseServidor>>;

/**
 * Depois de lançar a entrega (pronta), a OP vai para a etapa final (Entrada de estoque) e espera a conferência.
 * Ao desfazer, volta para a etapa de onde veio.
 */
export async function moverPorEntrega(sb: Sb, id: string, pronta: boolean) {
  const { data: op } = await sb.from("producao_ops").select("coluna_id").eq("id", id).maybeSingle();
  const { data: final } = await sb.from("producao_colunas").select("id").eq("final", true).order("ordem").limit(1).maybeSingle();
  if (!op || !final) return;
  let destino: string | null = null;
  if (pronta && op.coluna_id !== final.id) destino = final.id;
  if (!pronta && op.coluna_id === final.id) {
    const { data: h } = await sb.from("producao_historico").select("de").eq("op_id", id).eq("para", final.id).order("em", { ascending: false }).limit(1).maybeSingle();
    destino = h?.de ?? null;
  }
  if (!destino) return;
  const { data: ult } = await sb.from("producao_ops").select("ordem").eq("coluna_id", destino).is("arquivado_em", null).order("ordem", { ascending: false }).limit(1).maybeSingle();
  await sb.rpc("mover_op", { p_op: id, p_coluna: destino, p_ordem: Number(ult?.ordem ?? 0) + 1000 });
}
