"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { supabaseServidor } from "@/lib/supabase/server";
import { COOKIE_APARELHO, chamarAcesso, eCelular, mensagemAcesso } from "@/lib/vendedora";
import type { EstadoAcao } from "@/components/form-acao";

const UM_ANO = 60 * 60 * 24 * 365;

async function abrirSessao(token: string) {
  const supabase = await supabaseServidor();
  const { error } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: token });
  return !error;
}

/** Primeiro acesso: link pessoal + PIN novo. Registra este celular. */
export async function ativarCelular(_: EstadoAcao, d: FormData): Promise<EstadoAcao> {
  const convite = String(d.get("convite") ?? "");
  const pin = String(d.get("pin") ?? "").trim();
  const repetir = String(d.get("repetir") ?? "").trim();
  if (!/^\d{4}$/.test(pin)) return { erro: "O PIN tem 4 números." };
  if (pin !== repetir) return { erro: "Os dois PINs não são iguais." };
  if (/^(\d)\1{3}$/.test(pin) || ["1234", "4321", "0123"].includes(pin)) return { erro: "Escolha um PIN menos óbvio (nada de 1111 ou 1234)." };
  const h = await headers();
  const ua = h.get("user-agent");
  if (!eCelular(ua)) return { erro: "Abra este link no seu celular." };
  const r = await chamarAcesso({ acao: "ativar", convite, pin, descricao: (ua ?? "").slice(0, 200) });
  if (r.aparelho) (await cookies()).set(COOKIE_APARELHO, r.aparelho, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: UM_ANO });
  if (!r.token) {
    if (r.aparelho) redirect("/acesso?cadastrado=1");
    return { erro: mensagemAcesso(r.erro) };
  }
  if (!(await abrirSessao(r.token))) redirect("/acesso?cadastrado=1");
  redirect("/");
}

/** Dia a dia: só o PIN, no celular cadastrado. */
export async function entrarComPin(_: EstadoAcao, d: FormData): Promise<EstadoAcao> {
  const pin = String(d.get("pin") ?? "").trim();
  if (!/^\d{4}$/.test(pin)) return { erro: "O PIN tem 4 números." };
  const jar = await cookies();
  const aparelho = jar.get(COOKIE_APARELHO)?.value;
  if (!aparelho) return { erro: "Este celular ainda não foi cadastrado. Peça o seu link para a administração." };
  const r = await chamarAcesso({ acao: "entrar", aparelho, pin });
  if (!r.token) {
    if (r.erro === "aparelho" || r.erro === "bloqueado") jar.delete(COOKIE_APARELHO);
    return { erro: mensagemAcesso(r.erro) };
  }
  if (!(await abrirSessao(r.token))) return { erro: "Não abriu a sessão. Tente de novo." };
  redirect("/");
}

export async function sairVendedora() {
  const supabase = await supabaseServidor();
  await supabase.auth.signOut();
  redirect("/acesso");
}
