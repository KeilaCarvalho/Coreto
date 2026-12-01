-- Clientes do HeraDash (cadastro com data de nascimento), uma vez por dia pelo robô.
alter table public.hera_sessao add column if not exists clientes_em date;

-- Grava/atualiza clientes pelo código do Hera. Só mexe no cadastro (nome, CPF, nascimento, contatos, cidade);
-- carteira, etapa e histórico ficam como estão. Só atualiza quando algo mudou (não enche a auditoria).
create or replace function public.hera_clientes_gravar(p_clientes jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n_novos int; n_alterados int;
begin
  create temp table _hc on commit drop as
  select distinct on (c->>'codigo')
    c->>'codigo' as codigo, trim(c->>'nome') as nome, nullif(c->>'cpf','') as cpf, nullif(c->>'nascimento','')::date as nascimento,
    nullif(c->>'telefone','') as telefone, nullif(c->>'telefone_2','') as telefone_2, nullif(lower(c->>'email'),'') as email,
    nullif(c->>'cidade','') as cidade, nullif(upper(c->>'uf'),'') as uf
  from jsonb_array_elements(p_clientes) c
  where nullif(c->>'codigo','') is not null and nullif(trim(c->>'nome'),'') is not null;

  update public.clientes k set
    nome = h.nome, cpf = coalesce(h.cpf, k.cpf), nascimento = coalesce(h.nascimento, k.nascimento),
    telefone = coalesce(h.telefone, k.telefone), telefone_2 = coalesce(h.telefone_2, k.telefone_2),
    email = coalesce(h.email, k.email), cidade = coalesce(h.cidade, k.cidade), uf = coalesce(h.uf, k.uf)
  from _hc h
  where k.codigo_externo = h.codigo
    and (k.nome, k.cpf, k.nascimento, k.telefone, k.telefone_2, k.email, k.cidade, k.uf) is distinct from
        (h.nome, coalesce(h.cpf, k.cpf), coalesce(h.nascimento, k.nascimento), coalesce(h.telefone, k.telefone),
         coalesce(h.telefone_2, k.telefone_2), coalesce(h.email, k.email), coalesce(h.cidade, k.cidade), coalesce(h.uf, k.uf));
  get diagnostics n_alterados = row_count;

  insert into public.clientes (codigo_externo, nome, cpf, nascimento, telefone, telefone_2, email, cidade, uf)
  select h.codigo, h.nome, h.cpf, h.nascimento, h.telefone, h.telefone_2, h.email, h.cidade, h.uf
  from _hc h where not exists (select 1 from public.clientes k where k.codigo_externo = h.codigo);
  get diagnostics n_novos = row_count;

  return jsonb_build_object('novos', n_novos, 'alterados', n_alterados);
end $$;
revoke all on function public.hera_clientes_gravar(jsonb) from public, anon, authenticated;
