import { exigir } from "@/lib/sessao";
import { VendasMes } from "@/components/vendedora/vendas-mes";

export const metadata = { title: "Minhas vendas" };

export default async function MinhasVendas({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  await exigir("comercial");
  const { mes } = await searchParams;
  return <VendasMes mes={mes} link={(m) => `/minhas-vendas?mes=${m}`} />;
}
