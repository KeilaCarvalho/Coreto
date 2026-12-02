-- Entrega picada: a facção pode entregar a OP em partes. Cada conferência soma em "entregue";
-- enquanto faltar parte do corte, a OP continua aberta no quadro.
alter table public.producao_ops add column if not exists entregue jsonb;

-- Soma (sinal 1) ou subtrai (sinal -1) duas grades [{cor, q:{P:8,...}}], juntando a cor sem diferenciar maiúsculas.
create or replace function public.somar_grade(a jsonb, b jsonb, sinal int default 1)
returns jsonb language sql immutable as $$
  with linhas as (
    select l->>'cor' as cor, t.key as tam, (t.value #>> '{}')::numeric as v
      from jsonb_array_elements(coalesce(a, '[]'::jsonb)) l, jsonb_each(coalesce(l->'q', '{}'::jsonb)) t
    union all
    select l->>'cor', t.key, (t.value #>> '{}')::numeric * sinal
      from jsonb_array_elements(coalesce(b, '[]'::jsonb)) l, jsonb_each(coalesce(l->'q', '{}'::jsonb)) t
  ), s as (
    select lower(trim(cor)) as k, min(cor) as cor, tam, sum(v) as v from linhas group by 1, 3
  )
  select coalesce(jsonb_agg(jsonb_build_object('cor', cor, 'q', q)), '[]'::jsonb)
    from (select k, min(cor) as cor, jsonb_object_agg(tam, v) as q from s where v > 0 group by k) x;
$$;

create or replace function public.total_grade(g jsonb)
returns numeric language sql immutable as $$
  select coalesce(sum((t.value #>> '{}')::numeric), 0)
    from jsonb_array_elements(coalesce(g, '[]'::jsonb)) l, jsonb_each(coalesce(l->'q', '{}'::jsonb)) t;
$$;

create or replace function public.conferir_op(p_op uuid, p_produto uuid, p_data date, p_observacao text, p_itens jsonb, p_faltas jsonb, p_segurar boolean)
returns uuid language plpgsql set search_path = public as $$
declare
  op public.producao_ops;
  parceiro uuid;
  rec uuid;
  falta jsonb;
  texto text := '';
  modelo text;
  ja jsonb;
  resta numeric;
begin
  if not public.tem_permissao('faccao', 'criar') then raise exception 'Seu perfil não pode conferir a chegada da facção.'; end if;
  select * into op from public.producao_ops where id = p_op for update;
  if not found then raise exception 'OP não encontrada.'; end if;
  if op.conferida_em is not null then raise exception 'Esta OP já foi conferida.'; end if;
  select nome into modelo from public.produtos where id = p_produto;
  if modelo is null then raise exception 'Escolha o modelo do catálogo.'; end if;

  if nullif(trim(op.faccao), '') is not null then
    select id into parceiro from public.parceiros where tipo = 'faccao' and lower(nome) = lower(trim(op.faccao)) and arquivado_em is null limit 1;
    if parceiro is null then
      insert into public.parceiros (tipo, nome) values ('faccao', trim(op.faccao)) returning id into parceiro;
    end if;
  end if;

  rec := public.registrar_recebimento(null, p_produto, parceiro, p_data,
    concat_ws(' · ', case when op.numero is not null then 'OP ' || op.numero end, nullif(trim(p_observacao), '')), p_itens);

  for falta in select * from jsonb_array_elements(coalesce(p_faltas, '[]'::jsonb)) loop
    continue when coalesce((falta ->> 'quantidade')::int, 0) <= 0;
    insert into public.producao_pendencias (op_id, recebimento_id, produto_id, variante_id, modelo, cor, tamanho, quantidade)
    values (p_op, rec, p_produto, nullif(falta ->> 'variante_id', '')::uuid, modelo, falta ->> 'cor', falta ->> 'tamanho', (falta ->> 'quantidade')::int);
    texto := texto || case when texto = '' then '' else ', ' end || (falta ->> 'quantidade') || ' ' || (falta ->> 'cor') || ' ' || (falta ->> 'tamanho');
  end loop;

  if texto <> '' then
    update public.recebimentos set pendente = coalesce(p_segurar, false), pendencia = 'Faltou da OP: ' || texto where id = rec;
  end if;

  -- Entrega picada: soma o que já veio (o que faltou desta entrega fica nas pendências).
  ja := public.somar_grade(op.entregue, op.entrega, 1);
  resta := public.total_grade(public.somar_grade(op.grade, ja, -1));
  if resta > 0 then
    -- Ainda falta parte do corte: a OP continua na etapa, pronta para o próximo aviso.
    update public.producao_ops set entregue = ja, entrega = null, pronta_em = null, recebimento_id = rec, produto_id = p_produto,
      atualizado_em = now() where id = p_op;
    return rec;
  end if;

  update public.producao_ops set entregue = ja, conferida_em = now(), recebimento_id = rec, produto_id = p_produto,
    coluna_id = 'estoque', movido_em = now(), atualizado_em = now() where id = p_op;
  if op.coluna_id <> 'estoque' then insert into public.producao_historico (op_id, de, para) values (p_op, op.coluna_id, 'estoque'); end if;
  return rec;
end $$;
revoke all on function public.conferir_op(uuid, uuid, date, text, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.conferir_op(uuid, uuid, date, text, jsonb, jsonb, boolean) to authenticated;
