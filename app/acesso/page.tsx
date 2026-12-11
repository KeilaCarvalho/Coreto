/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { BotaoEnviar, FormAcao } from "@/components/form-acao";
import { lerSessao } from "@/lib/sessao";
import { COOKIE_APARELHO } from "@/lib/vendedora";
import { entrarComPin } from "./acoes";

export const metadata = { title: { absolute: "Coreto · Entrar" } };
export const viewport = { themeColor: "#0b0d0e" };

export default async function AcessoVendedora({ searchParams }: { searchParams: Promise<{ cadastrado?: string }> }) {
  const { cadastrado: recem } = await searchParams;
  if (await lerSessao()) redirect("/");
  const cadastrado = (await cookies()).has(COOKIE_APARELHO);
  return (
    <main className="vd-acesso">
      <img className="vd-logo" src="/coreto-nome-branco.png" alt="Coreto" />
      {cadastrado ? (
        <>
          <h1>Digite seu PIN</h1>
          <p>{recem ? "Celular cadastrado! Agora digite o PIN que você acabou de criar." : "Os 4 números que você criou no primeiro acesso."}</p>
          <FormAcao acao={entrarComPin} className="vd-form">
            <input className="vd-pin" name="pin" type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} autoComplete="off" autoFocus required aria-label="PIN" />
            <BotaoEnviar enviando="Entrando…" className="botao vd-botao">Entrar</BotaoEnviar>
          </FormAcao>
          <p className="vd-rodape">Esqueceu o PIN ou trocou de celular? Peça um link novo para a administração.</p>
        </>
      ) : (
        <>
          <h1>Acesso das vendedoras</h1>
          <p>Para entrar pela primeira vez, abra no seu celular o link que a administração mandou para você.</p>
          <p className="vd-rodape">Não é vendedora? <Link href="/entrar">Entrar com e-mail</Link></p>
        </>
      )}
    </main>
  );
}
