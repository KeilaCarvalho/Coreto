-- Folha: comissão da gerente (sobre o total da loja, com metas) e diárias do corte.
alter table public.folha_regras
  add column if not exists tipo_comissao text not null default 'vendas' check (tipo_comissao in ('vendas', 'loja', 'diaria')),
  add column if not exists metas jsonb,
  add column if not exists fixo_mensal numeric(12,2) not null default 0 check (fixo_mensal >= 0),
  add column if not exists valor_diaria numeric(12,2) check (valor_diaria is null or valor_diaria >= 0);

-- Diárias do corte: um dia trabalhado por linha, com as peças cortadas.
create table if not exists public.folha_diarias (
  id         bigserial primary key,
  pessoa_id  uuid not null references public.pessoas(id) on delete cascade,
  data       date not null,
  pecas      int check (pecas is null or pecas >= 0),
  valor      numeric(12,2) not null check (valor >= 0),
  observacao text check (length(observacao) <= 200),
  criado_em  timestamptz not null default now(),
  unique (pessoa_id, data)
);
create index if not exists folha_diarias_data on public.folha_diarias (data);
alter table public.folha_diarias enable row level security;
revoke all on public.folha_diarias from anon, authenticated;
grant select, insert, update, delete on public.folha_diarias to authenticated;
grant usage on sequence public.folha_diarias_id_seq to authenticated;
drop policy if exists admin on public.folha_diarias;
create policy admin on public.folha_diarias for all to authenticated
  using (public.tem_permissao('pessoas', 'aprovar')) with check (public.tem_permissao('pessoas', 'aprovar'));
drop trigger if exists folha_diarias_auditoria on public.folha_diarias;
create trigger folha_diarias_auditoria after insert or update or delete on public.folha_diarias
  for each row execute function public.registrar_auditoria();

-- Jessica (gerente comercial): fixo R$ 2.800 + % sobre o total da loja (planilha "Jéssica - Pagamentos mensais").
insert into public.folha_regras (pessoa_id, ativo, comissao_percentual, tipo_comissao, fixo_mensal, metas, recebe_vt, observacao)
select p.id, true, 0.015, 'loja', 2800,
  '[{"a_partir":0,"percentual":0.015},{"a_partir":200000,"percentual":0.0175},{"a_partir":240000,"percentual":0.02},{"a_partir":280000,"percentual":0.022}]'::jsonb,
  false, 'Prestadora (PJ). Adiantamento de R$ 2.800 todo mês: lance no recibo.'
from public.pessoas p where lower(p.email) = 'jessicacomercialcoreto@gmail.com'
on conflict (pessoa_id) do update set ativo = true, comissao_percentual = 0.015, tipo_comissao = 'loja', fixo_mensal = 2800,
  metas = excluded.metas, observacao = coalesce(public.folha_regras.observacao, excluded.observacao);

-- Renato (corte terceirizado): diária de R$ 300 (planilha "Renato - Cortes").
insert into public.pessoas (nome, cargo, e_funcionaria)
select 'Renato', 'Cortador (terceirizado)', false
where not exists (select 1 from public.pessoas where public.normalizar_nome(nome) = public.normalizar_nome('Renato') and arquivado_em is null);
insert into public.folha_regras (pessoa_id, ativo, tipo_comissao, valor_diaria, recebe_vt, observacao)
select id, true, 'diaria', 300, false, 'Corte dentro da loja, por diária.'
from public.pessoas where public.normalizar_nome(nome) = public.normalizar_nome('Renato') and arquivado_em is null
on conflict (pessoa_id) do update set ativo = true, tipo_comissao = 'diaria', valor_diaria = 300;

-- Setembro da planilha
insert into public.folha_diarias (pessoa_id, data, pecas, valor, observacao)
select p.id, d.data::date, d.pecas, 300, d.obs
from public.pessoas p,
  (values ('2026-09-01', 90, null), ('2026-09-04', 45, null), ('2026-09-05', 61, null), ('2026-09-06', 80, null),
          ('2026-09-07', 145, null), ('2026-09-08', 110, null), ('2026-09-09', 65, '+ ma'), ('2026-09-11', 50, null),
          ('2026-09-12', 24, null), ('2026-09-14', 80, null), ('2026-09-15', 80, null), ('2026-09-16', 80, null),
          ('2026-09-18', 58, null), ('2026-09-19', 58, null), ('2026-09-21', 58, null), ('2026-09-22', null, 'ma'),
          ('2026-09-25', 30, null), ('2026-09-29', 32, null)) d(data, pecas, obs)
where public.normalizar_nome(p.nome) = public.normalizar_nome('Renato') and p.arquivado_em is null
on conflict (pessoa_id, data) do nothing;
