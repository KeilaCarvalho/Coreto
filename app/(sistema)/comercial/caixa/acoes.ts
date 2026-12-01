"use server";

import { revalidatePath } from "next/cache";
import { supabaseServidor } from "@/lib/supabase/server";
import { lerValor } from "@/lib/formatos";
import type { EstadoAcao } from "@/components/form-acao";

export type Peca = { produto_id: string; referencia: string; nome: string; preco: number | null; variante_id: string; cor: string | null; hex: string | null; tamanho: string; saldo: number };
export type ClienteCaixa = { id: string; nome: string; telefone: string | null; cpf: string | null };
export type ItemVenda = { variante_id: string; quantidade: number; preco: number; tipo: "venda" | "troca" };
export type PagamentoVenda = { forma: string; maquina?: string | null; parcelas?: number; valor: number };
export type NovaVenda = { vendedora_id: string; cliente_id?: string | null; cliente_nome?: string | null; desconto: number; observacao?: string; forcar?: boolean; itens: ItemVenda[]; pagamentos: PagamentoVenda[] };
export type ResultadoVenda = { ok: true; id: number; numero: number; total: number; troco: number } | { ok: false; erro: string; semSaldo?: boolean };

const limpar = (m: string) => m.replace(/^SEM_SALDO: /, "");

export async function buscarPecas(busca: string): Promise<Peca[]> {
  if (busca.trim().length < 2) return [];
  const sb = await supabaseServidor();
  const { data } = await sb.rpc("caixa_buscar", { p_busca: busca.trim() });
  return ((data ?? []) as Peca[]).map((p) => ({ ...p, preco: p.preco == null ? null : Number(p.preco) }));
}

export async function buscarClientes(busca: string): Promise<ClienteCaixa[]> {
  if (busca.trim().length < 2) return [];
  const sb = await supabaseServidor();
  const { data } = await sb.rpc("caixa_clientes", { p_busca: busca.trim() });
  return (data ?? []) as ClienteCaixa[];
}

export async function registrarVenda(venda: NovaVenda): Promise<ResultadoVenda> {
  const sb = await supabaseServidor();
  const { data, error } = await sb.rpc("caixa_registrar_venda", { p: venda });
  if (error) return { ok: false, erro: limpar(error.message), semSaldo: error.message.startsWith("SEM_SALDO") };
  revalidatePath("/comercial/caixa");
  const r = data as { id: number; numero: number; total: number; troco: number };
  return { ok: true, id: r.id, numero: r.numero, total: Number(r.total), troco: Number(r.troco) };
}

export async function abrirCaixa(_: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const sb = await supabaseServidor();
  const { error } = await sb.rpc("caixa_abrir", { p_fundo: lerValor(dados.get("fundo")) ?? 0 });
  if (error) return { erro: error.message };
  revalidatePath("/comercial/caixa");
  return { ok: "Caixa aberto." };
}

export async function movimentarCaixa(_: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const tipo = String(dados.get("tipo") ?? "");
  const valor = lerValor(dados.get("valor"));
  if (tipo !== "sangria" && tipo !== "suprimento") return { erro: "Escolha sangria ou suprimento." };
  if (!valor || valor <= 0) return { erro: "Informe o valor." };
  const sb = await supabaseServidor();
  const { error } = await sb.rpc("caixa_movimentar", { p_tipo: tipo, p_valor: valor, p_motivo: String(dados.get("motivo") ?? "") });
  if (error) return { erro: error.message };
  revalidatePath("/comercial/caixa");
  return { ok: tipo === "sangria" ? "Sangria registrada." : "Suprimento registrado." };
}

export async function fecharCaixa(_: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const contado = lerValor(dados.get("contado"));
  if (contado == null) return { erro: "Conte o dinheiro da gaveta e informe o valor." };
  const sb = await supabaseServidor();
  const { error } = await sb.rpc("caixa_fechar", { p_contado: contado, p_observacao: String(dados.get("observacao") ?? "") });
  if (error) return { erro: error.message };
  revalidatePath("/comercial/caixa");
  return { ok: "Caixa fechado." };
}

export async function cancelarVenda(_: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const id = Number(dados.get("venda_id"));
  const motivo = String(dados.get("motivo") ?? "").trim();
  if (!motivo) return { erro: "Informe o motivo do cancelamento." };
  const sb = await supabaseServidor();
  const { error } = await sb.rpc("caixa_cancelar_venda", { p_venda: id, p_motivo: motivo });
  if (error) return { erro: error.message };
  revalidatePath("/comercial/caixa");
  return { ok: "Venda cancelada e peças devolvidas ao estoque." };
}
