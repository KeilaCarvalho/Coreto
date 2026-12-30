/** Celular ou tablet pelo navegador. */
export const eCelular = (ua: string | null) => /Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(ua ?? "");

export const COOKIE_APARELHO = "coreto_aparelho";

/** Aparelhos cadastrados neste navegador: no computador da loja pode ter mais de uma vendedora. */
export type AparelhoSalvo = { a: string; n: string };
export function lerAparelhos(valor: string | undefined | null): AparelhoSalvo[] {
  if (!valor) return [];
  if (!valor.startsWith("[")) return [{ a: valor, n: "" }]; // formato antigo: um aparelho só
  try {
    const l = JSON.parse(valor) as AparelhoSalvo[];
    return Array.isArray(l) ? l.filter((x) => x && typeof x.a === "string" && x.a).map((x) => ({ a: x.a, n: String(x.n ?? "").slice(0, 60) })) : [];
  } catch { return []; }
}
export const gravarAparelhos = (l: AparelhoSalvo[]) => JSON.stringify(l.slice(-8));

/** Chama a função de login das vendedoras no Supabase (ela é quem cria a sessão). */
export async function chamarAcesso(corpo: Record<string, string>): Promise<{ token?: string; aparelho?: string; erro?: string; estado?: string }> {
  const url = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/vendedora-acesso`;
  const chave = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  try {
    const r = await fetch(url, {
      method: "POST", cache: "no-store",
      headers: { "Content-Type": "application/json", apikey: chave, Authorization: `Bearer ${chave}` },
      body: JSON.stringify(corpo),
    });
    return await r.json();
  } catch {
    return { erro: "rede" };
  }
}

export function mensagemAcesso(erro: string | undefined) {
  if (!erro) return "Não deu certo. Tente de novo.";
  if (erro.startsWith("pin:")) {
    const resta = Number(erro.slice(4));
    return `PIN errado. ${resta === 1 ? "Resta 1 tentativa" : `Restam ${resta} tentativas`} antes de bloquear.`;
  }
  return ({
    pin_formato: "O PIN tem 4 números.",
    convite: "Este link não vale mais (já foi usado ou passou do prazo). Peça um link novo para a administração.",
    aparelho: "Este aparelho não está mais cadastrado. Peça um link novo para a administração.",
    bloqueado: "Acesso bloqueado. Fale com a administração para liberar um link novo.",
    rede: "Sem conexão com o sistema. Confira a internet e tente de novo.",
  } as Record<string, string>)[erro] ?? "Não deu certo. Tente de novo em instantes.";
}
