/* eslint-disable @next/next/no-img-element */
import { BotaoEnviar, FormAcao } from "@/components/form-acao";
import { ativarCelular } from "../acoes";
import { chamarAcesso } from "@/lib/vendedora";

export const dynamic = "force-dynamic";

export const metadata = { title: { absolute: "Coreto · Primeiro acesso" } };
export const viewport = { themeColor: "#0b0d0e" };

export default async function PrimeiroAcesso({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { estado } = await chamarAcesso({ acao: "estado", convite: token });
  if (estado === "reuso") {
    return (
      <main className="vd-acesso">
        <img className="vd-logo" src="/coreto-nome-branco.png" alt="Coreto" />
        <h1>Entrar neste aparelho</h1>
        <p>Você já tem um PIN. Digite o mesmo PIN que usa no outro aparelho para entrar por aqui também.</p>
        <FormAcao acao={ativarCelular} className="vd-form">
          <input type="hidden" name="convite" value={token} />
          <input type="hidden" name="modo" value="reuso" />
          <label className="vd-rotulo" htmlFor="pin">Seu PIN</label>
          <input id="pin" className="vd-pin" name="pin" type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} autoComplete="off" required />
          <BotaoEnviar enviando="Entrando…" className="botao vd-botao">Entrar</BotaoEnviar>
        </FormAcao>
        <p className="vd-rodape">Esqueceu o PIN? Peça um link novo para a administração.</p>
      </main>
    );
  }
  if (estado === "invalido") {
    return (
      <main className="vd-acesso">
        <img className="vd-logo" src="/coreto-nome-branco.png" alt="Coreto" />
        <h1>Link sem validade</h1>
        <p>Este link não vale mais. Peça um link novo para a administração.</p>
      </main>
    );
  }
  return (
    <main className="vd-acesso">
      <img className="vd-logo" src="/coreto-nome-branco.png" alt="Coreto" />
          <h1>Bem-vinda!</h1>
          <p>Crie um PIN de 4 números. Ele vai ser a sua entrada no sistema neste aparelho (celular ou computador).</p>
          <FormAcao acao={ativarCelular} className="vd-form">
            <input type="hidden" name="convite" value={token} />
            <label className="vd-rotulo" htmlFor="pin">Seu PIN</label>
            <input id="pin" className="vd-pin" name="pin" type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} autoComplete="off" required />
            <label className="vd-rotulo" htmlFor="repetir">Repita o PIN</label>
            <input id="repetir" className="vd-pin" name="repetir" type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} autoComplete="off" required />
            <BotaoEnviar enviando="Cadastrando…" className="botao vd-botao">Cadastrar este aparelho</BotaoEnviar>
          </FormAcao>
          <p className="vd-rodape">Não conte o PIN para ninguém. Se esquecer, a administração manda um link novo.</p>
    </main>
  );
}
