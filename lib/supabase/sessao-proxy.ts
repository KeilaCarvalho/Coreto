import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { COOKIE_APARELHO } from "@/lib/vendedora";

const ROTAS_PUBLICAS = ["/entrar", "/auth", "/acesso"];

/** Renova a sessão a cada requisição e manda para /entrar quem não está logado. */
export async function atualizarSessao(request: NextRequest) {
  // Link de e-mail que caiu fora de /auth/confirmar (ex.: na página inicial): leva para a confirmação.
  const codigo = request.nextUrl.searchParams.get("code");
  if (codigo && !request.nextUrl.pathname.startsWith("/auth")) {
    const url = request.nextUrl.clone();
    url.pathname = "/auth/confirmar";
    url.search = "";
    url.searchParams.set("code", codigo);
    return NextResponse.redirect(url);
  }
  // O caminho vai junto para o layout saber em que tela a vendedora está.
  const seguir = () => {
    const h = new Headers(request.headers);
    h.set("x-caminho", request.nextUrl.pathname);
    return NextResponse.next({ request: { headers: h } });
  };
  let resposta = seguir();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(lista) {
          lista.forEach(({ name, value }) => request.cookies.set(name, value));
          resposta = seguir();
          lista.forEach(({ name, value, options }) => resposta.cookies.set(name, value, options));
        },
      },
    },
  );

  // getClaims confere a assinatura do token aqui mesmo (chave pública em cache), sem ir ao servidor de login a cada clique.
  const { data } = await supabase.auth.getClaims();
  const publica = ROTAS_PUBLICAS.some((rota) => request.nextUrl.pathname.startsWith(rota));
  if (!data?.claims && !publica) {
    const url = request.nextUrl.clone();
    // Celular registrado de vendedora: vai direto para o PIN.
    url.pathname = request.cookies.has(COOKIE_APARELHO) ? "/acesso" : "/entrar";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return resposta;
}
