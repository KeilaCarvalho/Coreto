"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Icone } from "@/components/icone";
import { atualizarContaAzul, conectarContaAzul } from "@/app/(sistema)/financeiro/contas/acoes";

/** Faixa do Conta Azul: conectar (1ª vez) ou "ao vivo, atualizado às …" com o botão para puxar de novo. */
export function FaixaContaAzul({ conectado, quando, erro, podeConectar }: { conectado: boolean; quando: string | null; erro?: string | null; podeConectar: boolean }) {
  const router = useRouter();
  const [rodando, iniciar] = useTransition();
  const [aviso, setAviso] = useState<{ ok: boolean; mensagem: string } | null>(null);

  if (!conectado) {
    if (!podeConectar) return null;
    return (
      <div className={`hera-faixa ca-faixa${aviso && !aviso.ok ? " com-erro" : ""}`} role="status">
        <span className="hera-ponto desligado" aria-hidden="true" />
        <span className="hera-texto">
          <b>Conta Azul não conectado</b>
          <span>{aviso?.mensagem ?? "Conecte uma vez e as contas a pagar e a receber passam a vir sozinhas, de hora em hora."}</span>
        </span>
        <button type="button" className="botao pequeno" disabled={rodando}
          onClick={() => iniciar(async () => {
            const r = await conectarContaAzul();
            if (r.url) window.location.href = r.url;
            else setAviso({ ok: false, mensagem: r.erro ?? "Não consegui preparar a conexão." });
          })}>
          <Icone nome="banco" tamanho={15} />{rodando ? "Abrindo…" : "Conectar Conta Azul"}
        </button>
      </div>
    );
  }

  return (
    <div className={`hera-faixa ca-faixa${erro ? " com-erro" : ""}`} role="status">
      <span className="hera-ponto" aria-hidden="true" />
      <span className="hera-texto">
        <b>Ao vivo do Conta Azul</b>
        <span>{aviso?.mensagem ?? (erro ? `Última tentativa falhou: ${erro}` : quando ? `Atualizado ${quando}. Puxa sozinho de hora em hora.` : "Puxando as contas pela primeira vez…")}</span>
      </span>
      <button type="button" className="botao leve pequeno" disabled={rodando}
        onClick={() => iniciar(async () => { const r = await atualizarContaAzul(); setAviso(r); router.refresh(); })}>
        <Icone nome="relogio" tamanho={15} />{rodando ? "Atualizando…" : "Atualizar agora"}
      </button>
    </div>
  );
}
