/** Caixa da loja: formas de pagamento, máquinas e contas usadas na tela. */

export type Forma = "pix" | "dinheiro" | "debito" | "credito" | "link" | "pix_parcelado" | "boleto" | "voucher";
export type Maquina = "pagseguro" | "getnet" | "valori" | "pagarme";

export const FORMAS: { id: Forma; nome: string; maquinas?: Maquina[]; parcelas?: number }[] = [
  { id: "pix", nome: "Pix" },
  { id: "credito", nome: "Crédito", maquinas: ["getnet", "pagseguro", "valori"], parcelas: 12 },
  { id: "debito", nome: "Débito", maquinas: ["getnet", "pagseguro", "valori"] },
  { id: "dinheiro", nome: "Dinheiro" },
  { id: "link", nome: "Link de pagamento", maquinas: ["pagseguro", "pagarme"], parcelas: 12 },
  { id: "pix_parcelado", nome: "Pix parcelado", parcelas: 6 },
  { id: "voucher", nome: "Voucher Coreto" },
  { id: "boleto", nome: "Boleto" },
];

export const MAQUINAS: Record<Maquina, string> = { pagseguro: "PagSeguro", getnet: "Getnet", valori: "Valori", pagarme: "Pagar.me" };

export const nomeForma = (f: string) => FORMAS.find((x) => x.id === f)?.nome ?? f;

/** Rótulo curto de um pagamento: "Crédito 5x · Getnet". */
export function rotuloPagamento(p: { forma: string; maquina?: string | null; parcelas?: number | null }) {
  const n = nomeForma(p.forma) + ((p.parcelas ?? 1) > 1 ? ` ${p.parcelas}x` : "");
  return p.maquina ? `${n} · ${MAQUINAS[p.maquina as Maquina] ?? p.maquina}` : n;
}

/**
 * Taxa total (venda + antecipação) Visa/Master presencial, pelo levantamento de 24/11
 * (doc "Taxas de maquininha"). Serve só para sugerir a máquina mais barata no crédito.
 */
const TAXA_CREDITO: Record<"getnet" | "pagseguro" | "valori", number[]> = {
  //          1x    2x    3x    4x    5x    6x    7x    8x    9x   10x   11x   12x
  getnet:    [2.94, 3.82, 4.49, 5.17, 5.84, 6.52, 7.59, 8.27, 8.94, 9.62, 10.29, 10.96],
  pagseguro: [6.99, 5.42, 5.42, 5.42, 5.42, 5.42, 6.11, 6.11, 6.11, 6.11, 6.11, 6.11],
  valori:    [5.05, 6.12, 6.82, 7.52, 8.22, 8.92, 9.85, 10.4, 11.0, 11.6, 12.2, 12.8],
};
export function maquinaMaisBarata(parcelas: number): { maquina: Maquina; taxa: number } {
  const i = Math.min(Math.max(parcelas, 1), 12) - 1;
  const [m, t] = (Object.entries(TAXA_CREDITO) as [Maquina, number[]][]).sort((a, b) => a[1][i] - b[1][i])[0];
  return { maquina: m, taxa: t[i] };
}

export const r2 = (n: number) => Math.round(n * 100) / 100;
