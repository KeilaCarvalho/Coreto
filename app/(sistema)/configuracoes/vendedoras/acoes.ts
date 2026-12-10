"use server";

import { createHash, randomBytes } from "node:crypto";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { supabaseServidor } from "@/lib/supabase/server";

/** Gera o link pessoal de primeiro acesso (vale 3 dias, uma vez só). O token não fica guardado, só o hash. */
export async function gerarLinkVendedora(pessoa: string): Promise<{ link?: string; erro?: string }> {
  const token = randomBytes(32).toString("base64url");
  const hash = createHash("sha256").update(token).digest("hex");
  const sb = await supabaseServidor();
  const { error } = await sb.rpc("vend_convite_criar", { p_pessoa: pessoa, p_token_hash: hash });
  if (error) return { erro: error.message.includes("row-level") ? "Seu perfil não pode fazer isso." : error.message };
  const h = await headers();
  const origem = h.get("origin") ?? `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  revalidatePath("/configuracoes/vendedoras");
  return { link: `${origem}/acesso/${token}` };
}

export async function bloquearCelular(pessoa: string): Promise<{ erro?: string }> {
  const sb = await supabaseServidor();
  const { error } = await sb.rpc("vend_aparelho_revogar", { p_pessoa: pessoa });
  if (error) return { erro: error.message };
  revalidatePath("/configuracoes/vendedoras");
  return {};
}

export async function salvarNomeVendas(pessoa: string, nome: string): Promise<{ erro?: string }> {
  const sb = await supabaseServidor();
  const { error } = await sb.from("pessoas").update({ nome_vendas: nome.trim().toUpperCase() || null }).eq("id", pessoa);
  if (error) return { erro: error.message };
  revalidatePath("/configuracoes/vendedoras");
  return {};
}
