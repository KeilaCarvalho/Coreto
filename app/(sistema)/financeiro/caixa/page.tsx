import { redirect } from "next/navigation";

/** O Fluxo de caixa virou a aba Previsão do Fluxo financeiro. */
export default function FluxoDeCaixa() {
  redirect("/financeiro/fluxo?aba=previsao");
}
