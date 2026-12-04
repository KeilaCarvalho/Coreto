-- Tela de Clientes rápida: contagens e a lista de cada aba numa ida ao banco (respeita a carteira de cada vendedora).
create or replace function public.clientes_painel(p_ver text, p_vendedora text default '', p_q text default '', p_limite int default 300)
returns jsonb language sql stable set search_path = public as $$
  with hoje as (select (now() at time zone 'America/Sao_Paulo')::date d),
  base as (
    select c.*, (select coalesce(nullif(p.apelido, ''), p.nome) from public.pessoas p where p.id = c.vendedora_id) vend_carteira
      from public.clientes c
     where c.arquivado_em is null
       and (coalesce(p_vendedora, '') = '' or (p_vendedora = 'sem' and c.vendedora_id is null)
            or (p_vendedora ~ '^[0-9a-f-]{36}$' and c.vendedora_id = p_vendedora::uuid))
       and (coalesce(trim(p_q), '') = '' or c.nome ilike '%' || trim(p_q) || '%'
            or (regexp_replace(p_q, '\D', '', 'g') <> '' and c.telefone like '%' || regexp_replace(p_q, '\D', '', 'g') || '%')
            or c.codigo_externo = trim(p_q))
  ),
  marcada as (
    select b.*,
      (b.proximo_contato is not null and b.proximo_contato <= h.d) e_retorno,
      (to_char(b.nascimento, 'MM') = to_char(h.d, 'MM') and b.ultima_compra >= h.d - 365) e_aniv,
      (b.etapa = 'nao_contatada') e_nao,
      (b.ultima_compra is not null and b.ultima_compra < h.d - 90) e_sumida
    from base b, hoje h
  ),
  escolhidas as (
    select * from marcada m
     where case coalesce(p_ver, 'retornos')
             when 'retornos' then e_retorno when 'aniversariantes' then e_aniv
             when 'nao_contatadas' then e_nao when 'sumidas' then e_sumida else true end
  )
  select jsonb_build_object(
    'contagens', (select jsonb_build_object(
        'retornos', count(*) filter (where e_retorno), 'aniversariantes', count(*) filter (where e_aniv),
        'nao_contatadas', count(*) filter (where e_nao), 'sumidas', count(*) filter (where e_sumida), 'todas', count(*)) from marcada),
    'total', (select count(*) from escolhidas),
    'lista', coalesce((select jsonb_agg(to_jsonb(x)) from (
        select e.id, e.nome, e.telefone, e.cidade, e.nascimento, e.ultima_compra, e.total_gasto, e.qtd_compras, e.etapa, e.proximo_contato,
               coalesce(e.vend_carteira, nullif(trim(e.vendedora_nome), ''),
                        (select x.vendedora_nome from public.cliente_compras x where x.cliente_id = e.id and nullif(trim(x.vendedora_nome), '') is not null order by x.data desc limit 1)) vendedora,
               (e.vend_carteira is not null) carteira
          from escolhidas e
         order by case when p_ver = 'retornos' then e.proximo_contato end,
                  case when p_ver = 'aniversariantes' then to_char(e.nascimento, 'DD') end,
                  case when p_ver = 'sumidas' then -e.total_gasto end,
                  e.nome
         limit greatest(1, least(p_limite, 1000))) x), '[]'::jsonb)
  );
$$;
revoke all on function public.clientes_painel(text, text, text, int) from public, anon;
grant execute on function public.clientes_painel(text, text, text, int) to authenticated;
