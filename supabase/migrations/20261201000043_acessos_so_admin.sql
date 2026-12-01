-- Quem usou o sistema e a que horas: só a administração vê (Diretoria não).
drop policy if exists ver on public.acessos_dia;
create policy ver on public.acessos_dia for select to authenticated using (
  exists (select 1 from public.pessoas p where p.id = public.pessoa_atual_id() and p.perfil_id = 'admin' and p.acesso_ativo)
);
