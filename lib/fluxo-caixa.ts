/**
 * Fluxo de caixa previsto: parte do último saldo lançado de cada banco, soma o que entra
 * (contas a receber do Conta Azul e, se pedido, uma estimativa das vendas) e tira as contas
 * a pagar em aberto, dia a dia.
 */
import { diaDaSemana, somarDias, type LinhaValor } from "@/lib/fluxo";

export type Movimento = {
  tipo: "pagar" | "receber";
  vencimento: string;
  quem: string;          // fornecedor ou cliente
  descricao: string;
  conta: string | null;  // conta bancária no Conta Azul
  valor: number;         // em aberto
};

export type MovimentoDia = Movimento & { banco: string; atrasada: boolean };

export type DiaCaixa = {
  data: string;
  entra: number;              // contas a receber
  vendas: number;             // vendas previstas (só no total)
  sai: number;                // contas a pagar
  movimentos: MovimentoDia[];
  saldoTotal: number;         // fim do dia, com as vendas previstas
  saldoBancos: Record<string, number>; // fim do dia, só com o Conta Azul (sem vendas)
};

/** Feriados nacionais fixos (loja fechada: sem venda prevista). */
const FERIADOS = new Set(["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"]);
export const lojaFechada = (data: string) => diaDaSemana(data) === 0 || FERIADOS.has(data.slice(5));

/**
 * Nome do banco de uma conta, para juntar o saldo digitado no fluxo ("Inter")
 * com a conta do Conta Azul ("Banco Inter"). O cartão de crédito sai do banco dele, no dia da fatura.
 */
export function bancoDe(conta: string | null | undefined): string {
  const c = (conta ?? "").trim();
  if (!c) return "Sem conta";
  const t = c.toLowerCase();
  if (/tesouraria|caixa da loja|dinheiro/.test(t)) return "Tesouraria";
  if (t.includes("santander")) return "Santander";
  if (/\binter\b/.test(t)) return "Inter";
  if (/caixa|\bcef\b/.test(t)) return "Caixa";
  if (/pagar\.?-?\s?me/.test(t)) return "Pagar-me";
  if (t.includes("valori")) return "Valori";
  if (/pagseguro|pagbank/.test(t)) return "PagBank";
  if (/nubank|\bnu\b/.test(t)) return "Nubank";
  if (/ita[uú]/.test(t)) return "Itaú";
  if (t.includes("bradesco")) return "Bradesco";
  if (/banco do brasil|\bbb\b/.test(t)) return "Banco do Brasil";
  return c;
}

export const eCartao = (conta: string | null | undefined) => /cart[aã]o/i.test(conta ?? "");

/**
 * Média de vendas por dia da semana (0 = domingo) das últimas semanas.
 * Dias sem venda registrada não entram na média (o robô pode não ter gravado).
 */
export function mediaPorDiaDaSemana(vendas: { dia: string; valor: number }[]): number[] {
  const soma = Array(7).fill(0), qtd = Array(7).fill(0);
  for (const v of vendas) {
    if (!(v.valor > 0) || lojaFechada(v.dia)) continue;
    const d = diaDaSemana(v.dia);
    soma[d] += v.valor; qtd[d] += 1;
  }
  return soma.map((s, d) => (qtd[d] ? Math.round((s / qtd[d]) * 100) / 100 : 0));
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function projetar({ inicio, dias, saldos, movimentos, vendasMedia, comAtrasadas }: {
  inicio: string;               // dia do último saldo lançado
  dias: number;                 // quantos dias mostrar (contando o início)
  saldos: LinhaValor[];         // saldos lançados naquele dia
  movimentos: Movimento[];      // em aberto, vencendo até o fim do período (atrasadas inclusive)
  vendasMedia: number[] | null; // média por dia da semana; null = sem vendas previstas
  comAtrasadas: boolean;        // as vencidas antes do início entram no primeiro dia
}) {
  const fim = somarDias(inicio, dias - 1);
  const saldoBanco: Record<string, number> = {};
  for (const s of saldos) saldoBanco[bancoDe(s.nome)] = r2((saldoBanco[bancoDe(s.nome)] ?? 0) + s.valor);
  const inicial = { ...saldoBanco };
  const saldoInicial = r2(saldos.reduce((t, s) => t + s.valor, 0));

  const porDia = new Map<string, MovimentoDia[]>();
  const atrasadas: MovimentoDia[] = [];
  for (const m of movimentos) {
    if (!(m.valor > 0) || m.vencimento > fim) continue;
    const atrasada = m.vencimento < inicio;
    const md: MovimentoDia = { ...m, banco: bancoDe(m.conta), atrasada };
    if (atrasada) { atrasadas.push(md); if (!comAtrasadas) continue; }
    const d = atrasada ? inicio : m.vencimento;
    porDia.set(d, [...(porDia.get(d) ?? []), md]);
  }

  // Bancos: os do saldo, na ordem digitada, e depois os que só aparecem nas contas.
  const bancos = [...new Set([...saldos.map((s) => bancoDe(s.nome)), ...[...porDia.values()].flat().map((m) => m.banco)])];
  for (const b of bancos) saldoBanco[b] ??= 0;

  let total = saldoInicial;
  const linhas: DiaCaixa[] = [];
  for (let i = 0; i < dias; i++) {
    const data = somarDias(inicio, i);
    const movs = (porDia.get(data) ?? []).sort((a, b) => (a.tipo === b.tipo ? b.valor - a.valor : a.tipo === "receber" ? -1 : 1));
    let entra = 0, sai = 0;
    for (const m of movs) {
      if (m.tipo === "receber") { entra += m.valor; saldoBanco[m.banco] += m.valor; }
      else { sai += m.valor; saldoBanco[m.banco] -= m.valor; }
    }
    // As vendas de hoje ainda vão acontecer; o saldo lançado é o da manhã.
    const vendas = vendasMedia && !lojaFechada(data) ? vendasMedia[diaDaSemana(data)] : 0;
    total = r2(total + entra + vendas - sai);
    linhas.push({
      data, entra: r2(entra), vendas: r2(vendas), sai: r2(sai), movimentos: movs, saldoTotal: total,
      saldoBancos: Object.fromEntries(bancos.map((b) => [b, r2(saldoBanco[b])])),
    });
  }

  const soma = (k: "entra" | "vendas" | "sai") => r2(linhas.reduce((t, l) => t + l[k], 0));
  const menor = linhas.reduce((m, l) => (l.saldoTotal < m.saldoTotal ? l : m), linhas[0]);
  // Para cada banco: o primeiro dia em que fica negativo (sem contar vendas) e o pior saldo.
  const alertas = bancos.map((b) => {
    const neg = linhas.find((l) => l.saldoBancos[b] < 0);
    const pior = linhas.reduce((m, l) => (l.saldoBancos[b] < m.saldoBancos[b] ? l : m), linhas[0]);
    return { banco: b, inicial: inicial[b] ?? 0, primeiroNegativo: neg?.data ?? null, valorNoDia: neg ? neg.saldoBancos[b] : null, pior: pior.saldoBancos[b], piorDia: pior.data, fim: linhas[linhas.length - 1].saldoBancos[b] };
  });

  return {
    inicio, fim, bancos, linhas, saldoInicial, alertas,
    atrasadas: atrasadas.sort((a, b) => a.vencimento.localeCompare(b.vencimento)),
    totais: { entra: soma("entra"), vendas: soma("vendas"), sai: soma("sai"), saldoFinal: linhas[linhas.length - 1].saldoTotal },
    menor: { data: menor.data, valor: menor.saldoTotal },
  };
}
