/** Celular ou tablet pelo navegador. */
export const eCelular = (ua: string | null) => /Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(ua ?? "");

export const COOKIE_APARELHO = "coreto_aparelho";

/** Chama a função de login das vendedoras no Supabase (ela é quem cria a sessão). */
export async function chamarAcesso(corpo: Record<string, string>): Promise<{ token?: string; aparelho?: string; erro?: string }> {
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
    return `PIN errado. ${resta === 1 ? "Resta 1 tentativa" : `Restam ${resta} tentativas`} antes de bloquear este celular.`;
  }
  return ({
    pin_formato: "O PIN tem 4 números.",
    convite: "Este link não vale mais (já foi usado ou passou do prazo). Peça um link novo para a administração.",
    aparelho: "Este celular não está mais cadastrado. Peça um link novo para a administração.",
    bloqueado: "Acesso bloqueado. Fale com a administração para liberar um link novo.",
    rede: "Sem conexão com o sistema. Confira a internet e tente de novo.",
  } as Record<string, string>)[erro] ?? "Não deu certo. Tente de novo em instantes.";
}
