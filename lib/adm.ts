export const TIPOS_CONTATO: Record<string, string> = {
  fornecedor: "Fornecedor",
  manutencao: "Manutenção",
  servico: "Serviço",
  contador: "Contabilidade",
  banco: "Banco",
  governo: "Órgão público",
  faccao: "Facção",
  cortador: "Cortador",
  fotografo: "Fotógrafo",
  modelo: "Modelo",
  influenciadora: "Influenciadora",
  outro: "Outro",
};

export const CATEGORIAS_VENC: Record<string, string> = {
  contrato: "Contrato",
  aluguel: "Aluguel",
  alvara: "Alvará",
  certificado: "Certificado digital",
  seguro: "Seguro",
  assinatura: "Assinatura",
  licenca: "Licença",
  outro: "Outro",
};

export const CATEGORIAS_LOGIN: Record<string, string> = {
  banco: "Banco",
  cartao: "Cartão",
  sistema: "Sistema",
  governo: "Governo",
  email: "E-mail",
  rede_social: "Rede social",
  fornecedor: "Portal de fornecedor",
  outro: "Outro",
};

export const REPETIR: { valor: string; rotulo: string }[] = [
  { valor: "", rotulo: "Não repete" },
  { valor: "1", rotulo: "Todo mês" },
  { valor: "2", rotulo: "A cada 2 meses" },
  { valor: "3", rotulo: "A cada 3 meses" },
  { valor: "6", rotulo: "A cada 6 meses" },
  { valor: "12", rotulo: "Todo ano" },
  { valor: "24", rotulo: "A cada 2 anos" },
];
export const rotuloRepetir = (m: number | null) => (m ? REPETIR.find((r) => r.valor === String(m))?.rotulo ?? `A cada ${m} meses` : null);

/** Só números, para os links de ligar e do WhatsApp (com 55 do Brasil). */
export function linkTelefone(tel: string | null) {
  const d = (tel ?? "").replace(/\D/g, "");
  if (d.length < 8) return null;
  const br = d.length <= 11 ? `55${d}` : d;
  return { ligar: `tel:+${br}`, whats: `https://wa.me/${br}` };
}

export const diasAte = (iso: string, hoje: string) =>
  Math.round((new Date(`${iso}T12:00:00`).getTime() - new Date(`${hoje}T12:00:00`).getTime()) / 864e5);

export function quandoVence(iso: string | null, hoje: string) {
  if (!iso) return { texto: "sem data", classe: "neutra" };
  const d = diasAte(iso, hoje);
  if (d < 0) return { texto: `atrasado ${-d} dia${d === -1 ? "" : "s"}`, classe: "erro" };
  if (d === 0) return { texto: "hoje", classe: "erro" };
  if (d === 1) return { texto: "amanhã", classe: "alerta" };
  if (d <= 30) return { texto: `em ${d} dias`, classe: d <= 7 ? "alerta" : "info" };
  return { texto: `em ${d} dias`, classe: "neutra" };
}
