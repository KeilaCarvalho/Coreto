"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { supabaseServidor } from "@/lib/supabase/server";
import { lerValor } from "@/lib/formatos";
import type { EstadoAcao } from "@/components/form-acao";

const opcional = (v: FormDataEntryValue | null) => (String(v ?? "").trim() || null);

const Produto = z.object({
  referencia: z.string().trim().min(1, "Informe a referência.").max(30).regex(/^[A-Za-z0-9-]+$/, "A referência aceita só letras, números e hífen."),
  nome: z.string().trim().min(2, "Informe o nome do produto."),
  grade_id: z.string().uuid("Escolha a grade de tamanhos."),
  categoria_id: z.string().uuid().nullable(),
  colecao_id: z.string().uuid().nullable(),
  ncm: z.string().regex(/^\d{8}$/, "O NCM tem 8 números.").nullable(),
  descricao: z.string().nullable(),
});

function lerProduto(dados: FormData) {
  return Produto.safeParse({
    referencia: String(dados.get("referencia") ?? "").toUpperCase(),
    nome: String(dados.get("nome") ?? ""),
    grade_id: String(dados.get("grade_id") ?? ""),
    categoria_id: opcional(dados.get("categoria_id")),
    colecao_id: opcional(dados.get("colecao_id")),
    ncm: opcional(dados.get("ncm"))?.replace(/\D/g, "") || null,
    descricao: opcional(dados.get("descricao")),
  });
}

function mensagemBanco(mensagem: string) {
  if (mensagem.includes("produtos_referencia_unica")) return "Já existe um produto com essa referência.";
  if (mensagem.includes("row-level security")) return "Seu perfil não pode fazer essa alteração.";
  return "Não foi possível salvar: " + mensagem;
}

export async function criarProduto(_: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const lido = lerProduto(dados);
  if (!lido.success) return { erro: lido.error.issues[0].message };
  const cores = dados.getAll("cores").map(String).filter(Boolean);
  if (!cores.length) return { erro: "Escolha pelo menos uma cor." };

  const supabase = await supabaseServidor();
  const { data: produto, error } = await supabase.from("produtos").insert(lido.data).select("id").single();
  if (error) return { erro: mensagemBanco(error.message) };

  // Se a grade não puder ser criada, desfaz o produto para não ficar pela metade (e a referência livre para tentar de novo).
  const desfazer = async () => { await supabase.from("produto_cores").delete().eq("produto_id", produto.id); await supabase.from("produtos").delete().eq("id", produto.id); };
  const { error: erroCores } = await supabase.from("produto_cores").insert(cores.map((cor_id) => ({ produto_id: produto.id, cor_id })));
  if (erroCores) { await desfazer(); return { erro: mensagemBanco(erroCores.message) }; }
  const { error: erroGrade } = await supabase.rpc("gerar_variantes", { p_produto_id: produto.id });
  if (erroGrade) { await desfazer(); return { erro: mensagemBanco(erroGrade.message) }; }

  revalidatePath("/produto/catalogo");
  if (dados.get("voltar") === "recebimento") redirect(`/producao/recebimentos?registrar=1&produto=${produto.id}`);
  redirect(`/produto/catalogo/${produto.id}?criado=1`);
}

export async function salvarProduto(_: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const id = String(dados.get("id") ?? "");
  const lido = lerProduto(dados);
  if (!lido.success) return { erro: lido.error.issues[0].message };
  const supabase = await supabaseServidor();
  const { data: antes } = await supabase.from("produtos").select("grade_id").eq("id", id).maybeSingle();
  const { error } = await supabase.from("produtos").update(lido.data).eq("id", id);
  if (error) return { erro: mensagemBanco(error.message) };
  revalidatePath(`/produto/catalogo/${id}`);
  // Grade trocada: cria os tamanhos novos e desativa os que saíram (sem apagar estoque nem histórico).
  if (antes && antes.grade_id !== lido.data.grade_id) {
    const { data: criadas, error: e } = await supabase.rpc("gerar_variantes", { p_produto_id: id });
    if (e) return { erro: mensagemBanco(e.message) };
    return { ok: `Modelo salvo com a grade nova${criadas ? `: ${criadas} variantes criadas` : ""}. Tamanhos que saíram da grade ficaram desativados.` };
  }
  return { ok: "Modelo salvo." };
}

export async function salvarCoresDoProduto(_: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const id = String(dados.get("id") ?? "");
  const escolhidas = new Set(dados.getAll("cores").map(String));
  if (!escolhidas.size) return { erro: "O produto precisa de pelo menos uma cor." };
  const supabase = await supabaseServidor();
  const { data: atuais, error } = await supabase.from("produto_cores").select("cor_id").eq("produto_id", id);
  if (error) return { erro: mensagemBanco(error.message) };
  const jaTem = new Set((atuais ?? []).map((c) => c.cor_id as string));
  const incluir = [...escolhidas].filter((c) => !jaTem.has(c));
  const retirar = [...jaTem].filter((c) => !escolhidas.has(c));
  if (incluir.length) {
    const { error: e } = await supabase.from("produto_cores").insert(incluir.map((cor_id) => ({ produto_id: id, cor_id })));
    if (e) return { erro: mensagemBanco(e.message) };
  }
  if (retirar.length) {
    const { error: e } = await supabase.from("produto_cores").delete().eq("produto_id", id).in("cor_id", retirar);
    if (e) return { erro: mensagemBanco(e.message) };
  }
  const { data: criadas, error: e } = await supabase.rpc("gerar_variantes", { p_produto_id: id });
  if (e) return { erro: mensagemBanco(e.message) };
  revalidatePath(`/produto/catalogo/${id}`);
  const partes = [criadas ? `${criadas} variantes criadas` : null, retirar.length ? `${retirar.length} cor(es) desativada(s)` : null].filter(Boolean);
  return { ok: partes.length ? `Grade atualizada: ${partes.join(", ")}.` : "Nada mudou na grade." };
}

const Taxas = z.object({
  simples: z.number().min(0).max(99), cartao: z.number().min(0).max(99), comissao: z.number().min(0).max(99),
  despesas_fixas: z.number().min(0).max(99), lucro_desejado: z.number().min(0).max(99),
}).refine((t) => t.simples + t.cartao + t.comissao + t.despesas_fixas + t.lucro_desejado < 100, "A soma dos percentuais precisa ficar abaixo de 100%.");

const lerTaxas = (dados: FormData) => Taxas.safeParse({
  simples: lerValor(dados.get("simples")) ?? 0, cartao: lerValor(dados.get("cartao")) ?? 0, comissao: lerValor(dados.get("comissao")) ?? 0,
  despesas_fixas: lerValor(dados.get("despesas_fixas")) ?? 0, lucro_desejado: lerValor(dados.get("lucro_desejado")) ?? 0,
});

const ItemFicha = z.object({
  tipo: z.enum(["material", "mao_de_obra", "outro"]),
  descricao: z.string().trim().min(1).max(120),
  quantidade: z.number().positive("Quantidade precisa ser maior que zero."),
  unidade: z.string().trim().max(10).optional(),
  valor_unitario: z.number().min(0, "Valor não pode ser negativo."),
});

export async function salvarFicha(_: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const id = String(dados.get("produto_id") ?? "");
  const voltar = String(dados.get("voltar") ?? "");
  const taxas = lerTaxas(dados);
  if (!taxas.success) return { erro: taxas.error.issues[0].message };
  let brutos: unknown;
  try { brutos = JSON.parse(String(dados.get("itens") ?? "[]")); } catch { return { erro: "Não consegui ler os itens da ficha." }; }
  const itens = z.array(ItemFicha).max(60).safeParse(brutos);
  if (!itens.success) return { erro: "Confira os itens: " + itens.error.issues[0].message };
  const preco = lerValor(dados.get("preco"));
  if (preco != null && preco <= 0) return { erro: "O preço de venda precisa ser maior que zero." };
  const observacao = String(dados.get("observacao") ?? "").trim() || null;

  const supabase = await supabaseServidor();
  const { error } = await supabase.rpc("salvar_ficha_custo", {
    p_produto: id, p_taxas: taxas.data, p_itens: itens.data, p_observacao: observacao, p_preco: preco,
  });
  if (error) return { erro: mensagemBanco(error.message) };
  let avisoPadrao = "";
  if (dados.get("salvar_padrao") === "1") {
    const padrao = itens.data.filter((i) => i.tipo !== "material");
    const { data: ok } = await supabase.from("config_precificacao").update({ itens_padrao: padrao }).eq("id", 1).select("id");
    avisoPadrao = ok?.length ? ` Padrão atualizado com ${padrao.length} ${padrao.length === 1 ? "item" : "itens"} de mão de obra e outros custos.` : " (Seu perfil não pode mudar o padrão.)";
  }
  revalidatePath("/produto/precificacao");
  revalidatePath(`/produto/precificacao/${id}`);
  revalidatePath(`/produto/catalogo/${id}`);
  revalidatePath("/producao/recebimentos");
  revalidatePath("/producao/recebimentos/[id]", "page");
  if (/^[0-9a-f-]{36}$/i.test(voltar) && preco != null) {
    revalidatePath(`/producao/recebimentos/${voltar}`);
    redirect(`/producao/recebimentos/${voltar}`);
  }
  return { ok: (preco != null ? "Preço salvo. Se tiver peças esperando, já dá para liberar." : "Ficha salva. O preço de venda continua o mesmo.") + avisoPadrao };
}

export async function salvarPercentuaisPadrao(_: EstadoAcao, dados: FormData): Promise<EstadoAcao> {
  const taxas = lerTaxas(dados);
  if (!taxas.success) return { erro: taxas.error.issues[0].message };
  const supabase = await supabaseServidor();
  const { data, error } = await supabase.from("config_precificacao").update(taxas.data).eq("id", 1).select("id");
  if (error) return { erro: mensagemBanco(error.message) };
  if (!data?.length) return { erro: "Seu perfil não pode alterar os percentuais padrão." };
  revalidatePath("/produto/precificacao");
  return { ok: "Percentuais padrão salvos. Valem para as próximas fichas." };
}

export async function arquivarProduto(dados: FormData) {
  const id = String(dados.get("id") ?? "");
  const arquivar = dados.get("arquivar") === "1";
  const supabase = await supabaseServidor();
  await supabase.from("produtos").update({ arquivado_em: arquivar ? new Date().toISOString() : null }).eq("id", id);
  revalidatePath("/produto/catalogo");
  revalidatePath(`/produto/catalogo/${id}`);
}
