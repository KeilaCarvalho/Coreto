import { redirect } from "next/navigation";

// Os relatórios agora chegam sozinhos do HeraDash: a tela de importar saiu do sistema.
export default function Relatorios() {
  redirect("/comercial/vendas");
}
