"use client";

import { createContext, startTransition, useActionState, useContext, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import { Icone } from "@/components/icone";
import { useFecharJanela } from "@/components/janela-lateral";

export type EstadoAcao = { erro?: string; ok?: string } | null;
type Acao = (estado: EstadoAcao, dados: FormData) => Promise<EstadoAcao>;
const Enviando = createContext(false);

/** Formulário ligado a uma Server Action, com aviso de erro/sucesso e botão que mostra o envio. */
export function FormAcao({ acao, children, className, limparAoSalvar = false }: {
  acao: Acao; children: React.ReactNode; className?: string; limparAoSalvar?: boolean;
}) {
  const [estado, enviar, enviando] = useActionState(acao, null);
  const form = useRef<HTMLFormElement>(null);
  const fecharJanela = useFecharJanela();
  useEffect(() => {
    if (estado?.ok && fecharJanela) { fecharJanela(estado.ok); return; }
    if (estado?.ok && limparAoSalvar) form.current?.reset();
    // Erro aparece no topo do formulário: rola até ele para não passar despercebido.
    if (estado?.erro) form.current?.querySelector(".aviso.erro")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [estado, limparAoSalvar]); // eslint-disable-line react-hooks/exhaustive-deps
  // Envia pelo onSubmit (e não por action={...}) para o React não apagar o que foi digitado
  // quando o servidor devolve um erro. Limpar o formulário só com limparAoSalvar.
  const aoEnviar = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const quem = (e.nativeEvent as SubmitEvent).submitter as HTMLElement | null;
    const dados = new FormData(e.currentTarget, quem && "form" in quem ? quem : undefined);
    startTransition(() => enviar(dados));
  };
  return (
    <form ref={form} onSubmit={aoEnviar} className={className}>
      <Enviando.Provider value={enviando}>
      {estado?.erro && <p className="aviso erro" role="alert"><Icone nome="alerta" />{estado.erro}</p>}
      {estado?.ok && !fecharJanela && <p className="aviso ok" role="status"><Icone nome="certo" />{estado.ok}</p>}
      {children}
      </Enviando.Provider>
    </form>
  );
}

/**
 * Botão de envio que mostra na hora que o clique pegou: fica desabilitado (sem clique duplo) e,
 * se `enviando` for null, mantém o conteúdo e ganha um indicador girando (bom para botões só com ícone).
 * `confirmar` pede confirmação antes (para excluir/desfazer).
 */
export function BotaoEnviar({ children, enviando = "Salvando…", className = "botao", confirmar, ...resto }: {
  children: React.ReactNode; enviando?: React.ReactNode | null; className?: string; confirmar?: string;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type" | "children" | "className" | "onClick">) {
  const { pending: doForm } = useFormStatus();
  const pending = useContext(Enviando) || doForm;
  return (
    <button {...resto} type="submit" className={`${className}${pending ? " enviando" : ""}`.trim() || undefined} disabled={pending || resto.disabled} aria-busy={pending || undefined}
      onClick={confirmar ? (e) => { if (!window.confirm(confirmar)) e.preventDefault(); } : undefined}>
      {pending && enviando !== null ? enviando : children}
    </button>
  );
}
