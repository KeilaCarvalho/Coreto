-- Quadro/Ficha (pedidos da produção, 09/12):
-- 1) "Entrada de estoque" passa a se chamar "Produção finalizada".
-- 2) Fracionar OP: parte do corte vai para outra facção/costureira numa OP filha (228.1, 228.2...).
-- 3) Vários lançamentos por OP (entregas em semanas diferentes); o saldo é o corte menos tudo o que já foi lançado.
-- 4) Peça avulsa na ficha com grade de cor e tamanho.
update public.producao_colunas set nome = 'Produção finalizada' where id = 'estoque';

alter table public.producao_ops add column if not exists op_mae_id uuid references public.producao_ops(id);
alter table public.producao_ops add column if not exists parte int;
alter table public.producao_ficha_extras add column if not exists grade jsonb;

drop index if exists public.producao_lancamentos_aberto;

-- Saldo do corte ainda não lançado na ficha
create or replace function public.producao_saldo(p_op uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select public.somar_grade(o.grade,
           (select coalesce(jsonb_agg(e), '[]') from public.producao_lancamentos l, jsonb_array_elements(l.grade) e where l.op_id = o.id), -1)
    from public.producao_ops o where o.id = p_op;
$$;
revoke all on function public.producao_saldo(uuid) from public, anon;
grant execute on function public.producao_saldo(uuid) to authenticated;

create or replace function public.producao_lancar(p_op uuid, p_data date, p_grade jsonb, p_valor numeric)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  op public.producao_ops;
  limpa jsonb;
  excesso numeric;
  n int;
  novo uuid;
begin
  if not (public.tem_permissao('producao', 'criar') or public.tem_permissao('faccao', 'criar')) then
    raise exception 'Seu perfil não pode lançar a produção.';
  end if;
  select * into op from public.producao_ops where id = p_op and arquivado_em is null for update;
  if not found then raise exception 'OP não encontrada.'; end if;
  if op.conferida_em is not null then raise exception 'Esta OP já foi toda entregue.'; end if;
  limpa := public.somar_grade('[]'::jsonb, p_grade, 1);
  n := public.total_grade(limpa)::int;
  if n <= 0 then raise exception 'Digite quantas peças chegaram.'; end if;
  if op.grade is not null and public.total_grade(op.grade) > 0 then
    select coalesce(sum(greatest(-(t.value #>> '{}')::numeric, 0)), 0) into excesso
      from jsonb_array_elements(public.somar_grade_neg(public.producao_saldo(p_op), limpa)) l, jsonb_each(l->'q') t;
    if excesso > 0 then raise exception 'Tem tamanho com mais peças do que o saldo do corte.'; end if;
  end if;
  if p_valor is not null and p_valor < 0 then raise exception 'Valor inválido.'; end if;

  insert into public.producao_lancamentos (op_id, data, grade, pecas, valor_unitario, faccao)
  values (p_op, coalesce(p_data, (now() at time zone 'America/Sao_Paulo')::date), limpa, n,
          coalesce(p_valor, op.valor_unitario), op.faccao)
  returning id into novo;

  -- O aviso na Chegada da facção soma tudo o que foi lançado e ainda não conferido.
  update public.producao_ops set entrega = public.somar_grade(coalesce(entrega, '[]'), limpa, 1), pronta_em = now(),
    valor_unitario = coalesce(p_valor, valor_unitario), atualizado_em = now() where id = p_op;
  return novo;
end $$;

create or replace function public.producao_desfazer_lancamento(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare l public.producao_lancamentos; resto jsonb;
begin
  if not (public.tem_permissao('producao', 'criar') or public.tem_permissao('faccao', 'criar')) then
    raise exception 'Seu perfil não pode mexer na ficha.';
  end if;
  select * into l from public.producao_lancamentos where id = p_id;
  if not found then raise exception 'Lançamento não encontrado.'; end if;
  if l.conferido_em is not null then raise exception 'Já foi conferido na Chegada da facção; não dá para desfazer aqui.'; end if;
  delete from public.producao_lancamentos where id = p_id;
  select public.somar_grade(entrega, l.grade, -1) into resto from public.producao_ops where id = l.op_id;
  update public.producao_ops
     set entrega = case when public.total_grade(resto) > 0 then resto end,
         pronta_em = case when public.total_grade(resto) > 0 then pronta_em end,
         atualizado_em = now()
   where id = l.op_id;
end $$;

-- Fraciona: tira do corte da OP o que vai para outra facção e cria a OP filha (mesmo número, parte seguinte).
create or replace function public.producao_fracionar(p_op uuid, p_grade jsonb, p_faccao text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  op public.producao_ops;
  mae uuid;
  limpa jsonb;
  excesso numeric;
  prox int;
  novo uuid;
begin
  if not (public.tem_permissao('producao', 'editar') or public.tem_permissao('faccao', 'editar')) then
    raise exception 'Seu perfil não pode dividir a OP.';
  end if;
  select * into op from public.producao_ops where id = p_op and arquivado_em is null for update;
  if not found then raise exception 'OP não encontrada.'; end if;
  if op.conferida_em is not null then raise exception 'Esta OP já foi toda entregue.'; end if;
  limpa := public.somar_grade('[]'::jsonb, p_grade, 1);
  if public.total_grade(limpa) <= 0 then raise exception 'Escolha quantas peças vão para a outra parte.'; end if;
  select coalesce(sum(greatest(-(t.value #>> '{}')::numeric, 0)), 0) into excesso
    from jsonb_array_elements(public.somar_grade_neg(public.producao_saldo(p_op), limpa)) l, jsonb_each(l->'q') t;
  if excesso > 0 then raise exception 'Tem tamanho com mais peças do que o saldo desta OP.'; end if;
  if public.total_grade(public.somar_grade(op.grade, limpa, -1)) <= 0 then raise exception 'Deixe pelo menos uma peça nesta OP.'; end if;

  mae := coalesce(op.op_mae_id, op.id);
  update public.producao_ops set parte = 1 where id = mae and parte is null;
  select coalesce(max(parte), 1) + 1 into prox from public.producao_ops where id = mae or op_mae_id = mae;

  update public.producao_ops set grade = public.somar_grade(grade, limpa, -1),
    quantidade = public.total_grade(public.somar_grade(grade, limpa, -1))::int, atualizado_em = now() where id = p_op;

  insert into public.producao_ops (numero, titulo, tecido, produto_id, quantidade, prazo, etiqueta, observacao, coluna_id, ordem, faccao,
                                   data_corte, cortador, composicao, matriz, tamanhos, grade, valor_unitario, op_mae_id, parte, criado_por)
  values (op.numero, op.titulo, op.tecido, op.produto_id, public.total_grade(limpa)::int, op.prazo, op.etiqueta,
          concat_ws(' · ', 'Parte da OP ' || coalesce(op.numero::text, ''), nullif(op.observacao, '')),
          op.coluna_id, op.ordem + 0.5, coalesce(nullif(trim(p_faccao), ''), op.faccao),
          op.data_corte, op.cortador, op.composicao, op.matriz, op.tamanhos, limpa, op.valor_unitario, mae, prox, public.pessoa_atual_id())
  returning id into novo;
  insert into public.producao_historico (op_id, de, para) values (novo, null, op.coluna_id);
  return novo;
end $$;
revoke all on function public.producao_fracionar(uuid, jsonb, text) from public, anon;
grant execute on function public.producao_fracionar(uuid, jsonb, text) to authenticated;
