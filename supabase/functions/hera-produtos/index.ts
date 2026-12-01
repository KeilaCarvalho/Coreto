// Puxa do HeraDash os produtos da loja com estoque por cor e tamanho e grava no sistema
// (produtos, variantes e saldo da Loja). Roda uma vez por dia, em páginas de 100 produtos que se encadeiam.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const BASE = "https://dashboard.herasoft.com.br";
const LOJA = 79; // CORETO
const POR_PAGINA = 100;
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const hojeSP = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

async function entrar(): Promise<string> {
  const env = Object.entries(Deno.env.toObject()).map(([k, v]) => [k.trim().toUpperCase(), v] as const);
  const ler = (...nomes: string[]) => nomes.map((n) => env.find(([k]) => k === n)?.[1]).find(Boolean);
  const email = ler("HERA_EMAIL", "EMAIL")?.trim(), senha = ler("HERA_SENHA", "SENHA");
  if (!email || !senha) throw new Error("Falta cadastrar HERA_EMAIL e HERA_SENHA nos segredos das Edge Functions.");
  const r = await fetch(`${BASE}/api/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, senha }) });
  if (!r.ok) throw new Error(`O HeraDash recusou o login (status ${r.status}).`);
  const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  await sb.from("hera_sessao").upsert({ id: 1, cookie, expira: new Date(Date.now() + 3.5 * 3600e3).toISOString() });
  return cookie;
}
let cookie = "";
async function api<T>(caminho: string, tentativa = 0): Promise<T | null> {
  const r = await fetch(`${BASE}${caminho}`, { headers: { cookie } });
  if ((r.status === 401 || r.status === 403) && tentativa === 0) { cookie = await entrar(); return api<T>(caminho, 1); }
  if (!r.ok) return null;
  try { return JSON.parse(await r.text()) as T; } catch { return null; }
}

// O HeraDash às vezes devolve acento "quebrado" (ex.: "NÃ“" no lugar de "NÓ").
const consertar = (s: string) => {
  if (!/[ÃÂ]/.test(s) || [...s].some((c) => c.charCodeAt(0) > 255)) return s;
  try { return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from([...s].map((c) => c.charCodeAt(0)))); } catch { return s; }
};
const PREP = new Set(["DA", "DE", "DO", "DAS", "DOS", "E", "COM"]);
const bonito = (s: string) => consertar(s).replace(/\s+/g, " ").trim().split(" ")
  .map((w, i) => (i && PREP.has(w.toUpperCase()) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())).join(" ");

type ProdHera = { CODE_PROD: number; REF_PROD: string; DESC_PROD: string; COL_PROD: string; SGRP_PROD: string; VLR_VENDA: number };

async function emParalelo<T, R>(itens: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const saida: R[] = new Array(itens.length); let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < itens.length) { const k = i++; saida[k] = await f(itens[k]); } }));
  return saida;
}

async function rodarPagina(pagina: number) {
  const { data: ses } = await sb.from("hera_sessao").select("cookie, expira").eq("id", 1).maybeSingle();
  cookie = ses?.cookie && ses.expira && new Date(ses.expira).getTime() > Date.now() + 5 * 60e3 ? ses.cookie : await entrar();

  const lista = await api<{ data: ProdHera[]; total: number }>(`/api/produtos?loja=${LOJA}&page=${pagina}&limit=${POR_PAGINA}&search=`);
  if (!lista) throw new Error("O HeraDash não devolveu a lista de produtos.");
  const { data: ja } = await sb.from("produtos").select("hera_codigo").not("hera_codigo", "is", null).limit(5000);
  const existentes = new Set((ja ?? []).map((p) => p.hera_codigo as number));

  const produtos = await emParalelo(lista.data ?? [], 4, async (p) => {
    const cores = (await api<{ CODE_COR: number; NOME_COR: string }[]>(`/api/produtos/variacoes?loja=${LOJA}&prod=${p.CODE_PROD}`)) ?? [];
    const variantes: { cor_codigo: number; cor_nome: string; tamanho: string; qtd: number }[] = [];
    for (const c of cores) {
      const est = (await api<{ GRAD_PROD: string; EST_PROD: number }[]>(`/api/produtos/estoque?loja=${LOJA}&prod=${p.CODE_PROD}&cor=${c.CODE_COR}`)) ?? [];
      for (const e of est) if (e.GRAD_PROD?.trim()) variantes.push({ cor_codigo: c.CODE_COR, cor_nome: consertar(c.NOME_COR).trim(), tamanho: e.GRAD_PROD.trim().toUpperCase(), qtd: Math.max(0, Math.round(Number(e.EST_PROD) || 0)) });
    }
    const total = variantes.reduce((t, v) => t + v.qtd, 0);
    // Entra quem tem estoque; quem já foi importado continua (para zerar o saldo quando acabar).
    if (!variantes.length || (total <= 0 && !existentes.has(p.CODE_PROD))) return null;
    // Do produto que entra, só leva as cores que têm ou já tiveram peça (evita criar dezenas de variações vazias).
    const coresComPeca = new Set(variantes.filter((v) => v.qtd > 0).map((v) => v.cor_codigo));
    const vs = existentes.has(p.CODE_PROD) ? variantes : variantes.filter((v) => coresComPeca.has(v.cor_codigo));
    return {
      codigo: p.CODE_PROD, referencia: String(p.REF_PROD ?? "").trim() || String(p.CODE_PROD), nome: bonito(p.DESC_PROD ?? ""),
      colecao: consertar(p.COL_PROD ?? "").trim(), subgrupo: consertar(p.SGRP_PROD ?? "").trim(), preco: Number(p.VLR_VENDA) || null, variantes: vs,
    };
  });
  const enviar = produtos.filter(Boolean);
  let resumo = { produtos: 0, novos: 0, variantes_novas: 0, ajustes: 0 };
  if (enviar.length) {
    const { data, error } = await sb.rpc("hera_produtos_gravar", { p_produtos: enviar });
    if (error) throw new Error(`Gravar produtos: ${error.message}`);
    resumo = data as typeof resumo;
  }
  return { pagina, lidos: lista.data?.length ?? 0, total: lista.total, ...resumo, ultima: pagina * POR_PAGINA >= (lista.total ?? 0) };
}

Deno.serve(async (req) => {
  const corpo = await req.json().catch(() => ({})) as { pagina?: number; encadear?: boolean };
  const pagina = Math.max(1, Math.floor(Number(corpo.pagina) || 1));
  const encadear = corpo.encadear !== false;
  try {
    const r = await rodarPagina(pagina);
    if (!r.ultima && encadear) {
      const prox = fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/hera-produtos`, {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: req.headers.get("Authorization") ?? "" },
        body: JSON.stringify({ pagina: pagina + 1 }),
        signal: AbortSignal.timeout(4000), // só dispara a próxima página; ela segue sozinha
      }).catch(() => null);
      // @ts-ignore EdgeRuntime existe no Supabase
      if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(prox);
    }
    if (r.ultima) await sb.from("hera_sessao").update({ produtos_em: hojeSP() }).eq("id", 1);
    return Response.json({ ok: true, ...r });
  } catch (e) {
    const erro = e instanceof Error ? e.message : String(e);
    console.error("hera-produtos", pagina, erro);
    return Response.json({ ok: false, pagina, erro });
  }
});
