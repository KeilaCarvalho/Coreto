export const ETIQUETAS: { id: string; nome: string; cor: string }[] = [
  { id: "amarelo", nome: "Amarelo", cor: "#f5b400" },
  { id: "verde", nome: "Verde", cor: "#22a06b" },
  { id: "vermelho", nome: "Vermelho", cor: "#e2483d" },
  { id: "azul", nome: "Azul", cor: "#2f7cf6" },
  { id: "roxo", nome: "Roxo", cor: "#8f5cf7" },
  { id: "rosa", nome: "Rosa", cor: "#e956a8" },
];
export const corEtiqueta = (id: string | null) => ETIQUETAS.find((e) => e.id === id)?.cor;
export const hojeISO = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
export const dataCurta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
export function haQuanto(iso: string) {
  const dias = Math.floor((Date.now() - new Date(iso).getTime()) / 864e5);
  return dias <= 0 ? "hoje" : dias === 1 ? "há 1 dia" : `há ${dias} dias`;
}
/** Soma dias a uma data ISO (AAAA-MM-DD), sem fuso. */
export function somaDias(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const diasEntre = (a: string, b: string) => Math.round((new Date(`${b}T12:00:00Z`).getTime() - new Date(`${a}T12:00:00Z`).getTime()) / 864e5);
