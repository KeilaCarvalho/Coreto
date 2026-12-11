export type Metas = { meta1?: number | null; meta2?: number | null; meta3?: number | null };

/** Próxima meta a bater, quanto falta e quanto precisa vender por dia (recalculado com o que já vendeu). */
export function ritmoMeta(m: Metas, mes: number, ateOntem: number, hoje: number, diasRestantes: number) {
  const lista = [m.meta1, m.meta2, m.meta3].map(Number).filter((v) => v > 0).sort((a, b) => a - b);
  if (!lista.length) return null;
  const batidas = lista.filter((v) => mes >= v).length;
  const alvo = lista[Math.min(batidas, lista.length - 1)];
  const todas = batidas === lista.length;
  const falta = Math.max(0, alvo - mes);
  const dias = Math.max(diasRestantes, 1);
  const porDia = Math.max(0, (alvo - ateOntem) / dias);
  const faltaHoje = Math.max(0, porDia - hoje);
  return { lista, batidas, alvo, numero: Math.min(batidas, lista.length - 1) + 1, todas, falta, porDia, faltaHoje, porDiaDepois: diasRestantes > 1 ? falta / (diasRestantes - 1) : falta, pct: Math.min(100, (mes / alvo) * 100) };
}
