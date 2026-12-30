/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { BotaoEnviar, FormAcao } from "@/components/form-acao";
import { lerSessao } from "@/lib/sessao";
import { COOKIE_APARELHO, lerAparelhos } from "@/lib/vendedora";
import { entrarComPin } from "./acoes";

export const metadata = { title: { absolute: "Coreto · Entrar" } };
export const viewport = { themeColor: "#0b0d0e" };

export default async function AcessoVendedora({ searchParams }: { searchParams: Promise<{ cadastrado?: string }> }) {
  const { cadastrado: recem } = await searchParams;
  if (await lerSessao()) redirect("/");
  const aparelhos = lerAparelhos((await cookies()).get(COOKIE_APARELHO)?.value);
  const cadastrado = aparelhos.length > 0;
  return (
    <main className="vd-acesso">
      <img className="vd-logo" src="/coreto-nome-branco.png" alt="Coreto" />
      {cadastrado ? (
        <>
          <h1>Digite seu PIN</h1>
          <p>{recem ? "Aparelho cadastrado! Agora digite o PIN que você acabou de criar." : "Os 4 números que você criou no primeiro acesso."}</p>
          <FormAcao acao={entrarComPin} className="vd-form">
            {aparelhos.length > 1 && (
              <div className="vd-quem" role="radiogroup" aria-label="Quem é você?">
                <span className="vd-rotulo">Quem é você?</span>
                {aparelhos.map((x, i) => (
                  <label key={i} className="vd-quem-op"><input type="radio" name="quem" value={i} required defaultChecked={recem ? i === aparelhos.length - 1 : undefined} /><span>{x.n || `Vendedora ${i + 1}`}</span></label>
                ))}
              </div>
            )}
            <input className="vd-pin" name="pin" type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} autoComplete="off" autoFocus required aria-label="PIN" />
            <BotaoEnviar enviando="Entrando…" className="botao vd-botao">Entrar</BotaoEnviar>
          </FormAcao>
          <p className="vd-rodape">Esqueceu o PIN, trocou de aparelho ou é sua primeira vez neste computador? Peça um link para a administração.</p>
        </>
      ) : (
        <>
          <h1>Acesso das vendedoras</h1>
          <p>Para entrar pela primeira vez, abra neste aparelho (celular ou computador) o link que a administração mandou para você.</p>
          <p className="vd-rodape">Não é vendedora? <Link href="/entrar">Entrar com e-mail</Link></p>
        </>
      )}
    </main>
  );
}
