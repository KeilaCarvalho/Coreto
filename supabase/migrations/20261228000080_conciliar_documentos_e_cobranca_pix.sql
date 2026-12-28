-- 1) Resumo do dia: cada documento é ligado sozinho à conta do Conta Azul (mesmo valor, data próxima e fornecedor parecido).
--    Achou → marca "Lancei" e "Conferido"; quando a conta é paga no Conta Azul → marca "Paguei" com a data.
--    Nunca desmarca o que a Keila marcou. "Anexei" continua manual (a API do Conta Azul não diz se a nota está anexada).
-- 2) Cobrança do Pix parcelado: o robô apaga e regrava o período a cada hora; o gatilho rodava logo depois do apagar
--    e dava as tarefas como feitas. Agora só roda depois de gravar, e as tarefas fechadas por engano voltam.

alter table public.documentos_financeiros add column if not exists conta_azul_id text;
alter table public.documentos_financeiros add column if not exists vinculado_em timestamptz;
create index if not exists documentos_financeiros_conta_azul_id on public.documentos_financeiros (conta_azul_id);

create or replace function public.nome_busca(t text) returns text language sql immutable as $$
  select ' ' || regexp_replace(upper(translate(coalesce(t, ''),
    'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ', 'aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC')), '[^A-Z0-9]+', ' ', 'g') || ' ' $$;

create or replace function public.documentos_conciliar_conta_azul()
returns integer language plpgsql security definer set search_path = public as $$
declare
  d record;
  c record;
  alvo date;
  n integer := 0;
  genericas text[] := array['LTDA','EIRELI','COMERCIO','ATACADISTA','IMPORTACAO','EXPORTACAO','SERVICOS','SERVICO','BRASIL','PARCELA','FINAL','NOTA','FISCAL','BOLETO','FATURA','SISTEMA','DOS','DAS','COM','LTD','MEI','CIA','NFS'];
begin
  -- a) Documentos já ligados: acompanha o pagamento.
  update public.documentos_financeiros f
     set pago = true, pago_em = coalesce(cp.pago_em, f.pago_em), atualizado_em = now()
    from public.contas_pagar cp
   where f.conta_azul_id = cp.ca_id and cp.em_aberto <= 0.009 and cp.valor_pago > 0
     and (not f.pago or (f.pago_em is null and cp.pago_em is not null));

  -- b) Documentos ainda sem ligação: procura a conta.
  for d in
    select f.* from public.documentos_financeiros f
     where f.conta_azul_id is null and f.situacao <> 'descartado' and f.valor is not null and f.valor > 0
       and coalesce(f.vence_em, f.emitido_em) is not null
     order by coalesce(f.vence_em, f.emitido_em), f.criado_em
  loop
    alvo := coalesce(d.vence_em, d.emitido_em);
    select cp.ca_id, cp.vencimento, cp.pago_em, cp.em_aberto, cp.valor_pago into c
      from public.contas_pagar cp
     where cp.ca_id is not null
       and abs(cp.valor - d.valor) < 0.005
       and cp.vencimento between alvo - case when d.vence_em is not null then 10 else 20 end
                             and alvo + case when d.vence_em is not null then 10 else 45 end
       and not exists (select 1 from public.documentos_financeiros o where o.conta_azul_id = cp.ca_id)
       and exists (
         select 1 from regexp_split_to_table(trim(public.nome_busca(d.fornecedor)), ' ') w
          where length(w) >= 3 and w <> all (genericas)
            and position(' ' || w || ' ' in public.nome_busca(cp.fornecedor || ' ' || cp.descricao)) > 0)
     order by abs(cp.vencimento - alvo), cp.vencimento
     limit 1;
    if not found then continue; end if;

    update public.documentos_financeiros
       set conta_azul_id = c.ca_id, vinculado_em = now(),
           lancado_conta_azul = true, lancado_em = coalesce(lancado_em, now()),
           situacao = case when situacao = 'entrada' then 'conferido' else situacao end,
           pago = pago or (c.em_aberto <= 0.009 and c.valor_pago > 0),
           pago_em = coalesce(pago_em, case when c.em_aberto <= 0.009 and c.valor_pago > 0 then c.pago_em end),
           atualizado_em = now()
     where id = d.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.documentos_conciliar_conta_azul() from public, anon, authenticated;

create or replace function public.documentos_conciliar_gatilho()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.documentos_conciliar_conta_azul();
  return null;
end $$;

drop trigger if exists contas_pagar_conciliar_documentos on public.contas_pagar;
create trigger contas_pagar_conciliar_documentos after insert on public.contas_pagar
  for each statement execute function public.documentos_conciliar_gatilho();

drop trigger if exists documentos_conciliar_novos on public.documentos_financeiros;
create trigger documentos_conciliar_novos after insert on public.documentos_financeiros
  for each statement execute function public.documentos_conciliar_gatilho();

-- Cobrança do Pix parcelado: não roda mais logo depois do "apagar" do robô.
drop trigger if exists contas_receber_cobranca on public.contas_receber;
create trigger contas_receber_cobranca after insert or update on public.contas_receber
  for each statement execute function public.contas_receber_depois();

-- Reabre as cobranças que o defeito fechou e cuja parcela ainda está em aberto no Conta Azul.
update public.tarefas t set status = 'a_fazer', feita_em = null, atualizado_em = now()
 where t.origem like 'receber:%' and t.status = 'feito'
   and exists (select 1 from public.contas_receber r where r.em_aberto > 0 and t.origem like 'receber:' || r.ca_id || ':%');

select public.documentos_conciliar_conta_azul();
select public.receber_atualizar_tarefas_e_fluxo();
