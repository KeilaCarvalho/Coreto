"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Icone } from "@/components/icone";
import { bloquearCelular, gerarLinkVendedora } from "@/app/(sistema)/configuracoes/vendedoras/acoes";

/** Botões da administração: gerar o link de primeiro acesso (copiar ou mandar no WhatsApp) e bloquear o celular. */
export function LinkAcesso({ pessoa, nome, temCelular }: { pessoa: string; nome: string; temCelular: boolean }) {
  const [link, setLink] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [indo, comecar] = useTransition();
  const router = useRouter();
  const texto = link ? `Oi, ${nome}! Este é o seu acesso ao sistema da Coreto. Abra no seu celular e crie um PIN de 4 números (vale por 3 dias, uma vez só): ${link}` : "";

  const gerar = () => {
    if (temCelular && !confirm(`O celular atual de ${nome} deixa de funcionar quando ela usar o link novo. Gerar mesmo assim?`)) return;
    comecar(async () => {
      setErro(null); setCopiado(false);
      const r = await gerarLinkVendedora(pessoa);
      if (r.erro) setErro(r.erro); else setLink(r.link!);
      router.refresh();
    });
  };
  const bloquear = () => {
    if (!confirm(`Bloquear o celular de ${nome}? Ela só volta a entrar com um link novo.`)) return;
    comecar(async () => { const r = await bloquearCelular(pessoa); if (r.erro) setErro(r.erro); router.refresh(); });
  };

  return (
    <div className="vd-link">
      <div className="vd-link-botoes">
        <button className="botao pequeno" type="button" onClick={gerar} disabled={indo}>{indo ? "Gerando…" : temCelular ? "Link novo" : "Gerar link de acesso"}</button>
        {temCelular && <button className="botao pequeno leve" type="button" onClick={bloquear} disabled={indo}>Bloquear celular</button>}
      </div>
      {erro && <p className="aviso erro" role="alert"><Icone nome="alerta" />{erro}</p>}
      {link && (
        <div className="vd-link-pronto">
          <code>{link}</code>
          <div className="vd-link-botoes">
            <button className="botao pequeno leve" type="button" onClick={async () => { try { await navigator.clipboard.writeText(texto); setCopiado(true); } catch { setCopiado(false); } }}>
              {copiado ? "Copiado" : "Copiar mensagem"}
            </button>
            <a className="botao pequeno" href={`https://wa.me/?text=${encodeURIComponent(texto)}`} target="_blank" rel="noreferrer"><Icone nome="whatsapp" />Mandar no WhatsApp</a>
          </div>
          <p className="mini">Este link aparece só agora. Se perder, gere outro.</p>
        </div>
      )}
    </div>
  );
}
