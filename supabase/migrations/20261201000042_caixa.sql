-- Caixa da loja (sem nota fiscal por enquanto): abertura e fechamento, vendas com trocas,
-- formas de pagamento por máquina e baixa automática do estoque da Loja.

-- Sessão de caixa (um caixa aberto por vez).
create table if not exists public.caixa_sessoes (
  id            bigint generated always as identity primary key,
  aberto_em     timestamptz not null default now(),
  aberto_por    uuid references public.pessoas(id),
  fundo_troco   numeric(12,2) not null default 0,
  fechado_em    timestamptz,
  fechado_por   uuid references public.pessoas(id),
  dinheiro_contado numeric(12,2),
  observacao    text
);
create unique index if not exists caixa_um_aberto on public.caixa_sessoes ((true)) where fechado_em is null;

-- Sangria (tira dinheiro da gaveta) e suprimento (coloca).
create table if not exists public.caixa_movimentos (
  id         bigint generated always as identity primary key,
  sessao_id  bigint not null references public.caixa_sessoes(id),
  tipo       text not null check (tipo in ('sangria', 'suprimento')),
  valor      numeric(12,2) not null check (valor > 0),
  motivo     text,
  feito_por  uuid references public.pessoas(id),
  feito_em   timestamptz not null default now()
);

create table if not exists public.vendas (
  id            bigint generated always as identity primary key,
  numero        int generated always as identity (start with 1001) unique,
  sessao_id     bigint not null references public.caixa_sessoes(id),
  feita_em      timestamptz not null default now(),
  vendedora_id  uuid references public.pessoas(id),
  cliente_id    uuid references public.clientes(id),
  cliente_nome  text,
  pecas         int not null default 0,
  bruto         numeric(12,2) not null default 0,   -- soma das peças vendidas
  trocas        numeric(12,2) not null default 0,   -- crédito das peças devolvidas
  desconto      numeric(12,2) not null default 0,
  total         numeric(12,2) not null default 0,   -- bruto − trocas − desconto (o que o cliente paga)
  troco         numeric(12,2) not null default 0,
  situacao      text not null default 'concluida' check (situacao in ('concluida', 'cancelada')),
  cancelada_em  timestamptz,
  cancelada_por uuid references public.pessoas(id),
  motivo_cancelamento text,
  observacao    text,
  registrada_por uuid references public.pessoas(id)
);
create index if not exists vendas_sessao on public.vendas (sessao_id);
create index if not exists vendas_data on public.vendas (feita_em desc);
create index if not exists vendas_cliente on public.vendas (cliente_id);

create table if not exists public.venda_itens (
  id           bigint generated always as identity primary key,
  venda_id     bigint not null references public.vendas(id),
  tipo         text not null default 'venda' check (tipo in ('venda', 'troca')),
  variante_id  uuid not null references public.variantes(id),
  descricao    text not null,
  quantidade   int not null check (quantidade > 0),
  preco        numeric(12,2) not null,
  total        numeric(12,2) not null
);
create index if not exists venda_itens_venda on public.venda_itens (venda_id);

create table if not exists public.venda_pagamentos (
  id        bigint generated always as identity primary key,
  venda_id  bigint not null references public.vendas(id),
  forma     text not null check (forma in ('pix', 'dinheiro', 'debito', 'credito', 'link', 'pix_parcelado', 'boleto', 'voucher')),
  maquina   text check (maquina in ('pagseguro', 'getnet', 'valori', 'pagarme')),
  parcelas  int not null default 1 check (parcelas between 1 and 18),
  valor     numeric(12,2) not null check (valor > 0)
);
create index if not exists venda_pagamentos_venda on public.venda_pagamentos (venda_id);

alter table public.caixa_sessoes enable row level security;
alter table public.caixa_movimentos enable row level security;
alter table public.vendas enable row level security;
alter table public.venda_itens enable row level security;
alter table public.venda_pagamentos enable row level security;
do $$ declare t text; begin
  foreach t in array array['caixa_sessoes','caixa_movimentos','vendas','venda_itens','venda_pagamentos'] loop
    execute format('drop policy if exists ver on public.%I', t);
    execute format('create policy ver on public.%I for select to authenticated using (public.tem_permissao(''comercial'', ''ver''))', t);
  end loop;
end $$;

-- Enquanto o PDV do Hera for o oficial, o saldo da Loja segue o Hera. Quando o caixa daqui assumir,
-- desligue (update hera_sessao set estoque_loja_hera = false) e o robô para de mexer no saldo.
alter table public.hera_sessao add column if not exists estoque_loja_hera boolean not null default true;

-- ---------------------------------------------------------------------
-- Abrir, movimentar e fechar o caixa
-- ---------------------------------------------------------------------
create or replace function public.caixa_abrir(p_fundo numeric)
returns bigint language plpgsql security definer set search_path = public as $$
declare novo bigint;
begin
  if not public.tem_permissao('comercial', 'criar') then raise exception 'Seu perfil não pode abrir o caixa.'; end if;
  if exists (select 1 from public.caixa_sessoes where fechado_em is null) then raise exception 'O caixa já está aberto.'; end if;
  insert into public.caixa_sessoes (aberto_por, fundo_troco) values (public.pessoa_atual_id(), greatest(coalesce(p_fundo, 0), 0)) returning id into novo;
  return novo;
end $$;

create or replace function public.caixa_movimentar(p_tipo text, p_valor numeric, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
declare s bigint;
begin
  if not public.tem_permissao('comercial', 'criar') then raise exception 'Seu perfil não pode mexer no caixa.'; end if;
  select id into s from public.caixa_sessoes where fechado_em is null;
  if s is null then raise exception 'Abra o caixa primeiro.'; end if;
  if coalesce(p_valor, 0) <= 0 then raise exception 'Informe o valor.'; end if;
  insert into public.caixa_movimentos (sessao_id, tipo, valor, motivo, feito_por) values (s, p_tipo, round(p_valor, 2), nullif(trim(p_motivo), ''), public.pessoa_atual_id());
end $$;

-- Dinheiro que deveria estar na gaveta.
create or replace function public.caixa_dinheiro_esperado(p_sessao bigint)
returns numeric language sql stable security definer set search_path = public as $$
  select s.fundo_troco
    + coalesce((select sum(p.valor) from public.venda_pagamentos p join public.vendas v on v.id = p.venda_id
                where v.sessao_id = s.id and v.situacao = 'concluida' and p.forma = 'dinheiro'), 0)
    - coalesce((select sum(v.troco) from public.vendas v where v.sessao_id = s.id and v.situacao = 'concluida'), 0)
    + coalesce((select sum(case when m.tipo = 'suprimento' then m.valor else -m.valor end) from public.caixa_movimentos m where m.sessao_id = s.id), 0)
  from public.caixa_sessoes s where s.id = p_sessao and public.tem_permissao('comercial', 'ver');
$$;

create or replace function public.caixa_fechar(p_contado numeric, p_observacao text)
returns void language plpgsql security definer set search_path = public as $$
declare s bigint;
begin
  if not public.tem_permissao('comercial', 'criar') then raise exception 'Seu perfil não pode fechar o caixa.'; end if;
  select id into s from public.caixa_sessoes where fechado_em is null;
  if s is null then raise exception 'O caixa já está fechado.'; end if;
  update public.caixa_sessoes set fechado_em = now(), fechado_por = public.pessoa_atual_id(),
    dinheiro_contado = round(coalesce(p_contado, 0), 2), observacao = nullif(trim(p_observacao), '') where id = s;
end $$;

-- ---------------------------------------------------------------------
-- Registrar a venda (tudo numa transação: venda, itens, pagamentos e estoque)
-- p: { vendedora_id, cliente_id, cliente_nome, desconto, observacao, forcar,
--      itens: [{variante_id, quantidade, preco, tipo:'venda'|'troca'}],
--      pagamentos: [{forma, maquina, parcelas, valor}] }
-- ---------------------------------------------------------------------
create or replace function public.caixa_registrar_venda(p jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s bigint; loja uuid; venda bigint; num int; it jsonb; pg jsonb;
  v_bruto numeric := 0; v_trocas numeric := 0; v_pecas int := 0; v_desc numeric; v_total numeric; v_pago numeric := 0; v_dinheiro numeric := 0; v_troco numeric;
  q int; preco numeric; descr text; disponivel int; quem uuid := public.pessoa_atual_id();
begin
  if not public.tem_permissao('comercial', 'criar') then raise exception 'Seu perfil não pode registrar vendas.'; end if;
  select id into s from public.caixa_sessoes where fechado_em is null;
  if s is null then raise exception 'Abra o caixa antes de vender.'; end if;
  loja := (select id from public.locais_estoque where tipo = 'loja' and arquivado_em is null order by criado_em limit 1);
  if loja is null then raise exception 'Falta o local de estoque Loja.'; end if;
  if nullif(p->>'vendedora_id', '') is null then raise exception 'Escolha a vendedora.'; end if;
  if jsonb_array_length(coalesce(p->'itens', '[]')) = 0 then raise exception 'Adicione pelo menos uma peça.'; end if;

  for it in select * from jsonb_array_elements(p->'itens') loop
    q := (it->>'quantidade')::int; preco := round((it->>'preco')::numeric, 2);
    if q is null or q <= 0 or preco is null or preco < 0 then raise exception 'Peça com quantidade ou preço inválido.'; end if;
    if it->>'tipo' = 'troca' then v_trocas := v_trocas + q * preco; else v_bruto := v_bruto + q * preco; v_pecas := v_pecas + q; end if;
  end loop;
  v_desc := round(greatest(coalesce((p->>'desconto')::numeric, 0), 0), 2);
  v_total := round(v_bruto - v_trocas - v_desc, 2);
  if v_total < 0 then raise exception 'A troca vale mais que as peças novas (sobra de R$ %). Use um Voucher Coreto para o crédito.', to_char(-v_total, 'FM999G990D00'); end if;

  for pg in select * from jsonb_array_elements(coalesce(p->'pagamentos', '[]')) loop
    if coalesce((pg->>'valor')::numeric, 0) <= 0 then continue; end if;
    v_pago := v_pago + round((pg->>'valor')::numeric, 2);
    if pg->>'forma' = 'dinheiro' then v_dinheiro := v_dinheiro + round((pg->>'valor')::numeric, 2); end if;
  end loop;
  if v_pago < v_total then raise exception 'Faltam R$ % para fechar o pagamento.', to_char(v_total - v_pago, 'FM999G990D00'); end if;
  v_troco := round(v_pago - v_total, 2);
  if v_troco > 0 and v_troco > v_dinheiro then raise exception 'O pagamento passou do total em R$ %. Só dá troco do que foi pago em dinheiro.', to_char(v_troco, 'FM999G990D00'); end if;

  insert into public.vendas (sessao_id, vendedora_id, cliente_id, cliente_nome, pecas, bruto, trocas, desconto, total, troco, observacao, registrada_por)
  values (s, (p->>'vendedora_id')::uuid, nullif(p->>'cliente_id', '')::uuid, nullif(trim(p->>'cliente_nome'), ''), v_pecas,
          round(v_bruto, 2), round(v_trocas, 2), v_desc, v_total, v_troco, nullif(trim(p->>'observacao'), ''), quem)
  returning id, numero into venda, num;

  for it in select * from jsonb_array_elements(p->'itens') loop
    q := (it->>'quantidade')::int; preco := round((it->>'preco')::numeric, 2);
    select pr.referencia || ' ' || pr.nome || ' · ' || coalesce(c.nome, '') || ' · ' || va.tamanho into descr
      from public.variantes va join public.produtos pr on pr.id = va.produto_id left join public.cores c on c.id = va.cor_id
     where va.id = (it->>'variante_id')::uuid;
    if descr is null then raise exception 'Peça não encontrada.'; end if;
    insert into public.venda_itens (venda_id, tipo, variante_id, descricao, quantidade, preco, total)
    values (venda, coalesce(nullif(it->>'tipo', ''), 'venda'), (it->>'variante_id')::uuid, descr, q, preco, q * preco);

    if it->>'tipo' = 'troca' then
      insert into public.movimentacoes_estoque (tipo, variante_id, quantidade, local_destino_id, documento_tipo, documento_id, observacao)
      values ('troca', (it->>'variante_id')::uuid, q, loja, 'venda', num::text, 'Troca no caixa');
    else
      select coalesce(sum(case when local_destino_id = loja then quantidade else -quantidade end), 0) into disponivel
        from public.movimentacoes_estoque where variante_id = (it->>'variante_id')::uuid and (local_destino_id = loja or local_origem_id = loja);
      if disponivel < q then
        if coalesce((p->>'forcar')::boolean, false) then
          insert into public.movimentacoes_estoque (tipo, variante_id, quantidade, local_destino_id, documento_tipo, documento_id, observacao)
          values ('ajuste_entrada', (it->>'variante_id')::uuid, q - disponivel, loja, 'venda', num::text, 'Peça vendida no caixa sem saldo no sistema');
        else
          raise exception 'SEM_SALDO: % (tem % na Loja)', descr, disponivel;
        end if;
      end if;
      insert into public.movimentacoes_estoque (tipo, variante_id, quantidade, local_origem_id, documento_tipo, documento_id, observacao)
      values ('venda', (it->>'variante_id')::uuid, q, loja, 'venda', num::text, 'Venda no caixa');
    end if;
  end loop;

  for pg in select * from jsonb_array_elements(coalesce(p->'pagamentos', '[]')) loop
    if coalesce((pg->>'valor')::numeric, 0) <= 0 then continue; end if;
    insert into public.venda_pagamentos (venda_id, forma, maquina, parcelas, valor)
    values (venda, pg->>'forma', nullif(pg->>'maquina', ''), greatest(coalesce((pg->>'parcelas')::int, 1), 1), round((pg->>'valor')::numeric, 2));
  end loop;

  -- cliente: última compra
  if nullif(p->>'cliente_id', '') is not null then
    update public.clientes set ultima_compra = greatest(coalesce(ultima_compra, current_date), current_date) where id = (p->>'cliente_id')::uuid;
  end if;
  return jsonb_build_object('id', venda, 'numero', num, 'total', v_total, 'troco', v_troco);
end $$;

-- Cancelar: devolve o estoque (estorno) e marca a venda. Só quem aprova no Comercial.
create or replace function public.caixa_cancelar_venda(p_venda bigint, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
declare m record; num int;
begin
  if not public.tem_permissao('comercial', 'aprovar') then raise exception 'Só a gestão pode cancelar uma venda.'; end if;
  if coalesce(trim(p_motivo), '') = '' then raise exception 'Informe o motivo do cancelamento.'; end if;
  select numero into num from public.vendas where id = p_venda and situacao = 'concluida' for update;
  if num is null then raise exception 'Venda não encontrada ou já cancelada.'; end if;
  for m in select * from public.movimentacoes_estoque me where me.documento_tipo = 'venda' and me.documento_id = num::text and me.tipo <> 'estorno'
             and not exists (select 1 from public.movimentacoes_estoque e where e.estorno_de = me.id) order by id desc loop
    insert into public.movimentacoes_estoque (tipo, variante_id, quantidade, local_origem_id, local_destino_id, documento_tipo, documento_id, estorno_de, observacao)
    values ('estorno', m.variante_id, m.quantidade, m.local_destino_id, m.local_origem_id, 'venda', num::text, m.id, 'Venda cancelada: ' || trim(p_motivo));
  end loop;
  update public.vendas set situacao = 'cancelada', cancelada_em = now(), cancelada_por = public.pessoa_atual_id(), motivo_cancelamento = trim(p_motivo) where id = p_venda;
end $$;

revoke all on function public.caixa_abrir(numeric) from public, anon;
revoke all on function public.caixa_movimentar(text, numeric, text) from public, anon;
revoke all on function public.caixa_dinheiro_esperado(bigint) from public, anon;
revoke all on function public.caixa_fechar(numeric, text) from public, anon;
revoke all on function public.caixa_registrar_venda(jsonb) from public, anon;
revoke all on function public.caixa_cancelar_venda(bigint, text) from public, anon;
grant execute on function public.caixa_abrir(numeric), public.caixa_movimentar(text, numeric, text), public.caixa_dinheiro_esperado(bigint),
  public.caixa_fechar(numeric, text), public.caixa_registrar_venda(jsonb), public.caixa_cancelar_venda(bigint, text) to authenticated;

-- Busca de peças para o caixa (quem vende não precisa ter acesso ao módulo Estoque).
-- Procura pelo código de barras/SKU exato, referência ou nome. Devolve as variações com o saldo da Loja.
create or replace function public.caixa_buscar(p_busca text)
returns table (produto_id uuid, referencia text, nome text, preco numeric, variante_id uuid, cor text, hex text, tamanho text, saldo int)
language sql stable security definer set search_path = public as $$
  with loja as (select id from public.locais_estoque where tipo = 'loja' and arquivado_em is null order by criado_em limit 1),
  termo as (select upper(trim(p_busca)) t),
  exato as (select va.produto_id from public.variantes va, termo where upper(va.sku) = termo.t or va.codigo_barras = trim(p_busca)),
  achados as (
    select pr.id from public.produtos pr, termo
     where pr.arquivado_em is null and length(termo.t) >= 2
       and (pr.id in (select produto_id from exato) or upper(pr.referencia) like termo.t || '%'
            or public.normalizar_nome(pr.nome) like '%' || public.normalizar_nome(p_busca) || '%')
     order by (pr.id in (select produto_id from exato)) desc, (upper(pr.referencia) = termo.t) desc, pr.nome
     limit 12
  )
  select pr.id, pr.referencia, pr.nome, coalesce(va.preco_venda, pr.preco_venda), va.id, c.nome, c.hex, va.tamanho,
         coalesce((select sum(case when m.local_destino_id = loja.id then m.quantidade else -m.quantidade end)
                     from public.movimentacoes_estoque m where m.variante_id = va.id and (m.local_destino_id = loja.id or m.local_origem_id = loja.id)), 0)::int
    from achados a join public.produtos pr on pr.id = a.id join public.variantes va on va.produto_id = pr.id and va.ativa
    left join public.cores c on c.id = va.cor_id cross join loja
   where public.tem_permissao('comercial', 'ver')
   order by pr.nome, c.nome, coalesce(array_position(array['PP','P','M','G','GG','XG','U','34','36','38','40','42','44','46'], upper(va.tamanho)), 99), va.tamanho;
$$;
revoke all on function public.caixa_buscar(text) from public, anon;
grant execute on function public.caixa_buscar(text) to authenticated;

-- Clientes para o caixa: nome, CPF ou telefone.
create or replace function public.caixa_clientes(p_busca text)
returns table (id uuid, nome text, telefone text, cpf text)
language sql stable security definer set search_path = public as $$
  select c.id, c.nome, c.telefone, c.cpf from public.clientes c
   where c.arquivado_em is null and public.tem_permissao('comercial', 'ver') and length(trim(p_busca)) >= 2
     and (public.normalizar_nome(c.nome) like '%' || public.normalizar_nome(p_busca) || '%'
          or (length(regexp_replace(p_busca, '\D', '', 'g')) >= 4 and (regexp_replace(coalesce(c.cpf, ''), '\D', '', 'g') like regexp_replace(p_busca, '\D', '', 'g') || '%'
              or regexp_replace(coalesce(c.telefone, ''), '\D', '', 'g') like '%' || regexp_replace(p_busca, '\D', '', 'g') || '%')))
   order by c.ultima_compra desc nulls last, c.nome limit 8;
$$;
revoke all on function public.caixa_clientes(text) from public, anon;
grant execute on function public.caixa_clientes(text) to authenticated;

-- Vendedoras para o caixa.
create or replace function public.caixa_vendedoras()
returns table (id uuid, nome text)
language sql stable security definer set search_path = public as $$
  select p.id, coalesce(nullif(p.apelido, ''), split_part(p.nome, ' ', 1)) from public.pessoas p
   where p.arquivado_em is null and p.e_vendedora and public.tem_permissao('comercial', 'ver') order by 2;
$$;
revoke all on function public.caixa_vendedoras() from public, anon;
grant execute on function public.caixa_vendedoras() to authenticated;
