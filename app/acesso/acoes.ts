"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { supabaseServidor } from "@/lib/supabase/server";
import { COOKIE_APARELHO, chamarAcesso, gravarAparelhos, lerAparelhos, mensagemAcesso } from "@/lib/vendedora";
import type { EstadoAcao } from "@/components/form-acao";

const UM_ANO = 60 * 60 * 24 * 365;

/** Abre a sessão e devolve o nome curto da vendedora (para a lista de quem usa este aparelho). */
async function abrirSessao(token: string): Promise<string | null> {
  const supabase = await supabaseServidor();
  const { data, error } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: token });
  if (error || !data.user) return null;
  const { data: p } = await supabase.from("pessoas").select("nome, apelido").eq("usuario_id", data.user.id).maybeSingle();
  return (p?.apelido || p?.nome || "").split(" ")[0] || "Vendedora";
}
const OPCOES = { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/", maxAge: UM_ANO };

/** Primeiro acesso: link pessoal + PIN novo. Registra este celular. */
export async function ativarCelular(_: EstadoAcao, d: FormData): Promise<EstadoAcao> {
  const convite = String(d.get("convite") ?? "");
  const pin = String(d.get("pin") ?? "").trim();
  const repetir = String(d.get("repetir") ?? "").trim();
  const reuso = d.get("modo") === "reuso";
  if (!/^\d{4}$/.test(pin)) return { erro: "O PIN tem 4 números." };
  if (!reuso) {
    if (pin !== repetir) return { erro: "Os dois PINs não são iguais." };
    if (/^(\d)\1{3}$/.test(pin) || ["1234", "4321", "0123"].includes(pin)) return { erro: "Escolha um PIN menos óbvio (nada de 1111 ou 1234)." };
  }
  const ua = (await headers()).get("user-agent");
  const r = await chamarAcesso({ acao: "ativar", convite, pin, descricao: (ua ?? "").slice(0, 200) });
  const jar = await cookies();
  const lista = lerAparelhos(jar.get(COOKIE_APARELHO)?.value);
  if (r.aparelho) jar.set(COOKIE_APARELHO, gravarAparelhos([...lista, { a: r.aparelho, n: "" }]), OPCOES);
  if (!r.token) {
    if (r.aparelho) redirect("/acesso?cadastrado=1");
    return { erro: mensagemAcesso(r.erro) };
  }
  const nome = await abrirSessao(r.token);
  if (!nome) redirect("/acesso?cadastrado=1");
  if (r.aparelho) jar.set(COOKIE_APARELHO, gravarAparelhos([...lista, { a: r.aparelho, n: nome }]), OPCOES);
  redirect("/");
}

/** Dia a dia: quem é (se o aparelho tem mais de uma vendedora) + o PIN. */
export async function entrarComPin(_: EstadoAcao, d: FormData): Promise<EstadoAcao> {
  const pin = String(d.get("pin") ?? "").trim();
  if (!/^\d{4}$/.test(pin)) return { erro: "O PIN tem 4 números." };
  const jar = await cookies();
  const lista = lerAparelhos(jar.get(COOKIE_APARELHO)?.value);
  if (!lista.length) return { erro: "Este aparelho ainda não foi cadastrado. Peça o seu link para a administração." };
  const i = lista.length === 1 ? 0 : Number(d.get("quem"));
  if (!Number.isInteger(i) || !lista[i]) return { erro: "Escolha o seu nome." };
  const r = await chamarAcesso({ acao: "entrar", aparelho: lista[i].a, pin });
  if (!r.token) {
    if (r.erro === "aparelho" || r.erro === "bloqueado") {
      const resto = lista.filter((_, j) => j !== i);
      if (resto.length) jar.set(COOKIE_APARELHO, gravarAparelhos(resto), OPCOES); else jar.delete(COOKIE_APARELHO);
    }
    return { erro: mensagemAcesso(r.erro) };
  }
  const nome = await abrirSessao(r.token);
  if (!nome) return { erro: "Não abriu a sessão. Tente de novo." };
  if (lista[i].n !== nome) jar.set(COOKIE_APARELHO, gravarAparelhos(lista.map((x, j) => (j === i ? { ...x, n: nome } : x))), OPCOES);
  redirect("/");
}

export async function sairVendedora() {
  const supabase = await supabaseServidor();
  await supabase.auth.signOut();
  redirect("/acesso");
}
