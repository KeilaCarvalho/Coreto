-- Cada peça da retirada: descontar (entra no total a pagar), gratificação (presente, não desconta) ou a definir.
-- saida_hera: número da saída no relatório de retiradas do HeraERP, para bater com ele.
alter table public.retirada_itens add column if not exists tipo text not null default 'descontar'
  check (tipo in ('descontar', 'gratificacao', 'a_definir'));
alter table public.retirada_itens add column if not exists saida_hera text;
update public.retirada_itens set tipo = 'gratificacao' where desconto = 1 and liquido = 0;

create or replace function public.registrar_retirada(p jsonb)
returns bigint language plpgsql set search_path = public as $$
declare
  rid bigint;
  soma numeric := 0;
  abat numeric := 0;
  total numeric;
  n int := greatest(coalesce((p ->> 'parcelas')::int, 0), 0);
  venc date := (p ->> 'primeiro_vencimento')::date;
  parcela numeric;
  i int;
begin
  if jsonb_array_length(coalesce(p -> 'itens', '[]')) = 0 then raise exception 'Inclua pelo menos uma peça.'; end if;
  insert into public.retiradas (pessoa_id, data, abatimentos, desconto_extra, total_combinado, observacao)
  values ((p ->> 'pessoa_id')::uuid, (p ->> 'data')::date, coalesce(p -> 'abatimentos', '[]'),
          coalesce((p ->> 'desconto_extra')::numeric, 0), (p ->> 'total_combinado')::numeric, nullif(trim(p ->> 'observacao'), ''))
  returning id into rid;

  insert into public.retirada_itens (retirada_id, descricao, preco, desconto, liquido, tipo, saida_hera)
  select rid, trim(e ->> 'descricao'), (e ->> 'preco')::numeric, (e ->> 'desconto')::numeric, (e ->> 'liquido')::numeric,
         coalesce(nullif(e ->> 'tipo', ''), 'descontar'), nullif(trim(e ->> 'saida_hera'), '')
  from jsonb_array_elements(p -> 'itens') e;

  select coalesce(sum(liquido), 0) into soma from public.retirada_itens where retirada_id = rid and tipo = 'descontar';
  select coalesce(sum((e ->> 'valor')::numeric), 0) into abat from jsonb_array_elements(coalesce(p -> 'abatimentos', '[]')) e;
  total := coalesce((p ->> 'total_combinado')::numeric,
                    round(greatest(soma - abat, 0) * (1 - coalesce((p ->> 'desconto_extra')::numeric, 0)), 2));

  if n > 0 then
    if venc is null then raise exception 'Informe o vencimento da primeira parcela.'; end if;
    parcela := floor(total / n * 100) / 100;
    for i in 1..n loop
      insert into public.retirada_parcelas (retirada_id, numero, de, vencimento, valor)
      values (rid, i, n, (venc + make_interval(months => i - 1))::date,
              case when i = n then total - parcela * (n - 1) else parcela end);
    end loop;
  end if;
  return rid;
end $$;
