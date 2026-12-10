-- Administrativo (pedido da Keila, 10/12): manutenção da empresa, fornecedores e contatos,
-- vencimentos (contratos, alvarás, certificado...), registro de logins e contas (sem senhas) e avisos em Tarefas.
insert into public.modulos (id, nome, ordem) values ('administrativo', 'Administrativo', 75) on conflict (id) do nothing;
insert into public.perfil_permissoes (perfil_id, modulo_id, acao)
select p, 'administrativo', a from unnest(array['admin', 'diretoria']) p, unnest(array['ver', 'criar', 'editar', 'aprovar']) a
on conflict do nothing;

-- Parceiros passam a cobrir quem presta serviço para a empresa.
alter table public.parceiros drop constraint if exists parceiros_tipo_check;
alter table public.parceiros add constraint parceiros_tipo_check check (tipo = any (array[
  'faccao', 'cortador', 'fornecedor', 'fotografo', 'modelo', 'influenciadora',
  'manutencao', 'servico', 'banco', 'contador', 'governo', 'outro']));
alter table public.parceiros add column if not exists o_que_faz text;
alter table public.parceiros add column if not exists site text;

drop policy if exists criar on public.parceiros;
drop policy if exists editar on public.parceiros;
drop policy if exists ver on public.parceiros;
create policy ver on public.parceiros for select using (public.tem_permissao('producao', 'ver') or public.tem_permissao('marketing', 'ver')
  or public.tem_permissao('financeiro', 'ver') or public.tem_permissao('configuracoes', 'ver') or public.tem_permissao('administrativo', 'ver'));
create policy criar on public.parceiros for insert with check (public.tem_permissao('producao', 'criar') or public.tem_permissao('marketing', 'criar')
  or public.tem_permissao('configuracoes', 'editar') or public.tem_permissao('administrativo', 'criar'));
create policy editar on public.parceiros for update using (public.tem_permissao('producao', 'editar') or public.tem_permissao('marketing', 'editar')
  or public.tem_permissao('configuracoes', 'editar') or public.tem_permissao('administrativo', 'editar'));

-- Várias pessoas por empresa, cada uma com o que faz.
create table if not exists public.parceiro_contatos (
  id uuid primary key default gen_random_uuid(),
  parceiro_id uuid not null references public.parceiros(id) on delete cascade,
  nome text not null check (length(trim(nome)) > 0),
  funcao text,
  telefone text,
  email text,
  observacao text,
  criado_em timestamptz not null default now()
);
create index if not exists parceiro_contatos_parceiro on public.parceiro_contatos(parceiro_id);

create table if not exists public.adm_manutencoes (
  id uuid primary key default gen_random_uuid(),
  titulo text not null check (length(trim(titulo)) > 0),
  local text,
  tipo text not null default 'chamado' check (tipo in ('chamado', 'recorrente')),
  status text not null default 'aberto' check (status in ('aberto', 'agendado', 'feito')),
  prioridade text not null default 'normal' check (prioridade in ('alta', 'normal', 'baixa')),
  proxima_data date,
  repetir_meses int check (repetir_meses is null or repetir_meses between 1 and 60),
  parceiro_id uuid references public.parceiros(id),
  observacao text,
  criado_por uuid default public.pessoa_atual_id(),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  arquivado_em timestamptz
);

create table if not exists public.adm_manutencao_registros (
  id uuid primary key default gen_random_uuid(),
  manutencao_id uuid not null references public.adm_manutencoes(id) on delete cascade,
  data date not null,
  custo numeric(12, 2),
  parceiro_id uuid references public.parceiros(id),
  observacao text,
  feito_por uuid default public.pessoa_atual_id(),
  criado_em timestamptz not null default now()
);
create index if not exists adm_manutencao_registros_m on public.adm_manutencao_registros(manutencao_id, data desc);

create table if not exists public.adm_vencimentos (
  id uuid primary key default gen_random_uuid(),
  titulo text not null check (length(trim(titulo)) > 0),
  categoria text not null default 'outro' check (categoria in ('contrato', 'alvara', 'certificado', 'seguro', 'assinatura', 'licenca', 'aluguel', 'outro')),
  vence_em date not null,
  avisar_dias int not null default 15 check (avisar_dias between 0 and 180),
  repetir_meses int check (repetir_meses is null or repetir_meses between 1 and 120),
  parceiro_id uuid references public.parceiros(id),
  valor numeric(12, 2),
  observacao text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  arquivado_em timestamptz
);

-- Registro de logins e contas. Não guarda senha: só onde ela está (cofre de senhas).
create table if not exists public.adm_acessos (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(trim(nome)) > 0),
  categoria text not null default 'sistema' check (categoria in ('banco', 'cartao', 'sistema', 'governo', 'email', 'rede_social', 'fornecedor', 'outro')),
  site text,
  login text,
  quem_usa text,
  onde_senha text,
  dois_fatores text,
  observacao text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  arquivado_em timestamptz
);

do $$
declare t text;
begin
  foreach t in array array['parceiro_contatos', 'adm_manutencoes', 'adm_manutencao_registros', 'adm_vencimentos', 'adm_acessos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists ver on public.%I', t);
    execute format('drop policy if exists criar on public.%I', t);
    execute format('drop policy if exists editar on public.%I', t);
    execute format('drop policy if exists apagar on public.%I', t);
    execute format('create policy ver on public.%I for select using (public.tem_permissao(''administrativo'', ''ver'')%s)', t,
      case when t = 'parceiro_contatos' then ' or public.tem_permissao(''configuracoes'', ''ver'') or public.tem_permissao(''financeiro'', ''ver'')' else '' end);
    execute format('create policy criar on public.%I for insert with check (public.tem_permissao(''administrativo'', ''criar''))', t);
    execute format('create policy editar on public.%I for update using (public.tem_permissao(''administrativo'', ''editar''))', t);
    execute format('create policy apagar on public.%I for delete using (public.tem_permissao(''administrativo'', ''editar''))', t);
  end loop;
end $$;

-- Marca uma manutenção como feita: guarda no histórico e, se for recorrente, agenda a próxima.
create or replace function public.adm_manutencao_feita(p_id uuid, p_data date, p_custo numeric, p_parceiro uuid, p_obs text)
returns void language plpgsql security definer set search_path = public as $$
declare m public.adm_manutencoes; dia date := coalesce(p_data, (now() at time zone 'America/Sao_Paulo')::date);
begin
  if not public.tem_permissao('administrativo', 'editar') then raise exception 'Seu perfil não pode mexer na manutenção.'; end if;
  select * into m from public.adm_manutencoes where id = p_id and arquivado_em is null for update;
  if not found then raise exception 'Manutenção não encontrada.'; end if;
  insert into public.adm_manutencao_registros (manutencao_id, data, custo, parceiro_id, observacao)
  values (p_id, dia, p_custo, coalesce(p_parceiro, m.parceiro_id), nullif(trim(p_obs), ''));
  if m.tipo = 'recorrente' and m.repetir_meses is not null then
    update public.adm_manutencoes set proxima_data = (dia + make_interval(months => m.repetir_meses))::date, status = 'agendado', atualizado_em = now() where id = p_id;
  else
    update public.adm_manutencoes set status = 'feito', atualizado_em = now() where id = p_id;
  end if;
end $$;
revoke all on function public.adm_manutencao_feita(uuid, date, numeric, uuid, text) from public, anon;
grant execute on function public.adm_manutencao_feita(uuid, date, numeric, uuid, text) to authenticated;

-- Renovou: passa o vencimento para a nova data (ou soma o período de repetição).
create or replace function public.adm_vencimento_renovar(p_id uuid, p_nova date)
returns void language plpgsql security definer set search_path = public as $$
declare v public.adm_vencimentos;
begin
  if not public.tem_permissao('administrativo', 'editar') then raise exception 'Seu perfil não pode mexer nos vencimentos.'; end if;
  select * into v from public.adm_vencimentos where id = p_id and arquivado_em is null for update;
  if not found then raise exception 'Vencimento não encontrado.'; end if;
  if p_nova is null and v.repetir_meses is null then raise exception 'Informe a nova data de vencimento.'; end if;
  update public.adm_vencimentos set vence_em = coalesce(p_nova, (v.vence_em + make_interval(months => v.repetir_meses))::date), atualizado_em = now() where id = p_id;
end $$;
revoke all on function public.adm_vencimento_renovar(uuid, date) from public, anon;
grant execute on function public.adm_vencimento_renovar(uuid, date) to authenticated;

-- Avisos em Tarefas para a administração: vencimentos dentro do prazo de aviso e manutenções nos próximos 7 dias.
-- A tarefa se fecha sozinha quando o vencimento é renovado ou a manutenção é feita.
create or replace function public.adm_atualizar_tarefas()
returns void language plpgsql security definer set search_path = public as $$
declare hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  insert into public.tarefas (dono, titulo, area, prioridade, status, data, notas, atalho, origem)
  select p.usuario_id,
         left('Renovar ' || v.titulo || ' · vence ' || to_char(v.vence_em, 'DD/MM'), 200), 'geral',
         case when v.vence_em <= hoje + 3 then 'alta' else 'normal' end, 'a_fazer', greatest(v.vence_em - v.avisar_dias, hoje - 30),
         left(concat_ws(E'\n', 'Vence em ' || to_char(v.vence_em, 'DD/MM/YYYY'), nullif(v.observacao, ''),
              'Some sozinha quando você marcar como renovado em Administrativo › Vencimentos.'), 4000),
         '/adm/vencimentos', 'venc:' || v.id || ':' || v.vence_em || ':' || p.usuario_id
    from public.adm_vencimentos v cross join public.pessoas p
   where v.arquivado_em is null and v.vence_em - v.avisar_dias <= hoje
     and p.perfil_id = 'admin' and p.acesso_ativo and p.arquivado_em is null and p.usuario_id is not null
  on conflict do nothing;

  insert into public.tarefas (dono, titulo, area, prioridade, status, data, notas, atalho, origem)
  select p.usuario_id,
         left('Manutenção: ' || m.titulo || coalesce(' · ' || pa.nome, ''), 200), 'geral',
         case when m.prioridade = 'alta' or m.proxima_data < hoje then 'alta' else 'normal' end, 'a_fazer', m.proxima_data,
         left(concat_ws(E'\n', coalesce('Local: ' || m.local, null), coalesce('Chamar: ' || pa.nome || coalesce(' · ' || pa.telefone, ''), null),
              nullif(m.observacao, ''), 'Some sozinha quando você marcar como feita em Administrativo › Manutenção.'), 4000),
         '/adm/manutencao', 'manut:' || m.id || ':' || m.proxima_data || ':' || p.usuario_id
    from public.adm_manutencoes m left join public.parceiros pa on pa.id = m.parceiro_id
    cross join public.pessoas p
   where m.arquivado_em is null and m.status <> 'feito' and m.proxima_data is not null and m.proxima_data <= hoje + 7
     and p.perfil_id = 'admin' and p.acesso_ativo and p.arquivado_em is null and p.usuario_id is not null
  on conflict do nothing;

  update public.tarefas t set status = 'feito', feita_em = now(), atualizado_em = now()
   where t.status <> 'feito' and t.origem like 'venc:%'
     and not exists (select 1 from public.adm_vencimentos v where v.arquivado_em is null and t.origem like 'venc:' || v.id || ':' || v.vence_em || ':%');
  update public.tarefas t set status = 'feito', feita_em = now(), atualizado_em = now()
   where t.status <> 'feito' and t.origem like 'manut:%'
     and not exists (select 1 from public.adm_manutencoes m where m.arquivado_em is null and m.status <> 'feito'
                       and t.origem like 'manut:' || m.id || ':' || m.proxima_data || ':%');
end $$;
revoke all on function public.adm_atualizar_tarefas() from public, anon;
grant execute on function public.adm_atualizar_tarefas() to authenticated;

-- Atualiza os avisos sempre que algo muda nas tabelas.
create or replace function public.adm_tarefas_gatilho() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.adm_atualizar_tarefas(); return null; end $$;
drop trigger if exists adm_vencimentos_tarefas on public.adm_vencimentos;
create trigger adm_vencimentos_tarefas after insert or update or delete on public.adm_vencimentos for each statement execute function public.adm_tarefas_gatilho();
drop trigger if exists adm_manutencoes_tarefas on public.adm_manutencoes;
create trigger adm_manutencoes_tarefas after insert or update or delete on public.adm_manutencoes for each statement execute function public.adm_tarefas_gatilho();
