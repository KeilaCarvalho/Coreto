-- Etapas (colunas) do quadro de produção editáveis por quem pode editar a produção, como as listas do Trello.
create policy criar on public.producao_colunas for insert to authenticated with check (public.tem_permissao('producao', 'editar'));
create policy editar on public.producao_colunas for update to authenticated using (public.tem_permissao('producao', 'editar')) with check (public.tem_permissao('producao', 'editar'));
create policy apagar on public.producao_colunas for delete to authenticated using (public.tem_permissao('producao', 'editar'));

-- Reordena todas as etapas de uma vez (lista de ids na ordem nova).
create or replace function public.ordenar_colunas_producao(p_ids text[])
returns void language plpgsql set search_path = public as $$
begin
  if not public.tem_permissao('producao', 'editar') then raise exception 'Seu perfil não pode mexer nas etapas.'; end if;
  update public.producao_colunas c set ordem = x.i
    from unnest(p_ids) with ordinality as x(id, i) where c.id = x.id;
end $$;
revoke all on function public.ordenar_colunas_producao(text[]) from public, anon;
grant execute on function public.ordenar_colunas_producao(text[]) to authenticated;

-- Exclui uma etapa vazia. OPs arquivadas que estavam nela passam para a etapa final (só para não ficarem sem etapa).
-- "estoque" não sai: é para onde a conferência da chegada manda a OP.
create or replace function public.excluir_coluna_producao(p_id text)
returns void language plpgsql set search_path = public as $$
declare destino text;
begin
  if not public.tem_permissao('producao', 'editar') then raise exception 'Seu perfil não pode mexer nas etapas.'; end if;
  if p_id = 'estoque' then raise exception 'A etapa "Entrada de estoque" não pode ser excluída: a conferência da chegada manda as OPs para ela. Você pode renomear.'; end if;
  if exists (select 1 from public.producao_ops where coluna_id = p_id and arquivado_em is null) then
    raise exception 'Essa etapa ainda tem OPs. Mova ou arquive as OPs antes de excluir.';
  end if;
  select id into destino from public.producao_colunas where id <> p_id order by (id = 'estoque') desc, ordem desc limit 1;
  if destino is null then raise exception 'O quadro precisa ter pelo menos uma etapa.'; end if;
  update public.producao_ops set coluna_id = destino where coluna_id = p_id;
  delete from public.producao_colunas where id = p_id;
end $$;
revoke all on function public.excluir_coluna_producao(text) from public, anon;
grant execute on function public.excluir_coluna_producao(text) to authenticated;
