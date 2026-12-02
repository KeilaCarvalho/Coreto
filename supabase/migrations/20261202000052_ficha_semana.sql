-- Ficha da semana da produção (substitui a folha "Produção de facção"): o que chegou de cada OP na semana,
-- o valor por peça da facção, extras (peças sem OP) e o valor semanal da gerência.
alter table public.producao_ops add column if not exists valor_unitario numeric(10,2) check (valor_unitario is null or valor_unitario >= 0);
alter table public.recebimentos add column if not exists op_id uuid references public.producao_ops(id) on delete set null;
create index if not exists recebimentos_op on public.recebimentos (op_id);

-- Liga as chegadas já conferidas à OP (a observação começa com "OP 228 · ...").
update public.recebimentos r set op_id = o.id
  from public.producao_ops o
 where r.op_id is null and o.recebimento_id = r.id;

-- A conferência passa a gravar de qual OP veio a chegada.
do $$ declare d text; begin
  d := pg_get_functiondef('public.conferir_op(uuid, uuid, date, text, jsonb, jsonb, boolean)'::regprocedure);
  if position('set op_id = p_op' in d) = 0 then
    d := replace(d, $a$  for falta in select * from jsonb_array_elements(coalesce(p_faltas, '[]'::jsonb)) loop$a$,
      $b$  update public.recebimentos set op_id = p_op where id = rec;

  for falta in select * from jsonb_array_elements(coalesce(p_faltas, '[]'::jsonb)) loop$b$);
    execute d;
  end if;
end $$;

-- Cabeçalho da semana (segunda-feira): valor da gerência e observações.
create table if not exists public.producao_fichas (
  semana          date primary key check (extract(isodow from semana) = 1),
  gerencia_valor  numeric(12,2) not null default 560 check (gerencia_valor >= 0),
  observacao      text check (length(observacao) <= 1000),
  atualizado_em   timestamptz not null default now()
);
-- Linhas extras (peça sem OP, ajuste): ex.: "Lenço crochê · Lucimar · R$ 120".
create table if not exists public.producao_ficha_extras (
  id             bigserial primary key,
  semana         date not null,
  descricao      text not null check (length(descricao) between 1 and 160),
  faccao         text check (length(faccao) <= 80),
  pecas          int check (pecas is null or pecas >= 0),
  valor_unitario numeric(10,2) check (valor_unitario is null or valor_unitario >= 0),
  total          numeric(12,2) not null check (total >= 0),
  criado_em      timestamptz not null default now()
);
create index if not exists producao_ficha_extras_semana on public.producao_ficha_extras (semana);

alter table public.producao_fichas enable row level security;
alter table public.producao_ficha_extras enable row level security;
grant select, insert, update, delete on public.producao_fichas, public.producao_ficha_extras to authenticated;
grant usage on sequence public.producao_ficha_extras_id_seq to authenticated;
do $$ declare t text; begin
  foreach t in array array['producao_fichas', 'producao_ficha_extras'] loop
    execute format('drop policy if exists ver on public.%I', t);
    execute format('drop policy if exists mexer on public.%I', t);
    execute format('create policy ver on public.%I for select to authenticated using (public.tem_permissao(''faccao'', ''ver'') or public.tem_permissao(''producao'', ''ver''))', t);
    execute format('create policy mexer on public.%I for all to authenticated using (public.tem_permissao(''faccao'', ''criar'')) with check (public.tem_permissao(''faccao'', ''criar''))', t);
  end loop;
end $$;

-- O que chegou na semana, peça por peça (cor e tamanho), com a OP e o valor da facção.
create or replace function public.producao_ficha_semana(p_inicio date)
returns table (op_id uuid, numero int, modelo text, faccao text, valor_unitario numeric, recebimento_id uuid, cor text, tamanho text, quantidade int)
language sql stable security definer set search_path = public as $$
  select o.id, o.numero, coalesce(o.titulo, p.nome), coalesce(o.faccao, pa.nome), o.valor_unitario, r.id, c.nome, v.tamanho, sum(m.quantidade)::int
    from public.movimentacoes_estoque m
    join public.recebimentos r on r.id::text = m.documento_id
    join public.variantes v on v.id = m.variante_id
    left join public.cores c on c.id = v.cor_id
    left join public.produtos p on p.id = r.produto_id
    left join public.producao_ops o on o.id = r.op_id
    left join public.parceiros pa on pa.id = r.parceiro_id
   where m.documento_tipo = 'recebimento' and m.tipo = 'entrada_producao' and m.estorno_de is null
     and (m.ocorrido_em at time zone 'America/Sao_Paulo')::date between p_inicio and p_inicio + 6
     and not exists (select 1 from public.movimentacoes_estoque e where e.estorno_de = m.id)
     and (public.tem_permissao('faccao', 'ver') or public.tem_permissao('producao', 'ver'))
   group by 1, 2, 3, 4, 5, 6, 7, 8
   order by 2 nulls last, 3, 7, 8;
$$;
revoke all on function public.producao_ficha_semana(date) from public, anon;
grant execute on function public.producao_ficha_semana(date) to authenticated;
