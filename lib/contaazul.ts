import type { SupabaseClient } from "@supabase/supabase-js";

const hora = (iso: string) => {
  const d = new Date(iso);
  const dia = (x: Date) => x.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const hh = d.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
  if (dia(d) === dia(new Date())) return `hoje às ${hh}`;
  if (dia(d) === dia(new Date(Date.now() - 864e5))) return `ontem às ${hh}`;
  return `${dia(d).slice(8, 10)}/${dia(d).slice(5, 7)} às ${hh}`;
};

/** Situação da conexão com o Conta Azul para a faixa das telas de contas. */
export async function estadoContaAzul(sb: SupabaseClient) {
  const [{ data: st }, { data: ok }, { data: ult }] = await Promise.all([
    sb.rpc("contaazul_status"),
    sb.from("contaazul_sincronizacoes").select("fim").eq("ok", true).order("inicio", { ascending: false }).limit(1).maybeSingle(),
    sb.from("contaazul_sincronizacoes").select("ok, erro").not("fim", "is", null).order("inicio", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const linha = (Array.isArray(st) ? st[0] : st) as { conectado?: boolean } | null;
  return {
    conectado: !!linha?.conectado,
    quando: ok?.fim ? hora(ok.fim as string) : null,
    ultimaOk: (ok?.fim as string | undefined) ?? null,
    erro: ult && ult.ok === false ? (ult.erro as string) : null,
  };
}
