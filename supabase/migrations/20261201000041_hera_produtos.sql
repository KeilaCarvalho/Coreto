-- Produtos e estoque da loja vindos do HeraERP (pelo HeraDash). Só entram produtos com peça em estoque.
-- O saldo da LOJA desses produtos segue o Hera (ajustes automáticos) até o caixa do sistema substituir o PDV.
alter table public.produtos add column if not exists hera_codigo int unique;
alter table public.cores add column if not exists hera_codigo int unique;
alter table public.hera_sessao add column if not exists produtos_em date;

create or replace function public.hera_produtos_gravar(p_produtos jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  p jsonb; v jsonb;
  loja uuid := (select id from public.locais_estoque where tipo = 'loja' order by criado_em limit 1);
  prod uuid; gr uuid; col uuid; cat uuid; cor uuid; var uuid; ref text;
  -- quando o caixa daqui assumir, o saldo da Loja para de seguir o Hera (hera_sessao.estoque_loja_hera, migração 42)
  pelo_hera boolean := coalesce((select estoque_loja_hera from public.hera_sessao where id = 1), true);
  tams text[]; atual int; alvo int;
  n_prod int := 0; n_novos int := 0; n_var int := 0; n_aj int := 0;
  ordem_tam constant text[] := array['PP','P','M','G','GG','XG','XGG','EG','EGG','U','UN','34','36','38','40','42','44','46','48','50'];
begin
  if loja is null then raise exception 'Falta o local de estoque Loja.'; end if;
  for p in select * from jsonb_array_elements(p_produtos) loop
    -- tamanhos do produto, na ordem de grade
    select array_agg(t order by coalesce(array_position(ordem_tam, upper(t)), 999), t) into tams
    from (select distinct x->>'tamanho' t from jsonb_array_elements(p->'variantes') x) s;
    if tams is null then
      if not pelo_hera then continue; end if;
      -- produto que já estava no sistema e acabou no Hera: zera o saldo da Loja de tudo dele
      for var, atual in
        select s.variante_id, s.saldo from public.saldos_estoque s join public.variantes v2 on v2.id = s.variante_id
        join public.produtos p2 on p2.id = v2.produto_id
        where p2.hera_codigo = (p->>'codigo')::int and s.local_id = loja and s.saldo > 0
      loop
        insert into public.movimentacoes_estoque (tipo, variante_id, quantidade, local_origem_id, documento_tipo, observacao)
        values ('ajuste_saida', var, atual, loja, 'hera', 'Estoque da loja no HeraERP');
        n_aj := n_aj + 1;
      end loop;
      continue;
    end if;

    gr := null;
    select g.id into gr from public.grades g
     where (select array_agg(upper(tamanho) order by tamanho) from public.grade_tamanhos where grade_id = g.id)
         = (select array_agg(upper(t) order by t) from unnest(tams) t) and g.arquivado_em is null limit 1;
    if gr is null then
      insert into public.grades (nome) values (array_to_string(tams, ', ')) returning id into gr;
      insert into public.grade_tamanhos (grade_id, tamanho, ordem) select gr, t, i from unnest(tams) with ordinality u(t, i);
    end if;

    col := null;
    if nullif(p->>'colecao','') is not null and upper(p->>'colecao') not in ('UNICA','ÚNICA') then
      select id into col from public.colecoes where public.normalizar_nome(nome) = public.normalizar_nome(p->>'colecao') limit 1;
      if col is null then insert into public.colecoes (nome) values (initcap(lower(p->>'colecao'))) returning id into col; end if;
    end if;
    cat := null;
    if nullif(p->>'subgrupo','') is not null then
      select id into cat from public.categorias where public.normalizar_nome(nome) = public.normalizar_nome(p->>'subgrupo') limit 1;
      if cat is null then insert into public.categorias (nome) values (initcap(lower(p->>'subgrupo'))) returning id into cat; end if;
    end if;

    prod := null;
    select id into prod from public.produtos where hera_codigo = (p->>'codigo')::int;
    -- Produto já cadastrado aqui com a mesma referência (e ainda sem vínculo): passa a ser o do Hera.
    if prod is null then
      select id into prod from public.produtos where upper(referencia) = upper(p->>'referencia') and hera_codigo is null limit 1;
      if prod is not null then update public.produtos set hera_codigo = (p->>'codigo')::int where id = prod; end if;
    end if;
    -- O Hera tem referências repetidas em produtos diferentes: a segunda ganha o código no fim.
    ref := p->>'referencia';
    if exists (select 1 from public.produtos where upper(referencia) = upper(ref) and id is distinct from prod) then
      ref := ref || '-' || (p->>'codigo');
    end if;
    if prod is null then
      insert into public.produtos (hera_codigo, referencia, nome, grade_id, colecao_id, categoria_id, preco_venda)
      values ((p->>'codigo')::int, ref, p->>'nome', gr, col, cat, nullif(p->>'preco','')::numeric)
      returning id into prod;
      n_novos := n_novos + 1;
    else
      update public.produtos set referencia = ref, nome = p->>'nome', preco_venda = nullif(p->>'preco','')::numeric,
        colecao_id = coalesce(col, colecao_id), categoria_id = coalesce(cat, categoria_id)
      where id = prod and (referencia, nome, preco_venda) is distinct from (ref, p->>'nome', nullif(p->>'preco','')::numeric);
    end if;
    n_prod := n_prod + 1;

    for v in select * from jsonb_array_elements(p->'variantes') loop
      cor := null;
      select id into cor from public.cores where hera_codigo = (v->>'cor_codigo')::int;
      if cor is null then
        -- mesma cor pelo nome (o Hera às vezes tem duas cores com o mesmo nome: usa a que já existe)
        select id into cor from public.cores where arquivado_em is null
          and (lower(nome) = lower(v->>'cor_nome') or public.normalizar_nome(nome) = public.normalizar_nome(v->>'cor_nome'))
          order by (hera_codigo is null) desc limit 1;
        if cor is null then
          insert into public.cores (nome, hera_codigo) values (initcap(lower(v->>'cor_nome')), (v->>'cor_codigo')::int) returning id into cor;
        else
          update public.cores set hera_codigo = (v->>'cor_codigo')::int where id = cor and hera_codigo is null;
        end if;
      end if;
      insert into public.produto_cores (produto_id, cor_id) values (prod, cor) on conflict do nothing;

      var := null;
      select id into var from public.variantes where produto_id = prod and cor_id = cor and tamanho = v->>'tamanho';
      if var is null then
        insert into public.variantes (produto_id, cor_id, tamanho, sku)
        values (prod, cor, v->>'tamanho', 'H' || (p->>'codigo') || '-' || (v->>'cor_codigo') || '-' || (v->>'tamanho'))
        returning id into var;
        n_var := n_var + 1;
      end if;

      -- saldo da Loja = estoque do Hera
      if not pelo_hera then continue; end if;
      select coalesce(sum(case when local_destino_id = loja then quantidade else -quantidade end), 0) into atual
        from public.movimentacoes_estoque where variante_id = var and (local_destino_id = loja or local_origem_id = loja);
      alvo := greatest(coalesce((v->>'qtd')::int, 0), 0);
      if alvo > atual then
        insert into public.movimentacoes_estoque (tipo, variante_id, quantidade, local_destino_id, documento_tipo, observacao)
        values ('ajuste_entrada', var, alvo - atual, loja, 'hera', 'Estoque da loja no HeraERP');
        n_aj := n_aj + 1;
      elsif alvo < atual then
        insert into public.movimentacoes_estoque (tipo, variante_id, quantidade, local_origem_id, documento_tipo, observacao)
        values ('ajuste_saida', var, atual - alvo, loja, 'hera', 'Estoque da loja no HeraERP');
        n_aj := n_aj + 1;
      end if;
    end loop;

    if not pelo_hera then continue; end if;
    -- cor/tamanho que sumiu do Hera (sem peça): zera o saldo da Loja
    for var, atual in
      select v2.id, s.saldo from public.variantes v2 join public.saldos_estoque s on s.variante_id = v2.id and s.local_id = loja
      where v2.produto_id = prod and s.saldo > 0
        and not exists (select 1 from jsonb_array_elements(p->'variantes') x join public.cores c on c.id = v2.cor_id
                        where x->>'tamanho' = v2.tamanho and (c.hera_codigo = (x->>'cor_codigo')::int
                          or lower(c.nome) = lower(x->>'cor_nome') or public.normalizar_nome(c.nome) = public.normalizar_nome(x->>'cor_nome')))
    loop
      insert into public.movimentacoes_estoque (tipo, variante_id, quantidade, local_origem_id, documento_tipo, observacao)
      values ('ajuste_saida', var, atual, loja, 'hera', 'Estoque da loja no HeraERP');
      n_aj := n_aj + 1;
    end loop;
  end loop;
  return jsonb_build_object('produtos', n_prod, 'novos', n_novos, 'variantes_novas', n_var, 'ajustes', n_aj);
end $$;
revoke all on function public.hera_produtos_gravar(jsonb) from public, anon, authenticated;

-- Qual página de produtos o robô de hora em hora puxa na próxima rodada (13 páginas de 100 = o catálogo todo por dia).
alter table public.hera_sessao add column if not exists produtos_pagina int not null default 1;
