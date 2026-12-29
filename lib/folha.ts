/** Folha: comissão das vendedoras e vale-transporte + ajuda de custo. Conta usada na tela e no PDF. */

export type Regra = {
  pessoa_id: string; ativo: boolean; comissao_percentual: number | null; nome_no_fluxo: string | null;
  recebe_vt: boolean; vt_conta_sabado: boolean; vt_tarifa: number; vt_desconta: boolean;
  salario_base: number | null; vt_desconto_valor: number | null; ajuda_custo: number; bonus_fixo: number; observacao: string | null;
  // "vendas": % sobre o que a pessoa vendeu · "loja": % sobre o total da loja, com metas (gerente) · "diaria": diárias (corte)
  tipo_comissao?: TipoComissao | null; metas?: Meta[] | null; fixo_mensal?: number | null; valor_diaria?: number | null;
};
export type TipoComissao = "vendas" | "loja" | "diaria";
export type Meta = { a_partir: number; percentual: number };
export type Diaria = { id: number; pessoa_id: string; data: string; pecas: number | null; valor: number; observacao: string | null };

/** Percentual da maior meta alcançada (metas em ordem de valor). */
export function metaAlcancada(metas: Meta[] | null | undefined, vendas: number) {
  const l = [...(metas ?? [])].sort((a, b) => a.a_partir - b.a_partir);
  let atual: Meta | null = null, proxima: Meta | null = null;
  for (const m of l) { if (vendas >= m.a_partir) atual = m; else { proxima = m; break; } }
  return { atual, proxima, nivel: atual ? l.indexOf(atual) : -1 };
}
/** Regras do cartaz de premiação do mês (tabela premiacoes): comissão da vendedora pela meta mensal batida. */
export type Premiacao = { mensal: { meta: number; comissao: number; premio?: string }[]; comissao_sem_meta: number };

/** Comissão da vendedora pelo cartaz do mês: a da maior meta batida, ou a de "meta não atingida". */
export function comissaoDoCartaz(p: Premiacao, vendas: number) {
  const metas = [...(p.mensal ?? [])].sort((a, b) => a.meta - b.meta);
  let atual: (typeof metas)[number] | null = null;
  for (const m of metas) if (vendas >= Number(m.meta)) atual = m;
  return { percentual: atual ? Number(atual.comissao) : Number(p.comissao_sem_meta), meta: atual ? Number(atual.meta) : null };
}

export type Pessoa = { id: string; nome: string; nome_vendas?: string | null };
export type Folha = { mes: string; vt_inicio: string; vt_fim: string; feriados: string[]; fechada_em: string | null };
export type Ajuste = { pessoa_id: string; realizado: number | null; dias_vt: number | null; percentual?: number | null };
export type Item = { id: number; pessoa_id: string; parte: "comissao" | "vt"; tipo: string; descricao: string | null; valor: number };

export const TIPOS_ITEM = [
  { valor: "retirada", rotulo: "Retirada de mercadoria", sinal: -1 },
  { valor: "adiantamento", rotulo: "Adiantamento", sinal: -1 },
  { valor: "desconto", rotulo: "Desconto", sinal: -1 },
  { valor: "premio", rotulo: "Prêmio", sinal: 1 },
  { valor: "bonus", rotulo: "Bônus", sinal: 1 },
  { valor: "diferenca", rotulo: "Diferença", sinal: 0 },
  { valor: "outro", rotulo: "Outro", sinal: 0 },
] as const;
export const tipoItem = (v: string) => TIPOS_ITEM.find((t) => t.valor === v) ?? TIPOS_ITEM[TIPOS_ITEM.length - 1];

const r2 = (n: number) => Math.round(n * 100) / 100;
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/**
 * Acha a venda de cada pessoa na Equipe do fluxo (que o robô do HeraDash atualiza de hora em hora).
 * O nome no fluxo muda ("Katia", "Katiane", "KATIANE BEZERRA"): tenta o nome exato e depois o começo do nome,
 * pelo "nome no fluxo" da regra, pelo nome da pessoa e pelo nome no relatório de vendas.
 */
export function casarEquipe(regras: Regra[], pessoas: Pessoa[], equipe: { nome: string; valor: number }[]) {
  const livres = equipe.map((e) => ({ k: norm(e.nome), valor: Number(e.valor) || 0, usado: false }));
  const achado = new Map<string, number>();
  const nomes = (r: Regra) => { const p = pessoas.find((x) => x.id === r.pessoa_id); return [r.nome_no_fluxo, p?.nome_vendas, p?.nome].filter(Boolean).map((x) => norm(x!)).filter((x) => x.length >= 3); };
  const passo = (teste: (c: string, k: string) => boolean) => {
    for (const r of regras) {
      if (achado.has(r.pessoa_id)) continue;
      const e = livres.find((l) => !l.usado && nomes(r).some((c) => teste(c, l.k)));
      if (e) { e.usado = true; achado.set(r.pessoa_id, e.valor); }
    }
  };
  passo((c, k) => c === k);
  passo((c, k) => k.length >= 4 && (c.startsWith(k) || k.startsWith(c)));
  return { porPessoa: achado, sobra: equipe.filter((_, i) => !livres[i].usado) };
}

/* ---------- datas ---------- */
const meioDia = (iso: string) => new Date(`${iso}T12:00:00Z`);
const mais = (iso: string, n: number) => { const d = meioDia(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** Período padrão do VT da folha de um mês: do dia 8 do mês seguinte ao dia 7 do outro (folha de outubro → 08/11 a 07/12). */
export function periodoPadrao(mes: string) {
  const [a, m] = mes.split("-").map(Number);
  const prox = new Date(Date.UTC(a, m, 8)), depois = new Date(Date.UTC(a, m + 1, 7));
  return { inicio: prox.toISOString().slice(0, 10), fim: depois.toISOString().slice(0, 10) };
}

/** Domingo de Páscoa (algoritmo de Meeus). */
function pascoa(ano: number) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

/** Feriados nacionais (e Sexta-feira Santa) que caem no período. Ajustável na folha. */
export function feriadosDoPeriodo(inicio: string, fim: string) {
  const fixos = ["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"];
  const saida: string[] = [];
  for (let ano = Number(inicio.slice(0, 4)); ano <= Number(fim.slice(0, 4)); ano++) {
    for (const f of fixos) saida.push(`${ano}-${f}`);
    saida.push(mais(pascoa(ano), -2));
  }
  return saida.filter((d) => d >= inicio && d <= fim && meioDia(d).getUTCDay() !== 0).sort();
}

/** Dias de trabalho no período: tira domingos, sábados (se não conta) e feriados. */
export function diasDeTrabalho(inicio: string, fim: string, contaSabado: boolean, feriados: string[]) {
  let n = 0;
  for (let d = inicio; d <= fim; d = mais(d, 1)) {
    const w = meioDia(d).getUTCDay();
    if (w === 0 || (w === 6 && !contaSabado) || feriados.includes(d)) continue;
    n++;
  }
  return n;
}

/* ---------- cálculo ---------- */
export type LinhaFolha = {
  pessoa: Pessoa; regra: Regra;
  // comissão
  vendedora: boolean; realizado: number; realizadoDoFluxo: boolean; percentual: number; percentualAjustado: boolean; comissao: number;
  // comissão pelo cartaz de premiação do mês (null = não usa cartaz) e a meta mensal batida
  pelaPremiacao: boolean; metaCartaz: number | null;
  itensComissao: Item[]; somaComissao: number;
  // vale-transporte e ajuda de custo
  dias: number; diasAjustados: boolean; vt: number; descontoVt: number; ajudaCusto: number; bonusFixo: number;
  itensVt: Item[]; somaVt: number;
  // gerente (loja) e corte (diárias)
  tipo: TipoComissao; fixo: number; diarias: Diaria[]; pecas: number;
  total: number;
};

export function calcularFolha(args: {
  folha: Folha; pessoas: Pessoa[]; regras: Regra[]; equipeFluxo: { nome: string; valor: number }[]; ajustes: Ajuste[]; itens: Item[];
  vendasLoja?: number; diarias?: Diaria[]; premiacao?: Premiacao | null;
}): LinhaFolha[] {
  const { folha, pessoas, regras, equipeFluxo, ajustes, itens } = args;
  const tipoDe = (r: Regra): TipoComissao => r.tipo_comissao ?? "vendas";
  const fluxo = casarEquipe(regras.filter((r) => r.comissao_percentual != null && tipoDe(r) === "vendas"), pessoas, equipeFluxo).porPessoa;
  return regras.filter((r) => r.ativo).map((regra) => {
    const pessoa = pessoas.find((p) => p.id === regra.pessoa_id) ?? { id: regra.pessoa_id, nome: "?" };
    const ajuste = ajustes.find((a) => a.pessoa_id === regra.pessoa_id);
    const meus = itens.filter((i) => i.pessoa_id === regra.pessoa_id);

    const tipo = tipoDe(regra);
    const vendedora = tipo === "vendas" && regra.comissao_percentual != null;
    // Gerente: % sobre o total da loja, pela meta alcançada. Vendedora: % sobre o que vendeu.
    const doFluxo = tipo === "loja" ? args.vendasLoja : tipo === "vendas" ? fluxo.get(regra.pessoa_id) : undefined;
    const diarias = tipo === "diaria" ? (args.diarias ?? []).filter((d) => d.pessoa_id === regra.pessoa_id) : [];
    const realizado = tipo === "diaria" ? diarias.length : ajuste?.realizado != null ? Number(ajuste.realizado) : doFluxo ?? 0;
    // Vendedora com cartaz de premiação no mês: a comissão segue a meta mensal batida (ex.: 3,5% sem meta, 4% / 4,5% / 5%).
    const cartaz = vendedora && args.premiacao?.mensal?.length ? comissaoDoCartaz(args.premiacao, realizado) : null;
    const pctRegra = tipo === "loja" ? (metaAlcancada(regra.metas, realizado).atual?.percentual ?? Number(regra.comissao_percentual ?? 0))
      : cartaz ? cartaz.percentual : Number(regra.comissao_percentual ?? 0);
    const percentual = tipo === "diaria" ? 0 : ajuste?.percentual != null ? Number(ajuste.percentual) : pctRegra;
    const comissao = tipo === "diaria" ? r2(diarias.reduce((t, d) => t + Number(d.valor), 0)) : vendedora || tipo === "loja" ? r2(realizado * percentual) : 0;
    const fixo = Number(regra.fixo_mensal) || 0;
    const itensComissao = meus.filter((i) => i.parte === "comissao");
    const somaComissao = r2(comissao + fixo + itensComissao.reduce((t, i) => t + Number(i.valor), 0));

    const diasCalc = regra.recebe_vt ? diasDeTrabalho(folha.vt_inicio, folha.vt_fim, regra.vt_conta_sabado, folha.feriados ?? []) : 0;
    const dias = ajuste?.dias_vt != null ? ajuste.dias_vt : diasCalc;
    const vt = regra.recebe_vt ? r2(dias * Number(regra.vt_tarifa)) : 0;
    // Desconto do VT: 6% do salário, limitado ao valor do vale. Sem salário cadastrado, usa o valor informado.
    const descontoVt = regra.recebe_vt && regra.vt_desconta
      ? r2(Math.min(vt, regra.salario_base != null ? Number(regra.salario_base) * 0.06 : Number(regra.vt_desconto_valor ?? 0)))
      : 0;
    const ajudaCusto = Number(regra.ajuda_custo) || 0;
    const bonusFixo = Number(regra.bonus_fixo) || 0;
    const itensVt = meus.filter((i) => i.parte === "vt");
    const somaVt = r2(vt - descontoVt + ajudaCusto + bonusFixo + itensVt.reduce((t, i) => t + Number(i.valor), 0));

    return {
      pessoa, regra, vendedora, realizado, realizadoDoFluxo: ajuste?.realizado == null && doFluxo !== undefined, percentual, percentualAjustado: ajuste?.percentual != null, comissao,
      pelaPremiacao: cartaz != null, metaCartaz: cartaz?.meta ?? null,
      itensComissao, somaComissao, dias, diasAjustados: ajuste?.dias_vt != null, vt, descontoVt, ajudaCusto, bonusFixo, itensVt, somaVt,
      tipo, fixo, diarias, pecas: diarias.reduce((t, d) => t + (Number(d.pecas) || 0), 0),
      total: r2(somaComissao + somaVt),
    };
  }).sort((a, b) => Number(b.vendedora) - Number(a.vendedora) || b.realizado - a.realizado || a.pessoa.nome.localeCompare(b.pessoa.nome));
}

export const dataBR = (iso: string) => iso.split("-").reverse().join("/");
export const percentualBR = (p: number) => `${(p * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
