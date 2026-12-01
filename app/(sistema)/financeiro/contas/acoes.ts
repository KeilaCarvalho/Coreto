"use server";

import { revalidatePath } from "next/cache";
import { supabaseServidor } from "@/lib/supabase/server";
import { lerXlsx } from "@/lib/xlsx-simples";
import { contasDaPlanilha } from "@/lib/contas-pagar";
import { reais } from "@/lib/formatos";
import type { EstadoAcao } from "@/components/form-acao";

/** Importa a "Visão Contas a Pagar" do Conta Azul e troca as contas do mesmo período. */
export async function importarContasPagar(_: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const arquivo = dados.get("arquivo");
  if (!(arquivo instanceof File) || !arquivo.size) return { erro: "Escolha a planilha exportada do Conta Azul." };
  let linhas: string[][];
  try { linhas = lerXlsx(new Uint8Array(await arquivo.arrayBuffer())); }
  catch (e) { return { erro: e instanceof Error ? e.message : "Não consegui abrir a planilha." }; }
  const { contas, erro } = contasDaPlanilha(linhas);
  if (erro) return { erro };
  const datas = contas.map((c) => c.vencimento).sort();
  const de = datas[0], ate = datas[datas.length - 1];
  const supabase = await supabaseServidor();
  const { data, error } = await supabase.rpc("importar_contas_pagar", { p_de: de, p_ate: ate, p_contas: contas });
  if (error) return { erro: error.message.includes("permiss") ? "Seu perfil não pode importar contas." : error.message };
  revalidatePath("/financeiro/contas");
  revalidatePath("/");
  const aberto = contas.reduce((t, c) => t + c.em_aberto, 0);
  const br = (d: string) => d.split("-").reverse().join("/");
  return { ok: `${data ?? contas.length} contas importadas (vencimento de ${br(de)} a ${br(ate)}), ${reais(aberto)} em aberto.` };
}

/** "Já tenho a nota": tira a conta da lista de notas a pedir (fica guardado mesmo depois de importar de novo). */
export async function marcarNota(dados: FormData) {
  const chave = String(dados.get("chave") ?? "");
  if (!/^[0-9a-f]{32}$/.test(chave)) return;
  const supabase = await supabaseServidor();
  if (dados.get("desfazer")) await supabase.from("contas_pagar_nota_ok").delete().eq("chave", chave);
  else await supabase.from("contas_pagar_nota_ok").upsert({ chave });
  revalidatePath("/financeiro/contas");
}

/** Pede ao robô o link de autorização do Conta Azul (só quem lança no financeiro). */
export async function conectarContaAzul(): Promise<{ url?: string; erro?: string }> {
  const supabase = await supabaseServidor();
  const { data, error } = await supabase.functions.invoke("contaazul-sincronizar", { body: { acao: "conectar" } });
  if (error) {
    let msg = "Não consegui preparar a conexão agora.";
    try { const corpo = await (error as { context?: Response }).context?.json(); if (corpo?.erro) msg = corpo.erro; } catch { /* sem corpo */ }
    return { erro: msg };
  }
  const r = data as { url?: string; erro?: string };
  return r?.url ? { url: r.url } : { erro: r?.erro ?? "Não consegui preparar a conexão agora." };
}

/** Puxa do Conta Azul agora (o robô também roda sozinho de hora em hora). */
export async function atualizarContaAzul(): Promise<{ ok: boolean; mensagem: string }> {
  const supabase = await supabaseServidor();
  const { data, error } = await supabase.functions.invoke("contaazul-sincronizar", { body: { origem: "botao" } });
  if (error) return { ok: false, mensagem: "Não consegui falar com o Conta Azul agora. Tente de novo em alguns minutos." };
  const r = data as { ok?: boolean; erro?: string; resumo?: { pagar: number; receber: number } };
  revalidatePath("/financeiro/contas");
  revalidatePath("/financeiro/receber");
  revalidatePath("/");
  return r?.ok ? { ok: true, mensagem: `Atualizado: ${r.resumo?.pagar ?? 0} contas a pagar e ${r.resumo?.receber ?? 0} a receber.` } : { ok: false, mensagem: r?.erro ?? "O Conta Azul não respondeu." };
}

/** Passo 2 da conexão: o endereço da página que abriu depois de autorizar (tem o código). */
export async function concluirContaAzul(endereco: string): Promise<{ ok?: boolean; erro?: string }> {
  if (!endereco.trim() || endereco.length > 4000) return { erro: "Cole o endereço da página que abriu depois de autorizar." };
  const supabase = await supabaseServidor();
  const { data, error } = await supabase.functions.invoke("contaazul-sincronizar", { body: { acao: "codigo", endereco: endereco.trim() } });
  if (error) {
    let msg = "Não consegui concluir a conexão agora.";
    try { const corpo = await (error as { context?: Response }).context?.json(); if (corpo?.erro) msg = corpo.erro; } catch { /* sem corpo */ }
    return { erro: msg };
  }
  const r = data as { ok?: boolean; erro?: string };
  if (!r?.ok) return { erro: r?.erro ?? "Não consegui concluir a conexão agora." };
  revalidatePath("/financeiro/contas");
  revalidatePath("/financeiro/receber");
  return { ok: true };
}
