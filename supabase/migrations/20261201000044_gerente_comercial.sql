-- Perfil Gerente comercial (Jessica): Caixa, Vendas, Clientes e o Quadro de produção (só ver),
-- com uma tela inicial própria (vendas do dia, gráfico do mês e comissões).
insert into public.perfis (id, nome, descricao)
values ('gerente_comercial', 'Gerente comercial', 'Caixa, vendas, clientes e comissões da equipe; vê o quadro de produção.')
on conflict (id) do update set nome = excluded.nome, descricao = excluded.descricao;

delete from public.perfil_permissoes where perfil_id = 'gerente_comercial';
insert into public.perfil_permissoes (perfil_id, modulo_id, acao) values
  ('gerente_comercial', 'comercial', 'ver'), ('gerente_comercial', 'comercial', 'criar'),
  ('gerente_comercial', 'comercial', 'editar'), ('gerente_comercial', 'comercial', 'aprovar'),
  ('gerente_comercial', 'producao', 'ver');

-- Percentual de comissão de cada vendedora (fica na folha, que a gerente não abre).
create or replace function public.comercial_comissoes()
returns table (pessoa_id uuid, nome text, nome_vendas text, percentual numeric)
language sql stable security definer set search_path = public as $$
  select p.id, coalesce(nullif(r.nome_no_fluxo, ''), nullif(p.apelido, ''), split_part(p.nome, ' ', 1)), p.nome_vendas, r.comissao_percentual
    from public.pessoas p join public.folha_regras r on r.pessoa_id = p.id
   where p.arquivado_em is null and r.comissao_percentual is not null and coalesce(r.ativo, true)
     and public.tem_permissao('comercial', 'aprovar');
$$;
revoke all on function public.comercial_comissoes() from public, anon;
grant execute on function public.comercial_comissoes() to authenticated;

update public.pessoas set perfil_id = 'gerente_comercial' where lower(email) = 'jessicacomercialcoreto@gmail.com';
