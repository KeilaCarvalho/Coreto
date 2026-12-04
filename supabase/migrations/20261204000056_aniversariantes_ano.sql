-- Aniversariantes: só quem comprou nos últimos 12 meses, sempre com a vendedora.
-- Vendedora = a da carteira; sem carteira, quem atendeu na última compra com vendedora conhecida.
create or replace function public.clientes_vendedora(p_ids uuid[])
returns table(cliente_id uuid, vendedora text)
language sql stable security definer set search_path = public as $$
  select c.id,
         coalesce(nullif(p.apelido, ''), p.nome, nullif(trim(c.vendedora_nome), ''),
                  (select x.vendedora_nome from public.cliente_compras x
                    where x.cliente_id = c.id and nullif(trim(x.vendedora_nome), '') is not null
                    order by x.data desc limit 1))
    from public.clientes c left join public.pessoas p on p.id = c.vendedora_id
   where c.id = any(p_ids) and public.tem_permissao('comercial', 'ver');
$$;
revoke all on function public.clientes_vendedora(uuid[]) from public, anon;
grant execute on function public.clientes_vendedora(uuid[]) to authenticated;

drop function if exists public.comercial_aniversariantes(integer);
create function public.comercial_aniversariantes(p_dias integer default 7)
returns table(id uuid, nome text, telefone text, nascimento date, dia date, vendedora text)
language sql stable security definer set search_path = public as $$
  with hoje as (select (now() at time zone 'America/Sao_Paulo')::date d),
  c as (
    select c.id, c.nome, c.telefone, c.nascimento,
      (c.nascimento + ((extract(year from age(h.d - 1, c.nascimento))::int + 1) * interval '1 year'))::date dia
    from public.clientes c, hoje h
    where c.nascimento is not null and c.nascimento < h.d and c.arquivado_em is null
      and c.ultima_compra >= h.d - 365
      and public.tem_permissao('comercial', 'aprovar')
  )
  select c.id, c.nome, c.telefone, c.nascimento, c.dia, v.vendedora
    from c, hoje h, lateral public.clientes_vendedora(array[c.id]) v
   where c.dia <= h.d + p_dias order by c.dia, c.nome;
$$;
revoke all on function public.comercial_aniversariantes(integer) from public, anon;
grant execute on function public.comercial_aniversariantes(integer) to authenticated;
