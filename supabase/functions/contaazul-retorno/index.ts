// Volta do Conta Azul depois que a Keila autoriza: troca o código pelos tokens, guarda e já puxa as contas.
// Precisa estar cadastrada como "URL de redirecionamento" no app do Portal do Desenvolvedor do Conta Azul.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const TOKEN = "https://api-v2.contaazul.com/oauth/token";
const SISTEMA = "https://coreto-topaz.vercel.app/financeiro/contas";
const RETORNO = `${Deno.env.get("SUPABASE_URL")}/functions/v1/contaazul-retorno`;
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const voltar = (aviso: string, erro = false) => Response.redirect(`${SISTEMA}?${erro ? "caerro" : "aviso"}=${encodeURIComponent(aviso)}`, 302);

Deno.serve(async (req) => {
  const u = new URL(req.url);
  const codigo = u.searchParams.get("code"), estado = u.searchParams.get("state");
  if (u.searchParams.get("error")) return voltar("O Conta Azul não autorizou a conexão.", true);
  if (!codigo || !estado) return voltar("Link de retorno do Conta Azul incompleto.", true);

  const { data: c } = await sb.from("contaazul_conexao").select("estado, estado_por, estado_em").eq("id", 1).maybeSingle();
  const valido = c?.estado && c.estado === estado && c.estado_em && Date.now() - new Date(c.estado_em).getTime() < 20 * 60e3;
  if (!valido) return voltar("Essa autorização expirou. Clique em “Conectar Conta Azul” de novo.", true);

  const env = Object.entries(Deno.env.toObject()).map(([k, v]) => [k.trim().toUpperCase(), v.trim()] as const);
  const ler = (n: string) => env.find(([k]) => k === n)?.[1];
  const id = ler("CONTAAZUL_CLIENT_ID"), segredo = ler("CONTAAZUL_CLIENT_SECRET");
  if (!id || !segredo) return voltar("Faltam os segredos CONTAAZUL_CLIENT_ID e CONTAAZUL_CLIENT_SECRET no Supabase.", true);

  const r = await fetch(TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: `Basic ${btoa(`${id}:${segredo}`)}` },
    body: new URLSearchParams({ grant_type: "authorization_code", code: codigo, redirect_uri: RETORNO, client_id: id }),
  });
  const t = await r.json().catch(() => ({}));
  if (!r.ok || !t.access_token || !t.refresh_token) return voltar(`O Conta Azul recusou a conexão (status ${r.status}). Confira as chaves e a URL de redirecionamento do app.`, true);

  await sb.from("contaazul_conexao").update({
    access_token: t.access_token, refresh_token: t.refresh_token,
    expira_em: new Date(Date.now() + (Number(t.expires_in) || 3600) * 1000).toISOString(),
    conectado_em: new Date().toISOString(), conectado_por: c!.estado_por, estado: null, estado_em: null,
  }).eq("id", 1);

  // Primeira carga em segundo plano (pode levar uns minutos); a tela avisa quando terminar.
  const chamar = fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/contaazul-sincronizar`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${Deno.env.get("SUPABASE_ANON_KEY")}` },
    body: JSON.stringify({ origem: "conexao" }),
  }).catch(() => null);
  // @ts-ignore EdgeRuntime existe no Supabase
  if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(chamar);

  return voltar("Conta Azul conectado! As contas estão sendo puxadas — em alguns minutos aparecem aqui.");
});
