import { exigir } from "@/lib/sessao";
import { supabaseServidor } from "@/lib/supabase/server";
import { Cabecalho, Vazio } from "@/components/cabecalho";
import { Kpi } from "@/components/painel";
import { BotaoEnviar, FormAcao } from "@/components/form-acao";
import { CamposManutencao, Telefone, type Manutencao, type Opcao } from "@/components/adm/campos";
import { hojeSP } from "@/lib/tarefas";
import { dataCurta, reais } from "@/lib/formatos";
import { quandoVence, rotuloRepetir } from "@/lib/adm";
import { arquivarManutencao, manutencaoFeita, salvarManutencao } from "../acoes";

export const metadata = { title: "Manutenção" };

type Contato = Opcao & { telefone: string | null; o_que_faz: string | null };
type Registro = { id: string; manutencao_id: string; data: string; custo: number | null; parceiro_id: string | null; observacao: string | null };

export default async function Manutencoes() {
  const sessao = await exigir("administrativo");
  const hoje = hojeSP();
  const sb = await supabaseServidor();
  const [{ data: mR }, { data: cR }, { data: rR }] = await Promise.all([
    sb.from("adm_manutencoes").select("id, titulo, local, tipo, status, prioridade, proxima_data, repetir_meses, parceiro_id, observacao").is("arquivado_em", null),
    sb.from("parceiros").select("id, nome, telefone, o_que_faz").is("arquivado_em", null).order("nome"),
    sb.from("adm_manutencao_registros").select("id, manutencao_id, data, custo, parceiro_id, observacao").order("data", { ascending: false }).limit(200),
  ]);
  const todas = (mR ?? []) as Manutencao[];
  const contatos = (cR ?? []) as Contato[];
  const contato = new Map(contatos.map((c) => [c.id, c]));
  const registros = (rR ?? []) as Registro[];
  const nomeM = new Map(todas.map((m) => [m.id, m.titulo]));
  const ultima = new Map<string, Registro>();
  for (const r of registros) if (!ultima.has(r.manutencao_id)) ultima.set(r.manutencao_id, r);

  const ordem = (a: Manutencao, b: Manutencao) => (a.proxima_data ?? "9").localeCompare(b.proxima_data ?? "9");
  const chamados = todas.filter((m) => m.tipo === "chamado" && m.status !== "feito").sort((a, b) =>
    (a.prioridade === "alta" ? 0 : 1) - (b.prioridade === "alta" ? 0 : 1) || ordem(a, b));
  const agenda = todas.filter((m) => m.tipo === "recorrente").sort(ordem);
  const ano = hoje.slice(0, 4);
  const gastoAno = registros.filter((r) => r.data.startsWith(ano)).reduce((t, r) => t + Number(r.custo ?? 0), 0);
  const proximas = agenda.filter((m) => m.proxima_data && m.proxima_data <= hoje.slice(0, 8) + "31").length;
  const pode = sessao.pode("administrativo", "editar");
  const opcoes: Opcao[] = contatos.map((c) => ({ id: c.id, nome: c.o_que_faz ? `${c.nome} · ${c.o_que_faz}` : c.nome }));

  const Linha = ({ m }: { m: Manutencao }) => {
    const c = m.parceiro_id ? contato.get(m.parceiro_id) : undefined;
    const q = quandoVence(m.proxima_data, hoje);
    const u = ultima.get(m.id);
    return (
      <li className="adm-item">
        <div className="adm-item-topo">
          <div>
            <strong>{m.titulo}</strong>
            {m.prioridade === "alta" && <span className="etiqueta erro">urgente</span>}
            <p className="mini">
              {[m.local, rotuloRepetir(m.repetir_meses), u ? `última: ${dataCurta(u.data)}${u.custo != null ? " · " + reais(Number(u.custo)) : ""}` : null].filter(Boolean).join(" · ")}
            </p>
          </div>
          <span className={`etiqueta ${q.classe}`}>{m.proxima_data ? `${dataCurta(m.proxima_data).slice(0, 5)} · ${q.texto}` : "sem data"}</span>
        </div>
        {c && <p className="adm-chamar"><span className="mini">Chamar</span> <b>{c.nome}</b> <Telefone numero={c.telefone} /></p>}
        {m.observacao && <p className="mini">{m.observacao}</p>}
        {pode && (
          <div className="adm-acoes">
            <details className="adm-abrir">
              <summary className="botao pequeno">Marcar feito</summary>
              <FormAcao acao={manutencaoFeita} className="campos adm-form">
                <input type="hidden" name="id" value={m.id} />
                <div className="campos duas">
                  <div className="campo"><label>Feito em</label><input type="date" name="data" defaultValue={hoje} /></div>
                  <div className="campo"><label>Custo (R$)</label><input name="custo" inputMode="decimal" /></div>
                </div>
                <div className="campo">
                  <label>Quem fez</label>
                  <select name="parceiro_id" defaultValue={m.parceiro_id ?? ""}>
                    <option value="">— nenhum —</option>
                    {opcoes.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
                  </select>
                </div>
                <div className="campo"><label>Observação</label><input name="observacao" /></div>
                {m.repetir_meses && <p className="mini">A próxima fica agendada para daqui a {m.repetir_meses} {m.repetir_meses === 1 ? "mês" : "meses"}.</p>}
                <BotaoEnviar>Registrar</BotaoEnviar>
              </FormAcao>
            </details>
            <details className="adm-abrir">
              <summary className="botao pequeno leve">Editar</summary>
              <FormAcao acao={salvarManutencao} className="campos adm-form"><CamposManutencao m={m} contatos={opcoes} /><BotaoEnviar>Salvar</BotaoEnviar></FormAcao>
              <FormAcao acao={arquivarManutencao} className="adm-remover">
                <input type="hidden" name="id" value={m.id} />
                <BotaoEnviar className="botao pequeno leve" enviando="Removendo…">Remover</BotaoEnviar>
              </FormAcao>
            </details>
          </div>
        )}
      </li>
    );
  };

  return (
    <>
      <Cabecalho titulo="Manutenção" descricao="Consertos que precisam ser feitos e manutenções que se repetem. A data de cada uma vira aviso em Tarefas uma semana antes." />
      <div className="kpis">
        <Kpi destaque titulo="Chamados abertos" valor={chamados.length} nota={chamados.filter((m) => m.prioridade === "alta").length + " urgente(s)"} />
        <Kpi titulo="Manutenções neste mês" valor={proximas} nota={`${agenda.length} programada(s) no total`} />
        <Kpi titulo={`Gasto em ${ano}`} valor={reais(gastoAno)} nota="soma dos custos registrados" />
      </div>
      <div className={pode ? "grade-lateral" : undefined}>
        <div className="adm-coluna">
          <section className="painel">
            <div className="painel-topo"><div><h2>Para resolver</h2><p>Consertos e pedidos avulsos</p></div></div>
            {chamados.length ? <ul className="adm-lista">{chamados.map((m) => <Linha key={m.id} m={m} />)}</ul>
              : <Vazio titulo="Nada para consertar" texto="Quando algo quebrar, registre ao lado com quem chamar." />}
          </section>
          <section className="painel">
            <div className="painel-topo"><div><h2>Programadas</h2><p>Ar-condicionado, dedetização, extintores… em ordem de data</p></div></div>
            {agenda.length ? <ul className="adm-lista">{agenda.map((m) => <Linha key={m.id} m={m} />)}</ul>
              : <Vazio titulo="Nenhuma manutenção programada" texto="Cadastre com a data da próxima e escolha de quanto em quanto tempo ela se repete." />}
          </section>
          {registros.length > 0 && (
            <section className="painel">
              <div className="painel-topo"><div><h2>Histórico</h2><p>O que já foi feito</p></div></div>
              <ul className="lista-simples">
                {registros.slice(0, 30).map((r) => (
                  <li key={r.id}>
                    <span><b>{nomeM.get(r.manutencao_id) ?? "Manutenção"}</b>
                      <span className="mini"> · {dataCurta(r.data)}{r.parceiro_id && contato.get(r.parceiro_id) ? " · " + contato.get(r.parceiro_id)!.nome : ""}{r.observacao ? " · " + r.observacao : ""}</span></span>
                    <span>{r.custo != null ? reais(Number(r.custo)) : "—"}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        {pode && (
          <section className="painel">
            <div className="painel-topo"><div><h2>Nova manutenção</h2><p>Sem data = chamado aberto. Com repetição = programada.</p></div></div>
            <div className="painel-corpo">
              <FormAcao acao={salvarManutencao} className="campos" limparAoSalvar>
                <CamposManutencao contatos={opcoes} />
                <BotaoEnviar>Registrar</BotaoEnviar>
              </FormAcao>
              {!contatos.length && <p className="mini" style={{ marginTop: 12 }}>Dica: cadastre os técnicos em Fornecedores e contatos para escolher quem chamar.</p>}
            </div>
          </section>
        )}
      </div>
    </>
  );
}
