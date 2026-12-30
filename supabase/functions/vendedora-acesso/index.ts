// Login das vendedoras sem e-mail e senha.
// "ativar": link pessoal (gerado pela administração) + PIN novo -> registra o aparelho e devolve uma sessão.
// O mesmo link, já usado, cadastra outro aparelho (ex.: computador) se ela digitar o PIN que já tem.
// "entrar": segredo guardado no celular + PIN -> devolve uma sessão.
// A sessão sai como token de link mágico, que o sistema troca por cookies de login (verifyOtp). Nada é enviado por e-mail.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });

async function sha256(texto: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
function segredoNovo() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const emailDe = (pessoa: string) => `vendedora.${pessoa}@acesso.coreto.app`;

/** Garante o login (auth) da vendedora e devolve o token para abrir a sessão. */
async function sessaoPara(pessoa: string, usuario: string | null, nome: string | null) {
  const email = emailDe(pessoa);
  if (!usuario) {
    const { data, error } = await sb.auth.admin.createUser({
      email, email_confirm: true, app_metadata: { acesso: "vendedora" }, user_metadata: { full_name: nome ?? "Vendedora" },
    });
    let id = data?.user?.id ?? null;
    if (error) {
      // Já existe (tentativa anterior que caiu no meio): procura pelo e-mail.
      const { data: lista } = await sb.auth.admin.listUsers({ page: 1, perPage: 1000 });
      // Só aceita um login que o próprio servidor criou para vendedora (app_metadata não pode ser definido por quem se cadastra).
      id = lista?.users.find((u) => u.email === email && u.app_metadata?.acesso === "vendedora")?.id ?? null;
      if (!id) throw new Error("login");
    }
    const { error: e2 } = await sb.rpc("vend_vincular_usuario", { p_pessoa: pessoa, p_usuario: id });
    if (e2) throw new Error("vincular");
    usuario = id;
  }
  const { data: u } = await sb.auth.admin.getUserById(usuario!);
  const { data, error } = await sb.auth.admin.generateLink({ type: "magiclink", email: u?.user?.email ?? email });
  if (error || !data?.properties?.hashed_token) throw new Error("sessao");
  return data.properties.hashed_token;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ erro: "metodo" }, 405);
  let corpo: { acao?: string; convite?: string; aparelho?: string; pin?: string; descricao?: string };
  try { corpo = await req.json(); } catch { return json({ erro: "corpo" }, 400); }
  const pin = String(corpo.pin ?? "");

  try {
    // Estado do link (sem PIN): "novo" cria PIN; "reuso" cadastra outro aparelho com o PIN que ela já tem.
    if (corpo.acao === "estado") {
      if (!corpo.convite || corpo.convite.length < 30) return json({ estado: "invalido" });
      const { data } = await sb.rpc("vend_convite_estado", { p_token_hash: await sha256(corpo.convite) });
      return json({ estado: typeof data === "string" ? data : "invalido" });
    }
    if (!/^\d{4}$/.test(pin)) return json({ erro: "pin_formato" }, 400);
    if (corpo.acao === "ativar") {
      if (!corpo.convite || corpo.convite.length < 30) return json({ erro: "convite" }, 400);
      const segredo = segredoNovo();
      const { data, error } = await sb.rpc("vend_ativar_link", {
        p_token_hash: await sha256(corpo.convite), p_segredo_hash: await sha256(segredo), p_pin: pin, p_descricao: String(corpo.descricao ?? "").slice(0, 200),
      });
      if (error || !data?.length) return json({ erro: "convite" }, 400);
      const p = data[0] as { pessoa_id: string; usuario_id: string | null; nome: string; resultado: string };
      if (p.resultado !== "ok") return json({ erro: p.resultado }, 400);
      // O celular já ficou cadastrado: mesmo se a sessão falhar agora, ela entra depois só com o PIN.
      try {
        const token = await sessaoPara(p.pessoa_id, p.usuario_id, p.nome);
        return json({ token, aparelho: segredo });
      } catch (e) {
        console.error("vendedora-acesso ativar", e instanceof Error ? e.message : e);
        return json({ aparelho: segredo, erro: "sessao" });
      }
    }
    if (corpo.acao === "entrar") {
      if (!corpo.aparelho || corpo.aparelho.length < 30) return json({ erro: "aparelho" }, 400);
      const { data, error } = await sb.rpc("vend_entrar", { p_segredo_hash: await sha256(corpo.aparelho), p_pin: pin });
      if (error || !data?.length) return json({ erro: "aparelho" }, 400);
      const r = data[0] as { pessoa_id: string | null; usuario_id: string | null; resultado: string };
      if (r.resultado !== "ok") return json({ erro: r.resultado }, 400);
      const token = await sessaoPara(r.pessoa_id!, r.usuario_id, null);
      return json({ token });
    }
    return json({ erro: "acao" }, 400);
  } catch (e) {
    console.error("vendedora-acesso", e instanceof Error ? e.message : e);
    return json({ erro: "falha" }, 500);
  }
});
