-- Aniversariantes dos próximos dias (tela inicial da gerente comercial).
create or replace function public.comercial_aniversariantes(p_dias int default 7)
returns table (id uuid, nome text, telefone text, nascimento date, dia date)
language sql stable security definer set search_path = public as $$
  with hoje as (select (now() at time zone 'America/Sao_Paulo')::date d),
  c as (
    select c.id, c.nome, c.telefone, c.nascimento,
      -- próximo aniversário a partir de hoje (29/02 cai em 28/02 nos anos comuns)
      (c.nascimento + ((extract(year from age(h.d - 1, c.nascimento))::int + 1) * interval '1 year'))::date dia
    from public.clientes c, hoje h
    where c.nascimento is not null and c.nascimento < h.d and c.arquivado_em is null and public.tem_permissao('comercial', 'aprovar')
  )
  select c.id, c.nome, c.telefone, c.nascimento, c.dia from c, hoje h where c.dia <= h.d + p_dias order by c.dia, c.nome;
$$;
revoke all on function public.comercial_aniversariantes(int) from public, anon;
grant execute on function public.comercial_aniversariantes(int) to authenticated;
