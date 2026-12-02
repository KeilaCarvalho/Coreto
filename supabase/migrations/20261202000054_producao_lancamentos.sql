-- Ficha da semana lançada pela produção (Leide): o que a facção entregou na semana, por OP, cor e tamanho,
-- com o valor por peça. A facção recebe pelo lançado. O lançamento vira o "disse que entregou" da conferência
-- na Chegada da facção; o resto do corte continua na OP.
create table if not exists public.producao_lancamentos (
  id              uuid primary key default gen_random_uuid(),
  op_id           uuid not null references public.producao_ops(id) on delete cascade,
  data            date not null,
  semana          date generated always as (data - ((extract(isodow from data))::int - 1)) stored,
  grade           jsonb not null,
  pecas           int not null check (pecas > 0),
  valor_unitario  numeric(10,2) check (valor_unitario is null or valor_unitario >= 0),
  faccao          text,
  lancado_por     uuid default public.pessoa_atual_id(),
  lancado_em      timestamptz not null default now(),
  conferido_em    timestamptz,
  recebimento_id  uuid references public.recebimentos(id) on delete set null
);
create index if not exists producao_lancamentos_semana on public.producao_lancamentos (semana);
create index if not exists producao_lancamentos_op on public.producao_lancamentos (op_id);
-- Uma OP só tem um lançamento esperando conferência por vez.
create unique index if not exists producao_lancamentos_aberto on public.producao_lancamentos (op_id) where conferido_em is null;

alter table public.producao_lancamentos enable row level security;
grant select on public.producao_lancamentos to authenticated;
drop policy if exists ver on public.producao_lancamentos;
create policy ver on public.producao_lancamentos for select to authenticated
  using (public.tem_permissao('producao', 'ver') or public.tem_permissao('faccao', 'ver'));

-- Ficha (gerência, extras) também para a produção.
do $$ declare t text; begin
  foreach t in array array['producao_fichas', 'producao_ficha_extras'] loop
    execute format('drop policy if exists mexer on public.%I', t);
    execute format('create policy mexer on public.%I for all to authenticated using (public.tem_permissao(''faccao'', ''criar'') or public.tem_permissao(''producao'', ''criar'')) with check (public.tem_permissao(''faccao'', ''criar'') or public.tem_permissao(''producao'', ''criar''))', t);
  end loop;
end $$;

-- Lança a entrega da semana de uma OP. Não deixa passar do que ainda falta do corte.
create or replace function public.producao_lancar(p_op uuid, p_data date, p_grade jsonb, p_valor numeric)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  op public.producao_ops;
  limpa jsonb;
  resta jsonb;
  excesso numeric;
  n int;
  novo uuid;
begin
  if not (public.tem_permissao('producao', 'criar') or public.tem_permissao('faccao', 'criar')) then
    raise exception 'Seu perfil não pode lançar a produção.';
  end if;
  select * into op from public.producao_ops where id = p_op and arquivado_em is null for update;
  if not found then raise exception 'OP não encontrada.'; end if;
  if op.conferida_em is not null then raise exception 'Esta OP já foi toda entregue.'; end if;
  if exists (select 1 from public.producao_lancamentos where op_id = p_op and conferido_em is null) then
    raise exception 'Esta OP já tem um lançamento esperando conferência.';
  end if;
  limpa := public.somar_grade('[]'::jsonb, p_grade, 1);           -- tira zeros e junta cores repetidas
  n := public.total_grade(limpa)::int;
  if n <= 0 then raise exception 'Digite quantas peças chegaram.'; end if;
  if op.grade is not null and public.total_grade(op.grade) > 0 then
    resta := public.somar_grade(op.grade, op.entregue, -1);
    select coalesce(sum(greatest(-(t.value #>> '{}')::numeric, 0)), 0) into excesso
      from jsonb_array_elements(public.somar_grade_neg(resta, limpa)) l, jsonb_each(l->'q') t;
    if excesso > 0 then raise exception 'Tem tamanho com mais peças do que falta do corte.'; end if;
  end if;
  if p_valor is not null and p_valor < 0 then raise exception 'Valor inválido.'; end if;

  insert into public.producao_lancamentos (op_id, data, grade, pecas, valor_unitario, faccao)
  values (p_op, coalesce(p_data, (now() at time zone 'America/Sao_Paulo')::date), limpa, n,
          coalesce(p_valor, op.valor_unitario), op.faccao)
  returning id into novo;

  -- Vira o aviso de "pronta para entregar" na Chegada da facção.
  update public.producao_ops set entrega = limpa, pronta_em = now(),
    valor_unitario = coalesce(p_valor, valor_unitario), atualizado_em = now() where id = p_op;
  return novo;
end $$;

-- Subtração que mantém negativos (para achar tamanho que passou do que falta).
create or replace function public.somar_grade_neg(a jsonb, b jsonb)
returns jsonb language sql immutable as $$
  with linhas as (
    select lower(trim(l->>'cor')) k, t.key tam, (t.value #>> '{}')::numeric v
      from jsonb_array_elements(coalesce(a, '[]')) l, jsonb_each(coalesce(l->'q', '{}')) t
    union all
    select lower(trim(l->>'cor')), t.key, -(t.value #>> '{}')::numeric
      from jsonb_array_elements(coalesce(b, '[]')) l, jsonb_each(coalesce(l->'q', '{}')) t
  ), s as (select k, tam, sum(v) v from linhas group by 1, 2)
  select coalesce(jsonb_agg(jsonb_build_object('cor', k, 'q', q)), '[]') from (select k, jsonb_object_agg(tam, v) q from s group by k) x;
$$;

-- Desfaz um lançamento que ainda não foi conferido.
create or replace function public.producao_desfazer_lancamento(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare l public.producao_lancamentos;
begin
  if not (public.tem_permissao('producao', 'criar') or public.tem_permissao('faccao', 'criar')) then
    raise exception 'Seu perfil não pode mexer na ficha.';
  end if;
  select * into l from public.producao_lancamentos where id = p_id;
  if not found then raise exception 'Lançamento não encontrado.'; end if;
  if l.conferido_em is not null then raise exception 'Já foi conferido na Chegada da facção; não dá para desfazer aqui.'; end if;
  delete from public.producao_lancamentos where id = p_id;
  update public.producao_ops set entrega = null, pronta_em = null, atualizado_em = now() where id = l.op_id;
end $$;

-- Muda o valor por peça de um lançamento (e da OP).
create or replace function public.producao_valor_lancamento(p_id uuid, p_valor numeric)
returns void language plpgsql security definer set search_path = public as $$
declare l public.producao_lancamentos;
begin
  if not (public.tem_permissao('producao', 'criar') or public.tem_permissao('faccao', 'criar')) then
    raise exception 'Seu perfil não pode mexer na ficha.';
  end if;
  if p_valor is not null and p_valor < 0 then raise exception 'Valor inválido.'; end if;
  update public.producao_lancamentos set valor_unitario = p_valor where id = p_id returning * into l;
  if found and p_valor is not null then update public.producao_ops set valor_unitario = p_valor where id = l.op_id; end if;
end $$;

revoke all on function public.producao_lancar(uuid, date, jsonb, numeric) from public, anon;
revoke all on function public.producao_desfazer_lancamento(uuid) from public, anon;
revoke all on function public.producao_valor_lancamento(uuid, numeric) from public, anon;
grant execute on function public.producao_lancar(uuid, date, jsonb, numeric) to authenticated;
grant execute on function public.producao_desfazer_lancamento(uuid) to authenticated;
grant execute on function public.producao_valor_lancamento(uuid, numeric) to authenticated;

-- Conferência na Chegada da facção marca o lançamento como conferido.
do $$ declare d text; begin
  d := pg_get_functiondef('public.conferir_op(uuid, uuid, date, text, jsonb, jsonb, boolean)'::regprocedure);
  if position('producao_lancamentos' in d) = 0 then
    d := replace(d, $a$  update public.recebimentos set op_id = p_op where id = rec;$a$,
      $b$  update public.recebimentos set op_id = p_op where id = rec;
  update public.producao_lancamentos set conferido_em = now(), recebimento_id = rec where op_id = p_op and conferido_em is null;$b$);
    execute d;
  end if;
end $$;

-- O que já foi conferido antes desta mudança entra na ficha como lançado (pela data da chegada).
insert into public.producao_lancamentos (op_id, data, grade, pecas, valor_unitario, faccao, lancado_em, conferido_em, recebimento_id)
select o.id, r.recebido_em::date,
       (select jsonb_agg(jsonb_build_object('cor', cor, 'q', q)) from (
          select c.nome cor, jsonb_object_agg(v.tamanho, s.qt) q from (
            select m.variante_id, sum(m.quantidade) qt from public.movimentacoes_estoque m
             where m.documento_tipo = 'recebimento' and m.tipo = 'entrada_producao' and m.documento_id = r.id::text and m.estorno_de is null
             group by 1) s
          join public.variantes v on v.id = s.variante_id left join public.cores c on c.id = v.cor_id group by c.nome) g),
       (select sum(m.quantidade)::int from public.movimentacoes_estoque m where m.documento_tipo = 'recebimento' and m.tipo = 'entrada_producao' and m.documento_id = r.id::text and m.estorno_de is null),
       o.valor_unitario, o.faccao, r.criado_em, r.criado_em, r.id
  from public.recebimentos r join public.producao_ops o on o.id = r.op_id
 where not exists (select 1 from public.producao_lancamentos x where x.recebimento_id = r.id)
   and exists (select 1 from public.movimentacoes_estoque m where m.documento_tipo = 'recebimento' and m.documento_id = r.id::text and m.tipo = 'entrada_producao');
