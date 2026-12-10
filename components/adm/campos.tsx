import { Icone } from "@/components/icone";
import { CATEGORIAS_LOGIN, CATEGORIAS_VENC, REPETIR, TIPOS_CONTATO, linkTelefone } from "@/lib/adm";

export type Opcao = { id: string; nome: string };

/** Telefone com botões de ligar e WhatsApp. */
export function Telefone({ numero }: { numero: string | null }) {
  if (!numero) return null;
  const l = linkTelefone(numero);
  return (
    <span className="adm-tel">
      <span>{numero}</span>
      {l && <a className="adm-tel-botao" href={l.ligar} aria-label={`Ligar para ${numero}`}><Icone nome="telefone" tamanho={14} /></a>}
      {l && <a className="adm-tel-botao whats" href={l.whats} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${numero}`}><Icone nome="whatsapp" tamanho={14} /></a>}
    </span>
  );
}

function SelecionarContato({ opcoes, valor, rotulo = "Quem chamar" }: { opcoes: Opcao[]; valor?: string | null; rotulo?: string }) {
  return (
    <div className="campo">
      <label>{rotulo}</label>
      <select name="parceiro_id" defaultValue={valor ?? ""}>
        <option value="">— nenhum —</option>
        {opcoes.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
      </select>
    </div>
  );
}

function Repetir({ valor }: { valor?: number | null }) {
  return (
    <div className="campo">
      <label>Repete</label>
      <select name="repetir_meses" defaultValue={valor ? String(valor) : ""}>
        {REPETIR.map((r) => <option key={r.valor} value={r.valor}>{r.rotulo}</option>)}
      </select>
    </div>
  );
}

export type Manutencao = {
  id: string; titulo: string; local: string | null; tipo: string; status: string; prioridade: string;
  proxima_data: string | null; repetir_meses: number | null; parceiro_id: string | null; observacao: string | null;
};

export function CamposManutencao({ m, contatos }: { m?: Manutencao; contatos: Opcao[] }) {
  return (
    <>
      {m && <input type="hidden" name="id" value={m.id} />}
      <div className="campo"><label>O que é</label><input name="titulo" required defaultValue={m?.titulo} placeholder="Ex.: limpeza do ar-condicionado" /></div>
      <div className="campos duas">
        <div className="campo"><label>Onde</label><input name="local" defaultValue={m?.local ?? ""} placeholder="Loja, estoque, ateliê…" /></div>
        <div className="campo">
          <label>Prioridade</label>
          <select name="prioridade" defaultValue={m?.prioridade ?? "normal"}><option value="alta">Alta</option><option value="normal">Normal</option><option value="baixa">Baixa</option></select>
        </div>
      </div>
      <div className="campos duas">
        <div className="campo"><label>Data (próxima vez)</label><input type="date" name="proxima_data" defaultValue={m?.proxima_data ?? ""} /></div>
        <Repetir valor={m?.repetir_meses} />
      </div>
      <SelecionarContato opcoes={contatos} valor={m?.parceiro_id} />
      <div className="campo"><label>Observações</label><textarea name="observacao" defaultValue={m?.observacao ?? ""} /></div>
    </>
  );
}

export type Vencimento = {
  id: string; titulo: string; categoria: string; vence_em: string; avisar_dias: number; repetir_meses: number | null;
  parceiro_id: string | null; valor: number | null; observacao: string | null;
};

export function CamposVencimento({ v, contatos }: { v?: Vencimento; contatos: Opcao[] }) {
  return (
    <>
      {v && <input type="hidden" name="id" value={v.id} />}
      <div className="campo"><label>O que vence</label><input name="titulo" required defaultValue={v?.titulo} placeholder="Ex.: certificado digital A1" /></div>
      <div className="campos duas">
        <div className="campo">
          <label>Tipo</label>
          <select name="categoria" defaultValue={v?.categoria ?? "contrato"}>
            {Object.entries(CATEGORIAS_VENC).map(([k, r]) => <option key={k} value={k}>{r}</option>)}
          </select>
        </div>
        <div className="campo"><label>Vence em</label><input type="date" name="vence_em" required defaultValue={v?.vence_em ?? ""} /></div>
      </div>
      <div className="campos duas">
        <div className="campo"><label>Avisar quantos dias antes</label><input type="number" name="avisar_dias" min={0} max={180} defaultValue={v?.avisar_dias ?? 15} /></div>
        <Repetir valor={v?.repetir_meses} />
      </div>
      <div className="campos duas">
        <div className="campo"><label>Valor (R$)</label><input name="valor" inputMode="decimal" defaultValue={v?.valor != null ? String(v.valor).replace(".", ",") : ""} /></div>
        <SelecionarContato opcoes={contatos} valor={v?.parceiro_id} rotulo="Com quem renovar" />
      </div>
      <div className="campo"><label>Observações</label><textarea name="observacao" defaultValue={v?.observacao ?? ""} /></div>
    </>
  );
}

export type Empresa = {
  id: string; tipo: string; nome: string; o_que_faz: string | null; contato: string | null; telefone: string | null; email: string | null;
  site: string | null; cidade: string | null; documento: string | null; pix: string | null; observacao: string | null;
};

export function CamposEmpresa({ e, tipo }: { e?: Empresa; tipo?: string }) {
  return (
    <>
      {e && <input type="hidden" name="id" value={e.id} />}
      <div className="campos duas">
        <div className="campo">
          <label>Tipo</label>
          <select name="tipo" defaultValue={e?.tipo ?? tipo ?? "fornecedor"}>
            {Object.entries(TIPOS_CONTATO).map(([k, r]) => <option key={k} value={k}>{r}</option>)}
          </select>
        </div>
        <div className="campo"><label>Nome</label><input name="nome" required defaultValue={e?.nome} /></div>
      </div>
      <div className="campo"><label>O que faz para a Coreto</label><input name="o_que_faz" defaultValue={e?.o_que_faz ?? ""} placeholder="Ex.: tecido de malha, conserto de ar, contabilidade" /></div>
      <div className="campos duas">
        <div className="campo"><label>Telefone principal</label><input name="telefone" inputMode="tel" defaultValue={e?.telefone ?? ""} /></div>
        <div className="campo"><label>E-mail</label><input name="email" type="email" defaultValue={e?.email ?? ""} /></div>
      </div>
      <div className="campos duas">
        <div className="campo"><label>Site ou Instagram</label><input name="site" defaultValue={e?.site ?? ""} /></div>
        <div className="campo"><label>Cidade</label><input name="cidade" defaultValue={e?.cidade ?? "Goiânia"} /></div>
      </div>
      <div className="campos duas">
        <div className="campo"><label>CNPJ ou CPF</label><input name="documento" defaultValue={e?.documento ?? ""} /></div>
        <div className="campo"><label>Chave Pix</label><input name="pix" defaultValue={e?.pix ?? ""} /></div>
      </div>
      <div className="campo"><label>Observações</label><textarea name="observacao" defaultValue={e?.observacao ?? ""} /></div>
    </>
  );
}

export type Login = {
  id: string; nome: string; categoria: string; site: string | null; login: string | null; quem_usa: string | null;
  onde_senha: string | null; dois_fatores: string | null; observacao: string | null;
};

export function CamposLogin({ l }: { l?: Login }) {
  return (
    <>
      {l && <input type="hidden" name="id" value={l.id} />}
      <div className="campos duas">
        <div className="campo"><label>Banco, sistema ou site</label><input name="nome" required defaultValue={l?.nome} placeholder="Ex.: Inter PJ, Conta Azul" /></div>
        <div className="campo">
          <label>Tipo</label>
          <select name="categoria" defaultValue={l?.categoria ?? "sistema"}>
            {Object.entries(CATEGORIAS_LOGIN).map(([k, r]) => <option key={k} value={k}>{r}</option>)}
          </select>
        </div>
      </div>
      <div className="campos duas">
        <div className="campo"><label>Endereço do site</label><input name="site" defaultValue={l?.site ?? ""} placeholder="https://" /></div>
        <div className="campo"><label>Login / usuário</label><input name="login" autoComplete="off" defaultValue={l?.login ?? ""} placeholder="e-mail, CPF ou usuário" /></div>
      </div>
      <div className="campos duas">
        <div className="campo"><label>Quem usa</label><input name="quem_usa" defaultValue={l?.quem_usa ?? ""} /></div>
        <div className="campo"><label>Onde está a senha</label><input name="onde_senha" defaultValue={l?.onde_senha ?? ""} placeholder="Ex.: Bitwarden › Bancos" /></div>
      </div>
      <div className="campo"><label>Código de segurança vai para</label><input name="dois_fatores" defaultValue={l?.dois_fatores ?? ""} placeholder="Ex.: celular da Deborah, token físico" /></div>
      <div className="campo"><label>Observações</label><textarea name="observacao" defaultValue={l?.observacao ?? ""} /></div>
      <p className="mini adm-sem-senha"><Icone nome="acessos" tamanho={14} />Não escreva a senha aqui. Diga só onde ela está guardada.</p>
    </>
  );
}
