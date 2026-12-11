-- Metas das vendedoras (até 3 por mês) e painel com quanto falta e quanto precisa vender por dia.
create table if not exists public.vendedora_metas (
  pessoa_id uuid not null references public.pessoas(id) on delete cascade,
  mes date not null check (mes = date_trunc('month', mes)::date),
  meta1 numeric(12, 2),
  meta2 numeric(12, 2),
  meta3 numeric(12, 2),
  atualizado_em timestamptz not null default now(),
  primary key (pessoa_id, mes)
);
alter table public.vendedora_metas enable row level security;
drop policy if exists ver on public.vendedora_metas;
create policy ver on public.vendedora_metas for select using (public.tem_permissao('comercial', 'aprovar') or public.tem_permissao('financeiro', 'ver') or pessoa_id = public.pessoa_atual_id());
drop policy if exists mexer on public.vendedora_metas;
create policy mexer on public.vendedora_metas for all using (public.tem_permissao('comercial', 'aprovar')) with check (public.tem_permissao('comercial', 'aprovar'));

-- Dias de loja aberta (segunda a sábado, sem feriados nacionais e de Goiânia).
create or replace function public.dias_loja(p_ini date, p_fim date)
returns int language sql immutable as $$
  select count(*)::int from generate_series(p_ini, p_fim, interval '1 day') g
   where extract(isodow from g) < 7
     and to_char(g, 'MM-DD') not in ('01-01', '04-21', '05-01', '09-07', '10-12', '10-24', '11-02', '11-15', '11-20', '12-25');
$$;

create or replace function public.vendedora_painel(p_pessoa uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  eu uuid := public.pessoa_atual_id();
  alvo uuid := coalesce(p_pessoa, eu);
  p public.pessoas;
  chave text;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  ini date := date_trunc('month', hoje)::date;
  fim date := (date_trunc('month', hoje) + interval '1 month - 1 day')::date;
  ini_ant date := (date_trunc('month', hoje) - interval '1 month')::date;
  dia_ant date := least((ini_ant + (hoje - ini))::date, (ini - 1));
  m public.vendedora_metas;
  r jsonb;
  frase text;
begin
  if alvo is distinct from eu and not public.tem_permissao('comercial', 'aprovar') then raise exception 'Sem permissão.'; end if;
  select * into p from public.pessoas where id = alvo;
  if not found then return null; end if;
  chave := left(upper(trim(coalesce(p.nome_vendas, p.nome))), 15);
  select * into m from public.vendedora_metas where pessoa_id = alvo and mes = ini;

  with dias as (
    select d.data, sum((v->>'y')::numeric) valor
      from public.hera_dias d, jsonb_array_elements(case when jsonb_typeof(d.vendedoras) = 'array' then d.vendedoras else '[]' end) v
     where d.data >= ini_ant and upper(trim(v->>'x')) = chave
     group by d.data)
  select jsonb_build_object(
    'nome', split_part(coalesce(p.apelido, p.nome), ' ', 1),
    'tem_nome_vendas', p.nome_vendas is not null,
    'hoje', coalesce((select valor from dias where data = hoje), 0),
    'ontem', coalesce((select valor from dias where data = hoje - 1), 0),
    'mes', coalesce((select sum(valor) from dias where data >= ini), 0),
    'ate_ontem', coalesce((select sum(valor) from dias where data >= ini and data < hoje), 0),
    'mes_ant_ate_hoje', coalesce((select sum(valor) from dias where data between ini_ant and dia_ant), 0),
    'mes_ant', coalesce((select sum(valor) from dias where data >= ini_ant and data < ini), 0),
    'dias_venda', (select count(*) from dias where data >= ini and valor > 0),
    'melhor_dia', (select jsonb_build_object('data', data, 'valor', valor) from dias where data >= ini order by valor desc limit 1),
    'semana', (select coalesce(jsonb_agg(jsonb_build_object('data', g::date, 'valor', coalesce(d.valor, 0)) order by g), '[]')
                 from generate_series(hoje - 6, hoje, interval '1 day') g left join dias d on d.data = g::date),
    'mes_dias', (select coalesce(jsonb_agg(jsonb_build_object('data', g::date, 'valor', coalesce(d.valor, 0), 'aberto', public.dias_loja(g::date, g::date) = 1) order by g desc), '[]')
                 from generate_series(ini, hoje, interval '1 day') g left join dias d on d.data = g::date),
    'metas', jsonb_strip_nulls(jsonb_build_object('meta1', m.meta1, 'meta2', m.meta2, 'meta3', m.meta3)),
    'dias_restantes', public.dias_loja(hoje, fim),
    'dias_mes', public.dias_loja(ini, fim),
    'atualizado', (select max(atualizado_em) from public.hera_dias where data = hoje)
  ) into r;

  select texto into frase from public.frases_dia order by id
   offset ((hoje - date '2026-01-01') % greatest((select count(*) from public.frases_dia), 1)) limit 1;
  return r || jsonb_build_object('frase', frase);
end $$;
revoke all on function public.vendedora_painel(uuid) from public, anon;
grant execute on function public.vendedora_painel(uuid) to authenticated;

-- Visão da gestão: todas as vendedoras do mês, com meta e ritmo.
create or replace function public.vendedoras_mes()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  ini date := date_trunc('month', hoje)::date;
  fim date := (date_trunc('month', hoje) + interval '1 month - 1 day')::date;
begin
  if not (public.tem_permissao('comercial', 'aprovar') or public.tem_permissao('financeiro', 'ver')) then raise exception 'Sem permissão.'; end if;
  return (
    with vend as (
      select p.id, coalesce(p.apelido, p.nome) nome, left(upper(trim(coalesce(p.nome_vendas, p.nome))), 15) chave, p.perfil_id
        from public.pessoas p where p.e_vendedora and p.arquivado_em is null and p.nome !~* 'nuvemshop'
    ), dias as (
      select upper(trim(v->>'x')) chave, d.data, sum((v->>'y')::numeric) valor
        from public.hera_dias d, jsonb_array_elements(case when jsonb_typeof(d.vendedoras) = 'array' then d.vendedoras else '[]' end) v
       where d.data >= ini group by 1, 2
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', v.id, 'nome', v.nome, 'perfil', v.perfil_id,
      'mes', coalesce((select sum(valor) from dias where dias.chave = v.chave), 0),
      'ate_ontem', coalesce((select sum(valor) from dias where dias.chave = v.chave and data < hoje), 0),
      'hoje', coalesce((select sum(valor) from dias where dias.chave = v.chave and data = hoje), 0),
      'meta1', m.meta1, 'meta2', m.meta2, 'meta3', m.meta3
    ) order by v.nome), '[]'::jsonb)
      from vend v left join public.vendedora_metas m on m.pessoa_id = v.id and m.mes = ini
  );
end $$;

create or replace function public.vendedoras_mes_info()
returns jsonb language sql stable as $$
  select jsonb_build_object(
    'dias_restantes', public.dias_loja((now() at time zone 'America/Sao_Paulo')::date, (date_trunc('month', now() at time zone 'America/Sao_Paulo') + interval '1 month - 1 day')::date),
    'dias_mes', public.dias_loja(date_trunc('month', now() at time zone 'America/Sao_Paulo')::date, (date_trunc('month', now() at time zone 'America/Sao_Paulo') + interval '1 month - 1 day')::date));
$$;
revoke all on function public.vendedoras_mes() from public, anon;
grant execute on function public.vendedoras_mes() to authenticated;
