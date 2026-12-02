-- Compras de cada cliente direto do HeraDash (substitui o relatório "Vendas do mês por vendedora").
-- Cada dia do HeraDash traz quem comprou, quantas peças e o valor. Vira uma compra por cliente por dia,
-- ligada à cliente de mesmo nome, e os totais da cliente (última compra, nº de compras, total gasto) são recalculados.
create or replace function public.hera_compras_do_dia(p_data date)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.cliente_compras (codigo_venda, cliente_nome, data, valor, valor_produtos)
  select 'HERA-' || d.data || '-' || public.normalizar_nome(c->>'nome'), min(c->>'nome'), d.data, sum((c->>'valor')::numeric), sum((c->>'valor')::numeric)
    from public.hera_dias d, jsonb_array_elements(coalesce(d.clientes, '[]')) c
   where d.data = p_data and nullif(trim(c->>'nome'), '') is not null
     -- não duplica o que já veio pelos relatórios importados
     and not exists (select 1 from public.cliente_compras x where x.data = d.data and x.codigo_venda not like 'HERA-%'
                       and public.normalizar_nome(x.cliente_nome) = public.normalizar_nome(c->>'nome'))
   group by 1, 3
  on conflict (codigo_venda) do update set valor = excluded.valor, valor_produtos = excluded.valor_produtos
    where public.cliente_compras.valor is distinct from excluded.valor;
end $$;
revoke all on function public.hera_compras_do_dia(date) from public, anon, authenticated;

create or replace function public.hera_dias_compras()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.clientes is distinct from coalesce(case when tg_op = 'UPDATE' then old.clientes end, 'null'::jsonb) then
    perform public.hera_compras_do_dia(new.data);
    perform public.recalcular_clientes();
  end if;
  return new;
end $$;
drop trigger if exists hera_dias_compras on public.hera_dias;
create trigger hera_dias_compras after insert or update of clientes on public.hera_dias
  for each row execute function public.hera_dias_compras();

-- Carga do ano inteiro que já está no banco.
do $$ declare d date; begin
  for d in select distinct data from public.hera_dias where jsonb_array_length(coalesce(clientes, '[]')) > 0 order by 1 loop
    perform public.hera_compras_do_dia(d);
  end loop;
  perform public.recalcular_clientes();
end $$;
