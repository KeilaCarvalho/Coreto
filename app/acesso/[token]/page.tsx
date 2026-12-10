/* eslint-disable @next/next/no-img-element */
import { headers } from "next/headers";
import { BotaoEnviar, FormAcao } from "@/components/form-acao";
import { eCelular } from "@/lib/vendedora";
import { ativarCelular } from "../acoes";

export const metadata = { title: { absolute: "Coreto · Primeiro acesso" } };
export const viewport = { themeColor: "#0b0d0e" };

export default async function PrimeiroAcesso({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const celular = eCelular((await headers()).get("user-agent"));
  return (
    <main className="vd-acesso">
      <img className="vd-logo" src="/coreto-nome-branco.png" alt="Coreto" />
      {celular ? (
        <>
          <h1>Bem-vinda!</h1>
          <p>Crie um PIN de 4 números. Ele vai ser a sua entrada no sistema, só neste celular.</p>
          <FormAcao acao={ativarCelular} className="vd-form">
            <input type="hidden" name="convite" value={token} />
            <label className="vd-rotulo" htmlFor="pin">Seu PIN</label>
            <input id="pin" className="vd-pin" name="pin" type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} autoComplete="off" required />
            <label className="vd-rotulo" htmlFor="repetir">Repita o PIN</label>
            <input id="repetir" className="vd-pin" name="repetir" type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} autoComplete="off" required />
            <BotaoEnviar enviando="Cadastrando…" className="botao vd-botao">Cadastrar meu celular</BotaoEnviar>
          </FormAcao>
          <p className="vd-rodape">Não conte o PIN para ninguém. Se esquecer, a administração manda um link novo.</p>
        </>
      ) : (
        <>
          <h1>Abra no seu celular</h1>
          <p>Este link cadastra o celular da vendedora. Mande para o seu WhatsApp e abra por lá.</p>
        </>
      )}
    </main>
  );
}
