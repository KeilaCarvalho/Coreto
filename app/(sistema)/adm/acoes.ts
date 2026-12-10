"use server";

import { revalidatePath } from "next/cache";
import { supabaseServidor } from "@/lib/supabase/server";
import { lerValor } from "@/lib/formatos";
import { CATEGORIAS_LOGIN, CATEGORIAS_VENC, TIPOS_CONTATO } from "@/lib/adm";
import type { EstadoAcao } from "@/components/form-acao";

const texto = (d: FormData, campo: string) => String(d.get(campo) ?? "").trim();
const ouNulo = (v: string) => v || null;
const inteiroOuNulo = (v: string) => (v && Number.isFinite(Number(v)) ? Math.round(Number(v)) : null);

function erroBanco(m: string) {
  if (m.includes("row-level security")) return "Seu perfil não pode fazer essa alteração.";
  return m;
}
function atualizar() {
  for (const p of ["/adm", "/adm/manutencao", "/adm/vencimentos", "/adm/contatos", "/adm/logins", "/tarefas"]) revalidatePath(p);
}

/* ---------- Fornecedores e contatos ---------- */
export async function salvarEmpresa(_: EstadoAcao, d: FormData): Promise<EstadoAcao> {
  const id = texto(d, "id");
  const tipo = texto(d, "tipo");
  const nome = texto(d, "nome");
  if (!TIPOS_CONTATO[tipo]) return { erro: "Escolha o tipo." };
  if (!nome) return { erro: "Informe o nome da empresa ou da pessoa." };
  const linha = {
    tipo, nome, o_que_faz: ouNulo(texto(d, "o_que_faz")), contato: ouNulo(texto(d, "contato")), telefone: ouNulo(texto(d, "telefone")),
    email: ouNulo(texto(d, "email").toLowerCase()), site: ouNulo(texto(d, "site")), cidade: ouNulo(texto(d, "cidade")),
    documento: ouNulo(texto(d, "documento")), pix: ouNulo(texto(d, "pix")), observacao: ouNulo(texto(d, "observacao")),
  };
  const sb = await supabaseServidor();
  const { error } = id ? await sb.from("parceiros").update(linha).eq("id", id) : await sb.from("parceiros").insert(linha);
  if (error) return { erro: erroBanco(error.message) };
  atualizar();
  return { ok: id ? `${nome} atualizado.` : `${nome} cadastrado.` };
}

export async function arquivarEmpresa(_: EstadoAcao, d: FormData): Promise<EstadoAcao> {
  const sb = await supabaseServidor();
  const { error } = await sb.from("parceiros").update({ arquivado_em: new Date().toISOString() }).eq("id", texto(d, "id"));
  if (error) return { erro: erroBanco(error.message) };
  atualizar();
  return { ok: "Removido da lista." };
}

export async function salvarPessoaContato(_: EstadoAcao, d: FormData): Promise<EstadoAcao> {
  const parceiro = texto(d, "parceiro_id");
  const nome = texto(d, "nome");
  if (!parceiro) return { erro: "Escolha a empresa." };
  if (!nome) return { erro: "Informe o nome da pessoa." };
  const sb = await supabaseServidor();
  const { error } = await sb.from("parceiro_contatos").insert({
    parceiro_id: parceiro, nome, funcao: ouNulo(texto(d, "funcao")), telefone: ouNulo(texto(d, "telefone")),
    email: ouNulo(texto(d, "email").toLowerCase()), observacao: ouNulo(texto(d, "observacao")),
  });
  if (error) return { erro: erroBanco(error.message) };
  atualizar();
  return { ok: `${nome} adicionado.` };
}

export async function apagarPessoaContato(_: EstadoAcao, d: FormData): Promise<EstadoAcao> {
  const sb = await supabaseServidor();
  const { error } = await sb.from("parceiro_contatos").delete().eq("id", texto(d, "id"));
  if (error) return { erro: erroBanco(error.message) };
  atualizar();
  return { ok: "Contato removido." };
}

/* ---------- Manutenção ---------- */
export async function salvarManutencao(_: EstadoAcao, d: FormData): Promise<EstadoAcao> {
  const id = texto(d, "id");
  const titulo = texto(d, "titulo");
  if (!titulo) return { erro: "Diga o que precisa de manutenção." };
  const repetir = inteiroOuNulo(texto(d, "repetir_meses"));
  const data = ouNulo(texto(d, "proxima_data"));
  if (repetir && !data) return { erro: "Para manutenção que se repete, informe a data da próxima." };
  const linha = {
    titulo, local: ouNulo(texto(d, "local")), tipo: repetir ? "recorrente" : "chamado",
    status: data ? "agendado" : "aberto", prioridade: ["alta", "normal", "baixa"].includes(texto(d, "prioridade")) ? texto(d, "prioridade") : "normal",
    proxima_data: data, repetir_meses: repetir, parceiro_id: ouNulo(texto(d, "parceiro_id")), observacao: ouNulo(texto(d, "observacao")),
    atualizado_em: new Date().toISOString(),
  };
  const sb = await supabaseServidor();
  const { error } = id ? await sb.from("adm_manutencoes").update(linha).eq("id", id) : await sb.from("adm_manutencoes").insert(linha);
  if (error) return { erro: erroBanco(error.message) };
  atualizar();
  return { ok: id ? "Manutenção atualizada." : "Manutenção registrada." };
}

export async function manutencaoFeita(_: EstadoAcao, d: FormData): Promise<EstadoAcao> {
  const sb = await supabaseServidor();
  const { error } = await sb.rpc("adm_manutencao_feita", {
    p_id: texto(d, "id"), p_data: ouNulo(texto(d, "data")), p_custo: lerValor(d.get("custo")),
    p_parceiro: ouNulo(texto(d, "parceiro_id")), p_obs: texto(d, "observacao"),
  });
  if (error) return { erro: erroBanco(error.message) };
  atualizar();
  return { ok: "Registrado como feito." };
}

export async function arquivarManutencao(_: EstadoAcao, d: FormData): Promise<EstadoAcao> {
  const sb = await supabaseServidor();
  const { error } = await sb.from("adm_manutencoes").update({ arquivado_em: new Date().toISOString() }).eq("id", texto(d, "id"));
  if (error) return { erro: erroBanco(error.message) };
  atualizar();
  return { ok: "Manutenção removida." };
}

/* ---------- Vencimentos ---------- */
export async function salvarVencimento(_: EstadoAcao, d: FormData): Promise<EstadoAcao> {
  const id = texto(d, "id");
  const titulo = texto(d, "titulo");
  const vence = texto(d, "vence_em");
  const categoria = texto(d, "categoria");
  if (!titulo) return { erro: "Diga o que vence." };
  if (!vence) return { erro: "Informe a data de vencimento." };
  const linha = {
    titulo, vence_em: vence, categoria: CATEGORIAS_VENC[categoria] ? categoria : "outro",
    avisar_dias: Math.min(180, Math.max(0, inteiroOuNulo(texto(d, "avisar_dias")) ?? 15)),
    repetir_meses: inteiroOuNulo(texto(d, "repetir_meses")), parceiro_id: ouNulo(texto(d, "parceiro_id")),
    valor: lerValor(d.get("valor")), observacao: ouNulo(texto(d, "observacao")), atualizado_em: new Date().toISOString(),
  };
  const sb = await supabaseServidor();
  const { error } = id ? await sb.from("adm_vencimentos").update(linha).eq("id", id) : await sb.from("adm_vencimentos").insert(linha);
  if (error) return { erro: erroBanco(error.message) };
  atualizar();
  return { ok: id ? "Vencimento atualizado." : "Vencimento cadastrado. Você recebe o aviso em Tarefas." };
}

export async function renovarVencimento(_: EstadoAcao, d: FormData): Promise<EstadoAcao> {
  const sb = await supabaseServidor();
  const { error } = await sb.rpc("adm_vencimento_renovar", { p_id: texto(d, "id"), p_nova: ouNulo(texto(d, "nova")) });
  if (error) return { erro: erroBanco(error.message) };
  atualizar();
  return { ok: "Renovado." };
}

export async function arquivarVencimento(_: EstadoAcao, d: FormData): Promise<EstadoAcao> {
  const sb = await supabaseServidor();
  const { error } = await sb.from("adm_vencimentos").update({ arquivado_em: new Date().toISOString() }).eq("id", texto(d, "id"));
  if (error) return { erro: erroBanco(error.message) };
  atualizar();
  return { ok: "Vencimento removido." };
}

/* ---------- Logins e contas (sem senha) ---------- */
// Recusa campos que parecem senha: este cadastro só diz onde a senha está guardada.
const pareceSenha = (campo: string) => /senha|password|pin\b/i.test(campo);

export async function salvarLogin(_: EstadoAcao, d: FormData): Promise<EstadoAcao> {
  const id = texto(d, "id");
  const nome = texto(d, "nome");
  const categoria = texto(d, "categoria");
  if (!nome) return { erro: "Diga qual é o banco, sistema ou site." };
  const obs = texto(d, "observacao");
  if (pareceSenha(obs) && /[:=]\s*\S{4,}/.test(obs)) return { erro: "Parece que tem uma senha nas observações. Guarde a senha no cofre e aqui só diga onde ela está." };
  const linha = {
    nome, categoria: CATEGORIAS_LOGIN[categoria] ? categoria : "outro", site: ouNulo(texto(d, "site")), login: ouNulo(texto(d, "login")),
    quem_usa: ouNulo(texto(d, "quem_usa")), onde_senha: ouNulo(texto(d, "onde_senha")), dois_fatores: ouNulo(texto(d, "dois_fatores")),
    observacao: ouNulo(obs), atualizado_em: new Date().toISOString(),
  };
  const sb = await supabaseServidor();
  const { error } = id ? await sb.from("adm_acessos").update(linha).eq("id", id) : await sb.from("adm_acessos").insert(linha);
  if (error) return { erro: erroBanco(error.message) };
  atualizar();
  return { ok: id ? `${nome} atualizado.` : `${nome} cadastrado.` };
}

export async function arquivarLogin(_: EstadoAcao, d: FormData): Promise<EstadoAcao> {
  const sb = await supabaseServidor();
  const { error } = await sb.from("adm_acessos").update({ arquivado_em: new Date().toISOString() }).eq("id", texto(d, "id"));
  if (error) return { erro: erroBanco(error.message) };
  atualizar();
  return { ok: "Removido." };
}
