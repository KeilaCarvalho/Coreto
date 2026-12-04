-- Compras das clientes a partir do HeraDash: processa o lote inteiro de uma vez (antes recalculava todas as
-- clientes a cada dia gravado, o que estourava o tempo ao puxar meses de histórico).
create or replace function public.hera_dias_compras_ins()
returns trigger language plpgsql security definer set search_path = public as $$
declare d date; n int := 0;
begin
  for d in select distinct data from novos where clientes is not null and clientes <> '[]'::jsonb loop
    perform public.hera_compras_do_dia(d); n := n + 1;
  end loop;
  if n > 0 then perform public.recalcular_clientes(); end if;
  return null;
end $$;

create or replace function public.hera_dias_compras_upd()
returns trigger language plpgsql security definer set search_path = public as $$
declare d date; n int := 0;
begin
  for d in select distinct x.data from novos x join antigos o on o.data = x.data and o.loja = x.loja
            where x.clientes is distinct from o.clientes loop
    perform public.hera_compras_do_dia(d); n := n + 1;
  end loop;
  if n > 0 then perform public.recalcular_clientes(); end if;
  return null;
end $$;

drop trigger if exists hera_dias_compras on public.hera_dias;
drop trigger if exists hera_dias_compras_ins on public.hera_dias;
drop trigger if exists hera_dias_compras_upd on public.hera_dias;
create trigger hera_dias_compras_ins after insert on public.hera_dias
  referencing new table as novos for each statement execute function public.hera_dias_compras_ins();
create trigger hera_dias_compras_upd after update on public.hera_dias
  referencing new table as novos old table as antigos for each statement execute function public.hera_dias_compras_upd();
