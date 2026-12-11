import { exigir } from "@/lib/sessao";
import { VendasMes } from "@/components/vendedora/vendas-mes";

export const metadata = { title: "Vendas no mês" };

export default async function MinhasVendas() {
  await exigir("comercial");
  return <VendasMes />;
}
