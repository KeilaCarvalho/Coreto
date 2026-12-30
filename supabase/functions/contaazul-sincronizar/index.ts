// Robô do Conta Azul: puxa contas a pagar e a receber (em aberto, pagas e vencimentos) pela API oficial
// e grava em contas_pagar / contas_receber. Roda de hora em hora pelo pg_cron e pelo botão "Atualizar agora".
// Também prepara a conexão (acao "conectar"): devolve o link de autorização do Conta Azul.
// Segredos: CONTAAZUL_CLIENT_ID e CONTAAZUL_CLIENT_SECRET (painel do Supabase → Edge Functions → Secrets).
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const API = "https://api-v2.contaazul.com";
const TOKEN = "https://api-v2.contaazul.com/oauth/token";
const AUTORIZAR = "https://login.contaazul.com/#/oauth/authorize";
// O app no portal ficou com o retorno padrão (https://contaazul.com): depois de autorizar, a Keila copia o
// endereço da página que abriu e cola no sistema (acao "codigo"). Dá para trocar pelo segredo CONTAAZUL_RETORNO.
const RETORNO = (Deno.env.get("CONTAAZUL_RETORNO") ?? "").trim() || "https://contaazul.com";
const INICIO = "2026-01-01"; // primeiro vencimento que o robô traz (o ano de 2026 inteiro, para os Resultados)

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

const hojeSP = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const somarDias = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const r2 = (n: unknown) => Math.round((Number(n) || 0) * 100) / 100;

function credenciais() {
  const env = Object.entries(Deno.env.toObject()).map(([k, v]) => [k.trim().toUpperCase(), v.trim()] as const);
  const ler = (n: string) => env.find(([k]) => k === n)?.[1];
  const id = ler("CONTAAZUL_CLIENT_ID"), segredo = ler("CONTAAZUL_CLIENT_SECRET");
  if (!id || !segredo) {
    const parecidos = Object.keys(Deno.env.toObject()).filter((k) => /conta|azul|client/i.test(k));
    throw new Error(`Falta cadastrar CONTAAZUL_CLIENT_ID e CONTAAZUL_CLIENT_SECRET nos segredos das Edge Functions.${parecidos.length ? ` Encontrei: ${parecidos.join(", ")}.` : ""}`);
  }
  return { id, segredo };
}

// ── Conectar: só quem lança no financeiro. ──
async function quemPode(req: Request) {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: u } = await sb.auth.getUser(jwt);
  if (!u?.user) return { erro: json({ erro: "Entre no sistema para conectar o Conta Azul." }, 401) };
  const comoUsuario = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false } });
  const { data: pode } = await comoUsuario.rpc("tem_permissao", { p_modulo: "financeiro", p_acao: "criar" });
  if (!pode) return { erro: json({ erro: "Seu perfil não pode conectar o Conta Azul." }, 403) };
  return { usuario: u.user.id };
}

/** Passo 1: gera o "state" e devolve o link de autorização do Conta Azul. */
async function conectar(req: Request) {
  const q0 = await quemPode(req);
  if (q0.erro) return q0.erro;
  const { id } = credenciais();
  const estado = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
  await sb.from("contaazul_conexao").upsert({ id: 1, estado, estado_por: q0.usuario, estado_em: new Date().toISOString() });
  const q = new URLSearchParams({ response_type: "code", client_id: id, redirect_uri: RETORNO, state: estado, scope: "openid profile aws.cognito.signin.user.admin" });
  return json({ url: `${AUTORIZAR}?${q.toString().replace(/%20/g, "+")}` });
}

/** Passo 2: recebe o endereço colado (com ?code=...&state=...), troca pelo acesso e guarda. */
async function concluir(req: Request, endereco: string) {
  const q0 = await quemPode(req);
  if (q0.erro) return q0.erro;
  const texto = String(endereco ?? "").trim();
  const achar = (n: string) => new RegExp(`[?&#]${n}=([^&#\\s]+)`).exec(texto)?.[1];
  const codigo = achar("code") ? decodeURIComponent(achar("code")!) : (/^[\w-]{10,}$/.test(texto) ? texto : null);
  const estado = achar("state") ? decodeURIComponent(achar("state")!) : null;
  if (!codigo) return json({ erro: "Não achei o código no endereço colado. Copie o endereço inteiro da página que abriu depois de autorizar." });
  const { data: c } = await sb.from("contaazul_conexao").select("estado, estado_em").eq("id", 1).maybeSingle();
  if (!c?.estado || !c.estado_em || Date.now() - new Date(c.estado_em).getTime() > 30 * 60e3) return json({ erro: "Essa autorização expirou. Clique em “Conectar Conta Azul” de novo." });
  if (estado && estado !== c.estado) return json({ erro: "Esse endereço é de outra tentativa. Clique em “Conectar Conta Azul” de novo e use o endereço novo." });
  const { id, segredo } = credenciais();
  const r = await fetch(TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: `Basic ${btoa(`${id}:${segredo}`)}` },
    body: new URLSearchParams({ grant_type: "authorization_code", code: codigo, redirect_uri: RETORNO, client_id: id }),
  });
  const t = await r.json().catch(() => ({}));
  if (!r.ok || !t.access_token || !t.refresh_token) {
    return json({ erro: r.status === 400 || r.status === 401
      ? "O Conta Azul não aceitou o código (ele vale só alguns minutos e uma vez). Clique em “Conectar Conta Azul” de novo e cole o endereço logo em seguida. Se repetir, confira o Client Secret no Supabase."
      : `O Conta Azul recusou a conexão (status ${r.status}).` });
  }
  await sb.from("contaazul_conexao").update({
    access_token: t.access_token, refresh_token: t.refresh_token,
    expira_em: new Date(Date.now() + (Number(t.expires_in) || 3600) * 1000).toISOString(),
    conectado_em: new Date().toISOString(), conectado_por: q0.usuario, estado: null, estado_em: null,
  }).eq("id", 1);
  // Primeira carga em segundo plano.
  const carga = rodar("conexao");
  // @ts-ignore EdgeRuntime existe no Supabase
  if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(carga);
  return json({ ok: true });
}

// ── Token: renova quando falta menos de 5 min (o refresh_token gira a cada renovação). ──
async function token(): Promise<string> {
  const { data: c } = await sb.from("contaazul_conexao").select("access_token, refresh_token, expira_em").eq("id", 1).maybeSingle();
  if (!c?.refresh_token) throw new Error("O Conta Azul ainda não foi conectado. Clique em “Conectar Conta Azul”.");
  if (c.access_token && c.expira_em && new Date(c.expira_em).getTime() > Date.now() + 5 * 60e3) return c.access_token;
  const { id, segredo } = credenciais();
  const r = await fetch(TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: `Basic ${btoa(`${id}:${segredo}`)}` },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: c.refresh_token, client_id: id }),
  });
  const t = await r.json().catch(() => ({}));
  if (!r.ok || !t.access_token) throw new Error(`O Conta Azul recusou a renovação do acesso (status ${r.status}). Conecte de novo.`);
  await sb.from("contaazul_conexao").update({
    access_token: t.access_token, refresh_token: t.refresh_token ?? c.refresh_token,
    expira_em: new Date(Date.now() + (Number(t.expires_in) || 3600) * 1000).toISOString(),
  }).eq("id", 1);
  return t.access_token;
}

let acesso = "";
const erros: string[] = [];
async function api<T>(caminho: string, params: Record<string, string | number | undefined> = {}, tentativa = 0): Promise<T> {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)]));
  const r = await fetch(`${API}${caminho}?${q}`, { headers: { Authorization: `Bearer ${acesso}`, Accept: "application/json" } });
  if (r.status === 429 && tentativa < 4) { await new Promise((ok) => setTimeout(ok, 1500 * (tentativa + 1))); return api<T>(caminho, params, tentativa + 1); }
  if (r.status === 401 && tentativa === 0) { await sb.from("contaazul_conexao").update({ expira_em: null }).eq("id", 1); acesso = await token(); return api<T>(caminho, params, 1); }
  if (!r.ok) throw new Error(`Conta Azul ${caminho}: status ${r.status} ${(await r.text()).slice(0, 200)}`);
  return await r.json() as T;
}

type Nome = { id?: string; nome?: string } | null;
type Item = {
  id: string; descricao?: string; data_vencimento: string; data_competencia?: string; status?: string; status_traduzido?: string;
  total?: number; pago?: number; nao_pago?: number; categorias?: Nome[]; fornecedor?: Nome; cliente?: Nome;
};
type Pagina = { itens_totais?: number; itens?: Item[] };
type Tipo = "contas-a-pagar" | "contas-a-receber";

async function buscarTodas(tipo: Tipo, filtros: Record<string, string | undefined>): Promise<Item[]> {
  const todas: Item[] = [];
  for (let pagina = 1; pagina <= 100; pagina++) {
    const p = await api<Pagina>(`/v1/financeiro/eventos-financeiros/${tipo}/buscar`, { pagina, tamanho_pagina: 1000, ...filtros });
    const itens = p.itens ?? [];
    todas.push(...itens);
    if (itens.length < 1000) break;
  }
  return todas;
}

/** A API aceita no máximo 365 dias de vencimento por busca: divide o período em pedaços. */
async function buscarPeriodo(tipo: Tipo, de: string, ate: string, filtros: Record<string, string | undefined> = {}): Promise<Item[]> {
  const todas = new Map<string, Item>();
  for (let ini = de; ini <= ate; ini = somarDias(ini, 360)) {
    const fim = somarDias(ini, 359) < ate ? somarDias(ini, 359) : ate;
    for (const i of await buscarTodas(tipo, { ...filtros, data_vencimento_de: ini, data_vencimento_ate: fim })) todas.set(i.id, i);
  }
  return [...todas.values()];
}

type Conta = { id: string; nome: string; tipo?: string; ativo?: boolean };
async function contasFinanceiras(): Promise<Conta[]> {
  const lista: Conta[] = [];
  for (let pagina = 1; pagina <= 20; pagina++) {
    const p = await api<{ itens?: { id: string; nome: string; tipo?: string; ativo?: boolean }[] }>("/v1/conta-financeira", { pagina, tamanho_pagina: 100 });
    lista.push(...(p.itens ?? []).map((c) => ({ id: c.id, nome: c.nome, tipo: c.tipo, ativo: c.ativo })));
    if ((p.itens ?? []).length < 100) break;
  }
  return lista;
}

const SITUACAO: Record<string, string> = {
  EM_ABERTO: "Em aberto", PENDENTE: "Em aberto", ATRASADO: "Atrasado", RECEBIDO: "Quitado", QUITADO: "Quitado",
  RECEBIDO_PARCIAL: "Quitado parcial", RENEGOCIADO: "Renegociado", PERDIDO: "Perdido", CANCELADO: "Cancelado",
};
const situacao = (i: Item) => SITUACAO[(i.status_traduzido ?? i.status ?? "").toUpperCase()] ?? (i.status_traduzido ?? i.status ?? null);

/** Todas as parcelas do período, cada uma com o nome da conta financeira (o "buscar" não traz a conta). */
async function puxar(tipo: Tipo, de: string, ate: string, contas: Conta[]) {
  const porId = new Map<string, { item: Item; conta: string | null }>();
  for (const c of contas) {
    for (const item of await buscarPeriodo(tipo, de, ate, { ids_contas_financeiras: c.id })) porId.set(item.id, { item, conta: c.nome });
  }
  // O que não tem conta financeira (ou de conta que não veio na lista) entra sem banco.
  for (const item of await buscarPeriodo(tipo, de, ate)) if (!porId.has(item.id)) porId.set(item.id, { item, conta: null });
  return [...porId.values()];
}

/** Datas de pagamento: o "buscar" filtra por data de pagamento, mas não devolve a data — então perguntamos dia a dia. */
async function datasDePagamento(tipo: Tipo, de: string, ate: string, vencDe: string, vencAte: string) {
  const datas = new Map<string, string>();
  for (let d = de; d <= ate; d = somarDias(d, 1)) {
    try {
      for (const i of await buscarPeriodo(tipo, vencDe, vencAte, { data_pagamento_de: d, data_pagamento_ate: d })) datas.set(i.id, d);
    } catch (e) { erros.push(`${tipo} pagos em ${d}: ${e instanceof Error ? e.message : e}`); }
  }
  return datas;
}

const diasEntre = (a: string, b: string) => Math.round((new Date(`${b}T12:00:00Z`).getTime() - new Date(`${a}T12:00:00Z`).getTime()) / 864e5);

/** Contas pagas que ficaram sem data: a baixa foi lançada com data antiga (por exemplo, ao conciliar um mês passado),
 *  fora da janela de dias olhada acima. Acha o dia dividindo o período ao meio, perguntando só por essas contas.
 *  Para no limite de buscas; o que sobrar fica para a próxima rodada. */
async function acharDatasFaltando(tipo: Tipo, faltam: Set<string>, de: string, ate: string, vencDe: string, vencAte: string, limite: { buscas: number }) {
  const datas = new Map<string, string>();
  const pagosEntre = async (a: string, b: string) => {
    limite.buscas--;
    return new Set((await buscarPeriodo(tipo, vencDe, vencAte, { data_pagamento_de: a, data_pagamento_ate: b })).map((i) => i.id));
  };
  // ids já confirmados como pagos entre a e b
  const dividir = async (ids: string[], a: string, b: string): Promise<void> => {
    if (!ids.length) return;
    if (a === b) { for (const id of ids) datas.set(id, a); return; }
    if (limite.buscas <= 0) return;
    const meio = somarDias(a, Math.floor(diasEntre(a, b) / 2));
    const naPrimeira = await pagosEntre(a, meio);
    await dividir(ids.filter((id) => naPrimeira.has(id)), a, meio);
    await dividir(ids.filter((id) => !naPrimeira.has(id)), somarDias(meio, 1), b);
  };
  if (!faltam.size || limite.buscas <= 0) return datas;
  try {
    const noPeriodo = await pagosEntre(de, ate);
    await dividir([...faltam].filter((id) => noPeriodo.has(id)), de, ate);
  } catch (e) { erros.push(`${tipo} sem data de pagamento: ${e instanceof Error ? e.message : e}`); }
  return datas;
}

async function sincronizar(origem: string) {
  const hoje = hojeSP();
  const de = INICIO, ate = somarDias(hoje, 400);
  acesso = await token();
  const contas = await contasFinanceiras();
  const [pagar, receber] = [await puxar("contas-a-pagar", de, ate, contas), await puxar("contas-a-receber", de, ate, contas)];

  // Datas de pagamento: só os dias que ainda não foram olhados (com 3 dias de folga para baixas lançadas atrasadas).
  const { data: cx } = await sb.from("contaazul_conexao").select("pago_ate").eq("id", 1).maybeSingle();
  // Na 1ª vez olha só os últimos 30 dias: o histórico já veio com data de pagamento pela planilha.
  const desdePago = cx?.pago_ate ? somarDias(cx.pago_ate, -3) : somarDias(hoje, -30);
  const [pagosP, pagosR] = [await datasDePagamento("contas-a-pagar", desdePago, hoje, de, ate), await datasDePagamento("contas-a-receber", desdePago, hoje, de, ate)];

  // O que já estava gravado: mantém data de pagamento antiga, nota fiscal, forma etc. (vindos da planilha).
  const antigasP: Record<string, unknown>[] = [];
  for (let i = 0; i < 50000; i += 1000) {
    const { data } = await sb.from("contas_pagar").select("ca_id, chave, pago_em, nota_fiscal, forma, previsto, observacao").gte("vencimento", de).range(i, i + 999);
    antigasP.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const antigaPorCa = new Map(antigasP.filter((a) => a.ca_id).map((a) => [a.ca_id as string, a]));
  const antigaPorChave = new Map(antigasP.filter((a) => a.chave).map((a) => [a.chave as string, a]));
  const antigasR: Record<string, unknown>[] = [];
  for (let i = 0; i < 50000; i += 1000) {
    const { data } = await sb.from("contas_receber").select("ca_id, pago_em").gte("vencimento", de).range(i, i + 999);
    antigasR.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  const pagoAntigoR = new Map(antigasR.map((a) => [a.ca_id as string, a.pago_em as string | null]));

  // Trava de segurança: se a API devolver vazio de repente, não apaga o que já tinha.
  if (!pagar.length && antigasP.length > 20) throw new Error("O Conta Azul não devolveu nenhuma conta a pagar; nada foi apagado. Tente de novo mais tarde.");

  const { data: chaves } = await sb.rpc("chaves_contas_pagar", {
    p_contas: pagar.map(({ item }) => ({ fornecedor: item.fornecedor?.nome ?? "", descricao: item.descricao ?? "", vencimento: item.data_vencimento, valor: r2(item.total) })),
  });
  const chaveDe = (chaves ?? []) as string[];

  const linhasP = pagar.map(({ item, conta }, k) => {
    const chave = chaveDe[k] ?? null;
    const velha = antigaPorCa.get(item.id) ?? (chave ? antigaPorChave.get(chave) : undefined);
    const pago = r2(item.pago);
    return {
      ca_id: item.id, origem: "conta_azul", chave,
      fornecedor: item.fornecedor?.nome ?? "", descricao: item.descricao ?? "",
      categoria: (item.categorias ?? []).map((c) => c?.nome).filter(Boolean).join(", ") || null,
      conta, forma: (velha?.forma as string) ?? null, competencia: item.data_competencia ?? null, vencimento: item.data_vencimento,
      previsto: (velha?.previsto as string) ?? null, situacao: situacao(item),
      valor: r2(item.total), valor_pago: pago, em_aberto: r2(item.nao_pago),
      pago_em: pago > 0 ? (pagosP.get(item.id) ?? (velha?.pago_em as string) ?? null) : null,
      nota_fiscal: (velha?.nota_fiscal as string) ?? null, observacao: (velha?.observacao as string) ?? null,
    };
  });
  // Pagas sem data (baixa com data antiga): completa só essas, sem olhar o ano todo de novo.
  const limite = { buscas: 40 };
  {
    const faltam = new Set(linhasP.filter((l) => l.valor_pago > 0 && !l.pago_em).map((l) => l.ca_id));
    const achadas = await acharDatasFaltando("contas-a-pagar", faltam, de, hoje, de, ate, limite);
    for (const l of linhasP) if (!l.pago_em && achadas.has(l.ca_id)) l.pago_em = achadas.get(l.ca_id)!;
  }
  const linhasR = receber.map(({ item, conta }) => {
    const pago = r2(item.pago);
    return {
      ca_id: item.id, cliente: item.cliente?.nome ?? "", descricao: item.descricao ?? "",
      categoria: (item.categorias ?? []).map((c) => c?.nome).filter(Boolean).join(", ") || null,
      conta, competencia: item.data_competencia ?? null, vencimento: item.data_vencimento, situacao: situacao(item),
      valor: r2(item.total), valor_pago: pago, em_aberto: r2(item.nao_pago),
      pago_em: pago > 0 ? (pagosR.get(item.id) ?? pagoAntigoR.get(item.id) ?? null) : null,
    };
  });

  {
    const faltam = new Set(linhasR.filter((l) => l.valor_pago > 0 && !l.pago_em).map((l) => l.ca_id));
    const achadas = await acharDatasFaltando("contas-a-receber", faltam, de, hoje, de, ate, limite);
    for (const l of linhasR) if (!l.pago_em && achadas.has(l.ca_id)) l.pago_em = achadas.get(l.ca_id)!;
  }

  // Troca tudo do período de uma vez (o que foi excluído no Conta Azul sai daqui também).
  const { error } = await sb.rpc("contaazul_gravar", { p_de: de, p_ate: ate, p_pagar: linhasP, p_receber: linhasR, p_pago_ate: hoje });
  if (error) throw new Error(`Gravar: ${error.message}`);

  // Saldo atual de cada conta ativa (cartões de crédito ficam de fora: a fatura já está nas contas a pagar).
  let saldos = 0;
  for (const c of contas.filter((c) => c.ativo !== false && c.tipo !== "CARTAO_CREDITO")) {
    try {
      const s = await api<{ saldo_atual?: number }>(`/v1/conta-financeira/${c.id}/saldo-atual`);
      if (typeof s.saldo_atual !== "number") continue;
      await sb.from("contaazul_saldos").upsert({ conta_id: c.id, nome: c.nome, tipo: c.tipo ?? null, saldo: r2(s.saldo_atual), atualizado_em: new Date().toISOString() });
      saldos++;
    } catch (e) { erros.push(`saldo ${c.nome}: ${e instanceof Error ? e.message : e}`); }
  }

  const aberto = (l: { em_aberto: number }[]) => r2(l.reduce((t, x) => t + x.em_aberto, 0));
  return {
    pagar: linhasP.length, receber: linhasR.length, contas_financeiras: contas.length, saldos,
    pagar_em_aberto: aberto(linhasP), receber_em_aberto: aberto(linhasR),
    avisos: erros.slice(0, 5),
    sem_data_pagamento: linhasP.filter((l) => l.valor_pago > 0 && !l.pago_em).length + linhasR.filter((l) => l.valor_pago > 0 && !l.pago_em).length,
  };
}

/** Completa datas de pagamento que ficaram faltando num período (uso pontual, em pedaços de poucos dias). */
async function preencherDatas(de: string, ate: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(de) || !/^\d{4}-\d{2}-\d{2}$/.test(ate) || ate < de || ate > somarDias(de, 31)) return { ok: false, erro: "Período inválido (até 31 dias)." };
  acesso = await token();
  const fim = somarDias(hojeSP(), 400);
  let n = 0;
  for (const [tipo, tabela] of [["contas-a-pagar", "contas_pagar"], ["contas-a-receber", "contas_receber"]] as const) {
    const datas = await datasDePagamento(tipo, de, ate, INICIO, fim);
    const porDia = new Map<string, string[]>();
    for (const [id, d] of datas) porDia.set(d, [...(porDia.get(d) ?? []), id]);
    for (const [d, ids] of porDia) {
      const { count } = await sb.from(tabela).update({ pago_em: d }, { count: "exact" }).in("ca_id", ids).is("pago_em", null).gt("valor_pago", 0);
      n += count ?? 0;
    }
  }
  return { ok: true, preenchidas: n, avisos: erros.slice(0, 5) };
}

async function rodar(origem: string) {
  // Sem conexão ainda: não registra erro de hora em hora.
  const { data: cx } = await sb.from("contaazul_conexao").select("refresh_token").eq("id", 1).maybeSingle();
  if (!cx?.refresh_token) return { ok: false, erro: "Conta Azul ainda não conectado." };
  // Evita duas rodando juntas.
  const { data: ultima } = await sb.from("contaazul_sincronizacoes").select("inicio, fim").order("inicio", { ascending: false }).limit(1).maybeSingle();
  if (ultima && !ultima.fim && Date.now() - new Date(ultima.inicio).getTime() < 5 * 60e3) return { ok: false, erro: "Já tem uma atualização rodando." };
  const { data: reg } = await sb.from("contaazul_sincronizacoes").insert({ origem }).select("id").single();
  try {
    const resumo = await sincronizar(origem);
    await sb.from("contaazul_sincronizacoes").update({ fim: new Date().toISOString(), ok: true, resumo }).eq("id", reg!.id);
    return { ok: true, resumo };
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e);
    await sb.from("contaazul_sincronizacoes").update({ fim: new Date().toISOString(), ok: false, erro }).eq("id", reg!.id);
    return { ok: false, erro };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const corpo = await req.json().catch(() => ({})) as { acao?: string; origem?: string; endereco?: string };
  try {
    if (corpo.acao === "conectar") return await conectar(req);
    if (corpo.acao === "codigo") return await concluir(req, corpo.endereco ?? "");
    if (corpo.acao === "datas") return json(await preencherDatas(String((corpo as { de?: string }).de ?? ""), String((corpo as { ate?: string }).ate ?? "")));
  } catch (e) { return json({ erro: e instanceof Error ? e.message : String(e) }, 500); }
  const origem = ["cron", "botao", "conexao"].includes(corpo.origem ?? "") ? corpo.origem! : "manual";
  return json(await rodar(origem));
});
