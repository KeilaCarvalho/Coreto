-- "Pronta p/ entregar" leva a OP para a etapa final (Entrada de estoque), onde espera a conferência
-- (feito na ação marcarPronta). Na entrega picada, depois de conferir a parte que chegou,
-- a OP volta para a etapa de onde veio, esperando o restante.
do $$ declare d text; begin
  d := pg_get_functiondef('public.conferir_op(uuid, uuid, date, text, jsonb, jsonb, boolean)'::regprocedure);
  if position('volta para a etapa' in d) = 0 then
    d := replace(d,
      $a$    update public.producao_ops set entregue = ja, entrega = null, pronta_em = null, recebimento_id = rec, produto_id = p_produto,
      atualizado_em = now() where id = p_op;
    return rec;$a$,
      $b$    update public.producao_ops set entregue = ja, entrega = null, pronta_em = null, recebimento_id = rec, produto_id = p_produto,
      atualizado_em = now() where id = p_op;
    -- volta para a etapa de onde veio antes do aviso de pronta
    if exists (select 1 from public.producao_colunas c where c.id = op.coluna_id and c.final) then
      update public.producao_ops set coluna_id = coalesce((select h.de from public.producao_historico h where h.op_id = p_op and h.para = op.coluna_id order by h.em desc limit 1), 'costura'),
        movido_em = now() where id = p_op returning coluna_id into texto;
      insert into public.producao_historico (op_id, de, para) values (p_op, op.coluna_id, texto);
    end if;
    return rec;$b$);
    execute d;
  end if;
end $$;

-- OPs já avisadas como prontas que ficaram fora da etapa final.
do $$ declare r record; fim text := (select id from public.producao_colunas where final order by ordem limit 1); begin
  for r in select id, coluna_id from public.producao_ops where pronta_em is not null and conferida_em is null and arquivado_em is null and coluna_id <> fim loop
    update public.producao_ops set coluna_id = fim, movido_em = now() where id = r.id;
    insert into public.producao_historico (op_id, de, para) values (r.id, r.coluna_id, fim);
  end loop;
end $$;
