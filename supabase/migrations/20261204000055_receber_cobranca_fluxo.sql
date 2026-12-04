-- Contas a receber do Conta Azul (Pix parcelado):
-- 1) parcela vencida e em aberto vira tarefa de cobrança para o administrador (some sozinha quando baixada);
-- 2) a linha "PIX PARCELADO" do a receber do fluxo de hoje acompanha o total em aberto no Conta Azul.
create or replace function public.reais_br(v numeric) returns text language sql immutable as $$
  select 'R$ ' || translate(to_char(v, 'FM999,999,990.00'), ',.', '.,') $$;
alter table public.tarefas add column if not exists origem text;
create unique index if not exists tarefas_origem_unica on public.tarefas (origem) where origem is not null;

create or replace function public.receber_atualizar_tarefas_e_fluxo()
returns void language plpgsql security definer set search_path = public as $$
declare
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  total numeric;
  linhas jsonb;
begin
  -- Cobranças novas: uma tarefa por parcela vencida, para cada administrador com acesso.
  insert into public.tarefas (dono, titulo, area, prioridade, status, data, notas, atalho, origem)
  select p.usuario_id,
         left('Cobrar ' || initcap(lower(trim(r.cliente))) || ' · ' || coalesce(nullif(substring(r.descricao from '(\d+/\d+)'), ''), 'parcela') || ' · ' || public.reais_br(r.em_aberto), 200),
         'financeiro', 'alta', 'a_fazer', r.vencimento,
         left(concat_ws(E'\n', r.descricao, 'Venceu em ' || to_char(r.vencimento, 'DD/MM/YYYY') || ' · conta ' || coalesce(r.conta, '—'),
                'Some sozinha quando a parcela for baixada no Conta Azul.'), 4000),
         '/financeiro/receber', 'receber:' || r.ca_id || ':' || p.usuario_id
    from public.contas_receber r
    cross join public.pessoas p
   where r.em_aberto > 0 and r.vencimento <= hoje and r.ca_id is not null
     and p.perfil_id = 'admin' and p.acesso_ativo and p.arquivado_em is null and p.usuario_id is not null
  on conflict do nothing;

  -- Parcela baixada (ou apagada no Conta Azul): a tarefa fica feita.
  update public.tarefas t set status = 'feito', feita_em = now(), atualizado_em = now()
   where t.origem like 'receber:%' and t.status <> 'feito'
     and not exists (select 1 from public.contas_receber r where r.em_aberto > 0 and t.origem like 'receber:' || r.ca_id || ':%');

  -- Fluxo de hoje: linha PIX PARCELADO = total em aberto do Conta Azul.
  select coalesce(sum(em_aberto), 0) into total from public.contas_receber where em_aberto > 0;
  select a_receber into linhas from public.fluxo_dias where data = hoje;
  if found and linhas is not null and jsonb_typeof(linhas) = 'array' then
    if exists (select 1 from jsonb_array_elements(linhas) e where upper(trim(e->>'nome')) = 'PIX PARCELADO') then
      linhas := (select jsonb_agg(case when upper(trim(e->>'nome')) = 'PIX PARCELADO' then jsonb_set(e, '{valor}', to_jsonb(round(total, 2))) else e end order by n)
                   from jsonb_array_elements(linhas) with ordinality x(e, n));
    else
      linhas := linhas || jsonb_build_array(jsonb_build_object('nome', 'PIX PARCELADO', 'valor', round(total, 2)));
    end if;
    update public.fluxo_dias set a_receber = linhas where data = hoje and a_receber is distinct from linhas;
  end if;
end $$;
revoke all on function public.receber_atualizar_tarefas_e_fluxo() from public, anon, authenticated;

create or replace function public.contas_receber_depois()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.receber_atualizar_tarefas_e_fluxo();
  return null;
end $$;

drop trigger if exists contas_receber_cobranca on public.contas_receber;
create trigger contas_receber_cobranca after insert or update or delete on public.contas_receber
  for each statement execute function public.contas_receber_depois();

select public.receber_atualizar_tarefas_e_fluxo();
