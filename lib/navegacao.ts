export type Modulo = "produto" | "producao" | "faccao" | "estoque" | "comercial" | "marketing" | "financeiro" | "pessoas" | "configuracoes" | "tarefas" | "resumo" | "relatorios" | "administrativo";
export type Acao = "ver" | "criar" | "editar" | "aprovar";

import type { NomeIcone } from "@/components/icone";

export type ItemMenu = { rotulo: string; href: string; modulo: Modulo; acao?: Acao; icone: NomeIcone; fase?: string; perfis?: string[] };
export type GrupoMenu = { rotulo: string; itens: ItemMenu[] };

/** Fluxo de caixa ainda em ajuste: por enquanto só o perfil Administração vê. */
export const PERFIS_FLUXO_CAIXA = ["Administração"];

/**
 * Menu do sistema, na ordem do roteiro.
 * Itens com fase aparecem como "em breve" para quem tem acesso ao módulo.
 */
export const MENU: GrupoMenu[] = [
  { rotulo: "Produto", itens: [
    { rotulo: "Catálogo", href: "/produto/catalogo", modulo: "produto", icone: "catalogo" },
    { rotulo: "Precificação", href: "/produto/precificacao", modulo: "produto", acao: "editar", icone: "ficha" },
    { rotulo: "Notas e insumos", href: "/produto/insumos", modulo: "produto", acao: "editar", icone: "arquivo" },
  ] },
  { rotulo: "Produção", itens: [
    { rotulo: "Chegada da facção", href: "/producao/recebimentos", modulo: "faccao", icone: "entrada" },
    { rotulo: "Quadro de produção", href: "/producao/quadro", modulo: "producao", icone: "quadro" },
    { rotulo: "Ficha da semana", href: "/producao/ficha", modulo: "producao", icone: "ficha" },
  ] },
  { rotulo: "Estoque", itens: [
    { rotulo: "Saldos", href: "/estoque/saldos", modulo: "estoque", icone: "saldos" },
    { rotulo: "Movimentações", href: "/estoque/movimentacoes", modulo: "estoque", icone: "movimentos" },
  ] },
  { rotulo: "Vendas", itens: [
    { rotulo: "Caixa", href: "/comercial/caixa", modulo: "comercial", icone: "caixa" },
    { rotulo: "Vendas", href: "/comercial/vendas", modulo: "comercial", acao: "aprovar", icone: "quadro" },
    { rotulo: "Vendedoras e metas", href: "/comercial/vendedoras", modulo: "comercial", acao: "aprovar", icone: "clientes" },
    { rotulo: "Acompanhamento do CRM", href: "/comercial/acompanhamento", modulo: "comercial", acao: "aprovar", icone: "tarefas" },
    { rotulo: "Importar relatórios", href: "/comercial/relatorios", modulo: "relatorios", icone: "arquivo" },
    { rotulo: "CRM · Clientes", href: "/comercial/clientes", modulo: "comercial", icone: "clientes" },
    { rotulo: "Peças para fotos", href: "/marketing", modulo: "marketing", icone: "fotos" },
  ] },
  { rotulo: "Financeiro", itens: [
    { rotulo: "Resumo do dia", href: "/financeiro/resumo", modulo: "resumo", icone: "calendario" },
    { rotulo: "Fluxo financeiro", href: "/financeiro/fluxo", modulo: "financeiro", icone: "financeiro" },
    { rotulo: "Fluxo de caixa", href: "/financeiro/caixa", modulo: "financeiro", icone: "cifrao", perfis: PERFIS_FLUXO_CAIXA },
    { rotulo: "Contas a pagar", href: "/financeiro/contas", modulo: "financeiro", icone: "banco" },
    { rotulo: "Contas a receber", href: "/financeiro/receber", modulo: "financeiro", icone: "entrada" },
    { rotulo: "Resultados", href: "/financeiro/resultados", modulo: "financeiro", icone: "diagonal" },
  ] },
  { rotulo: "Gestão", itens: [
    { rotulo: "Equipe", href: "/pessoas/equipe", modulo: "pessoas", icone: "equipe" },
    { rotulo: "Folha e comissões", href: "/pessoas/folha", modulo: "pessoas", acao: "aprovar", icone: "folha" },
    { rotulo: "Retiradas", href: "/pessoas/retiradas", modulo: "pessoas", acao: "aprovar", icone: "saldos" },
  ] },
  { rotulo: "Administrativo", itens: [
    { rotulo: "Painel adm", href: "/adm", modulo: "administrativo", icone: "calendario" },
    { rotulo: "Manutenção", href: "/adm/manutencao", modulo: "administrativo", icone: "ferramenta" },
    { rotulo: "Vencimentos", href: "/adm/vencimentos", modulo: "administrativo", icone: "relogio" },
    { rotulo: "Fornecedores e contatos", href: "/adm/contatos", modulo: "administrativo", icone: "telefone" },
    { rotulo: "Logins e contas", href: "/adm/logins", modulo: "administrativo", icone: "chave" },
  ] },
  { rotulo: "Configurações", itens: [
    { rotulo: "Acessos", href: "/configuracoes/acessos", modulo: "configuracoes", icone: "acessos" },
    { rotulo: "Celular das vendedoras", href: "/configuracoes/vendedoras", modulo: "configuracoes", acao: "editar", icone: "telefone" },
    { rotulo: "Cadastros", href: "/configuracoes/cadastros", modulo: "configuracoes", icone: "cadastros" },
    { rotulo: "Parceiros", href: "/configuracoes/parceiros", modulo: "configuracoes", icone: "parceiros" },
  ] },
];

/** Menu filtrado pelas permissões (e, quando o item pede, pelo perfil) de quem está logado. */
export function menuPara(pode: (modulo: Modulo, acao?: Acao) => boolean, perfilNome: string | null = null): GrupoMenu[] {
  return MENU.map((g) => ({
    ...g,
    itens: g.itens.filter((i) => pode(i.modulo, i.acao) && (!i.perfis || (perfilNome !== null && i.perfis.includes(perfilNome)))),
  })).filter((g) => g.itens.length);
}

export const EM_BREVE: Record<string, { titulo: string; fase: string; texto: string }> = {
  fichas: { titulo: "Fichas técnicas", fase: "Fase 1", texto: "A ficha técnica e a precificação do sistema antigo passam a ficar ligadas a cada produto do catálogo." },
  quadro: { titulo: "Quadro de produção", fase: "Fase 2", texto: "Cada card é uma ordem de produção, do desenvolvimento ao estoque. Substitui o Trello." },
  faccoes: { titulo: "Facções e corte", fase: "Fase 2", texto: "Remessas, retornos, saldo de peças em cada facção, corte terceirizado por diária e fechamento do pagamento." },
  caixa: { titulo: "Caixa", fase: "Fase 3", texto: "Venda por código de barras, NFC-e emitida pela API e baixa automática no estoque." },
  clientes: { titulo: "Clientes", fase: "Fase 3", texto: "O CRM atual, ligado às vendas feitas no caixa." },
  marketing: { titulo: "Peças para fotos", fase: "Fase 4", texto: "Saídas e devoluções de peças para fotos, com quem está cada peça e o que está atrasado." },
  folha: { titulo: "Folha e retiradas", fase: "Fase 4", texto: "Retiradas ligadas ao estoque e descontadas no fechamento da folha." },
  financeiro: { titulo: "Caixa e contas", fase: "Fase 5", texto: "Fluxo de caixa, contas a pagar e receber e DRE lidos dos lançamentos." },
};
