-- SKU repetido ao criar produto (09/12): cores diferentes com as mesmas 3 primeiras letras
-- (Verde/Vermelho = VER, Azul Royal/Azul Claro = AZU...) geravam o mesmo SKU e o produto ficava sem grade.
-- Agora, se o SKU já existe, a cor ganha um número: REF-VER-M, REF-VER2-M, REF-VER3-M...
create or replace function public.gerar_variantes(p_produto_id uuid)
returns integer
language plpgsql
set search_path to 'public'
as $function$
declare
  criadas int := 0;
  r record;
  sufixo text;
  sku_final text;
  n int;
begin
  for r in
    select p.id as produto_id, c.id as cor_id, gt.tamanho, upper(p.referencia) as ref,
           upper(coalesce(c.codigo, left(regexp_replace(c.nome, '\s', '', 'g'), 3))) as cor_cod
    from public.produtos p
    join public.produto_cores pc on pc.produto_id = p.id
    join public.cores c on c.id = pc.cor_id
    join public.grade_tamanhos gt on gt.grade_id = p.grade_id
    where p.id = p_produto_id
      and not exists (
        select 1 from public.variantes v
        where v.produto_id = p.id and v.cor_id = c.id and v.tamanho = gt.tamanho)
    order by c.nome, gt.ordem
  loop
    -- código da cor que nenhuma outra cor deste produto (nem outro produto com a mesma referência) usa
    sufixo := r.cor_cod; n := 1;
    while exists (select 1 from public.variantes v
                  where v.sku like r.ref || '-' || sufixo || '-%'
                    and (v.produto_id <> r.produto_id or v.cor_id <> r.cor_id)) loop
      n := n + 1; sufixo := r.cor_cod || n;
    end loop;
    sku_final := r.ref || '-' || sufixo || '-' || upper(r.tamanho);
    n := 1;
    while exists (select 1 from public.variantes v where v.sku = sku_final) loop
      n := n + 1; sku_final := r.ref || '-' || sufixo || '-' || upper(r.tamanho) || '-' || n;
    end loop;
    insert into public.variantes (produto_id, cor_id, tamanho, sku, codigo_barras)
    values (r.produto_id, r.cor_id, r.tamanho, sku_final, public.proximo_codigo_barras());
    criadas := criadas + 1;
  end loop;

  update public.variantes v set ativa = (
           exists (select 1 from public.produto_cores pc where pc.produto_id = v.produto_id and pc.cor_id = v.cor_id)
           and exists (select 1 from public.produtos p join public.grade_tamanhos gt on gt.grade_id = p.grade_id
                       where p.id = v.produto_id and gt.tamanho = v.tamanho))
  where v.produto_id = p_produto_id;

  return criadas;
end $function$;
