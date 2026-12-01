"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Icone } from "@/components/icone";
import { atualizarContaAzul, concluirContaAzul, conectarContaAzul } from "@/app/(sistema)/financeiro/contas/acoes";

/** Faixa do Conta Azul: conectar (1ª vez) ou "ao vivo, atualizado às …" com o botão para puxar de novo. */
export function FaixaContaAzul({ conectado, quando, erro, podeConectar }: { conectado: boolean; quando: string | null; erro?: string | null; podeConectar: boolean }) {
  const router = useRouter();
  const [rodando, iniciar] = useTransition();
  const [aviso, setAviso] = useState<{ ok: boolean; mensagem: string } | null>(null);
  const [abriu, setAbriu] = useState(false);
  const [endereco, setEndereco] = useState("");

  if (!conectado) {
    if (!podeConectar) return null;
    return (
      <div className={`hera-faixa ca-faixa ca-conectar${aviso && !aviso.ok ? " com-erro" : ""}`} role="status">
        <span className="hera-ponto desligado" aria-hidden="true" />
        <div className="ca-passos">
          <span className="hera-texto">
            <b>Conta Azul não conectado</b>
            <span>{aviso?.mensagem ?? (abriu ? "Autorizou? A página do Conta Azul abre o site deles: copie o endereço lá de cima (começa com https://contaazul.com/?code=…) e cole aqui." : "Conecte uma vez e as contas a pagar e a receber passam a vir sozinhas, de hora em hora.")}</span>
          </span>
          {abriu && (
            <form className="ca-colar" onSubmit={(e) => {
              e.preventDefault();
              iniciar(async () => {
                const r = await concluirContaAzul(endereco);
                if (r.ok) { setAviso({ ok: true, mensagem: "Conectado! Puxando as contas — em alguns minutos aparecem aqui." }); router.refresh(); }
                else setAviso({ ok: false, mensagem: r.erro ?? "Não deu certo." });
              });
            }}>
              <input value={endereco} onChange={(e) => setEndereco(e.target.value)} placeholder="https://contaazul.com/?code=…" aria-label="Endereço da página depois de autorizar" autoComplete="off" />
              <button type="submit" className="botao pequeno" disabled={rodando || !endereco.trim()}>{rodando ? "Conectando…" : "Concluir conexão"}</button>
            </form>
          )}
        </div>
        <button type="button" className={`botao ${abriu ? "leve " : ""}pequeno`} disabled={rodando}
          onClick={() => iniciar(async () => {
            const r = await conectarContaAzul();
            if (r.url) { window.open(r.url, "_blank", "noopener"); setAbriu(true); setAviso(null); }
            else setAviso({ ok: false, mensagem: r.erro ?? "Não consegui preparar a conexão." });
          })}>
          <Icone nome="banco" tamanho={15} />{abriu ? "Abrir de novo" : "Conectar Conta Azul"}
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
