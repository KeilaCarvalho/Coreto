-- Conferência da facção: cor ou tamanho que ainda não existe no modelo é criado na hora
-- (a facção costura cores novas que o catálogo ainda não tem).
create or replace function public.garantir_variante(p_produto uuid, p_cor text, p_tamanho text)
returns uuid language plpgsql security definer set search_path = public as $$
declare cor uuid; var uuid; ref text; nome_cor text := initcap(lower(trim(p_cor))); tam text := upper(trim(p_tamanho));
begin
  if not public.tem_permissao('faccao', 'criar') then raise exception 'Seu perfil não pode conferir a chegada da facção.'; end if;
  if coalesce(nome_cor, '') = '' or coalesce(tam, '') = '' then raise exception 'Cor ou tamanho em branco.'; end if;
  select referencia into ref from public.produtos where id = p_produto;
  if ref is null then raise exception 'Modelo não encontrado.'; end if;
  select id into cor from public.cores where arquivado_em is null
    and (lower(nome) = lower(nome_cor) or public.normalizar_nome(nome) = public.normalizar_nome(nome_cor)) limit 1;
  if cor is null then insert into public.cores (nome) values (nome_cor) returning id into cor; end if;
  insert into public.produto_cores (produto_id, cor_id) values (p_produto, cor) on conflict do nothing;
  select id into var from public.variantes where produto_id = p_produto and cor_id = cor and upper(tamanho) = tam;
  if var is null then
    insert into public.variantes (produto_id, cor_id, tamanho, sku)
    values (p_produto, cor, tam, upper(left(regexp_replace(ref, '\s', '', 'g'), 20)) || '-' || upper(left(regexp_replace(public.normalizar_nome(nome_cor), '\s', '', 'g'), 12)) || '-' || tam || '-' || substr(md5(random()::text), 1, 4))
    returning id into var;
  end if;
  return var;
end $$;
revoke all on function public.garantir_variante(uuid, text, text) from public, anon;
grant execute on function public.garantir_variante(uuid, text, text) to authenticated;
