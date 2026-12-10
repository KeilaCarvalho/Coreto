-- Acesso das vendedoras pelo celular, sem e-mail e senha (pedido da Keila, 10/12):
-- a administração gera um link pessoal; no celular a vendedora cria um PIN de 4 números e o aparelho fica registrado.
-- Depois ela entra só com o PIN, e só naquele celular. Ela vê apenas o CRM da carteira dela e o painel com as vendas dela.

-- Perfil vendedora: só o comercial (CRM). Sai produto e estoque.
delete from public.perfil_permissoes where perfil_id = 'vendedora' and modulo_id in ('produto', 'estoque');

-- Vendas da loja inteira só para quem gerencia. A vendedora vê o total dela pelo painel.
drop policy if exists hera_dias_ver on public.hera_dias;
create policy hera_dias_ver on public.hera_dias for select using (public.tem_permissao('comercial', 'aprovar') or public.tem_permissao('financeiro', 'ver'));
drop policy if exists hera_meses_ver on public.hera_meses;
create policy hera_meses_ver on public.hera_meses for select using (public.tem_permissao('comercial', 'aprovar') or public.tem_permissao('financeiro', 'ver'));
drop policy if exists ver on public.vendas;
create policy ver on public.vendas for select using (public.tem_permissao('comercial', 'aprovar') or public.tem_permissao('financeiro', 'ver')
  or (public.tem_permissao('comercial', 'ver') and vendedora_id = public.pessoa_atual_id()));

create table if not exists public.vendedora_convites (
  id uuid primary key default gen_random_uuid(),
  pessoa_id uuid not null references public.pessoas(id) on delete cascade,
  token_hash text not null unique,
  criado_por uuid default public.pessoa_atual_id(),
  criado_em timestamptz not null default now(),
  expira_em timestamptz not null default now() + interval '3 days',
  usado_em timestamptz
);

create table if not exists public.vendedora_aparelhos (
  id uuid primary key default gen_random_uuid(),
  pessoa_id uuid not null references public.pessoas(id) on delete cascade,
  segredo_hash text not null unique,
  pin_hash text not null,
  descricao text,
  criado_em timestamptz not null default now(),
  ultimo_uso timestamptz,
  tentativas int not null default 0,
  revogado_em timestamptz
);
create index if not exists vendedora_aparelhos_pessoa on public.vendedora_aparelhos(pessoa_id);

alter table public.vendedora_convites enable row level security;
alter table public.vendedora_aparelhos enable row level security;
drop policy if exists ver on public.vendedora_convites;
create policy ver on public.vendedora_convites for select using (public.tem_permissao('configuracoes', 'editar'));
drop policy if exists ver on public.vendedora_aparelhos;
create policy ver on public.vendedora_aparelhos for select using (public.tem_permissao('configuracoes', 'editar'));

-- Administração: cria o convite (o link guarda o token; aqui só o hash) e libera o perfil vendedora.
create or replace function public.vend_convite_criar(p_pessoa uuid, p_token_hash text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.tem_permissao('configuracoes', 'editar') then raise exception 'Só a administração gera o acesso das vendedoras.'; end if;
  if not exists (select 1 from public.pessoas where id = p_pessoa and arquivado_em is null) then raise exception 'Pessoa não encontrada.'; end if;
  if exists (select 1 from public.pessoas where id = p_pessoa and perfil_id is not null and perfil_id <> 'vendedora') then
    raise exception 'Esta pessoa já tem outro perfil. O acesso pelo celular é só para vendedoras.';
  end if;
  update public.vendedora_convites set expira_em = now() where pessoa_id = p_pessoa and usado_em is null and expira_em > now();
  insert into public.vendedora_convites (pessoa_id, token_hash) values (p_pessoa, p_token_hash);
  update public.pessoas set perfil_id = 'vendedora', acesso_ativo = true, e_vendedora = true where id = p_pessoa;
end $$;
revoke all on function public.vend_convite_criar(uuid, text) from public, anon;
grant execute on function public.vend_convite_criar(uuid, text) to authenticated;

create or replace function public.vend_aparelho_revogar(p_pessoa uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.tem_permissao('configuracoes', 'editar') then raise exception 'Só a administração pode bloquear.'; end if;
  update public.vendedora_aparelhos set revogado_em = now() where pessoa_id = p_pessoa and revogado_em is null;
  update public.vendedora_convites set expira_em = now() where pessoa_id = p_pessoa and usado_em is null and expira_em > now();
end $$;
revoke all on function public.vend_aparelho_revogar(uuid) from public, anon;
grant execute on function public.vend_aparelho_revogar(uuid) to authenticated;

-- Usadas só pela função de login (service role). Ninguém logado consegue chamar.
create or replace function public.vend_ativar(p_token_hash text, p_segredo_hash text, p_pin text, p_descricao text)
returns table (pessoa_id uuid, usuario_id uuid, nome text) language plpgsql security definer set search_path = public, extensions as $$
declare c public.vendedora_convites; p public.pessoas;
begin
  if p_pin !~ '^\d{4}$' then raise exception 'pin'; end if;
  select * into c from public.vendedora_convites where token_hash = p_token_hash for update;
  if not found or c.usado_em is not null or c.expira_em < now() then raise exception 'convite'; end if;
  select * into p from public.pessoas where id = c.pessoa_id and arquivado_em is null;
  if not found or not p.acesso_ativo or p.perfil_id <> 'vendedora' then raise exception 'convite'; end if;
  update public.vendedora_convites set usado_em = now() where id = c.id;
  update public.vendedora_aparelhos set revogado_em = now() where vendedora_aparelhos.pessoa_id = p.id and revogado_em is null;
  insert into public.vendedora_aparelhos (pessoa_id, segredo_hash, pin_hash, descricao)
  values (p.id, p_segredo_hash, crypt(p_pin, gen_salt('bf', 8)), left(p_descricao, 200));
  return query select p.id, p.usuario_id, p.nome;
end $$;

create or replace function public.vend_entrar(p_segredo_hash text, p_pin text)
returns table (pessoa_id uuid, usuario_id uuid, resultado text) language plpgsql security definer set search_path = public, extensions as $$
declare a public.vendedora_aparelhos; p public.pessoas;
begin
  select * into a from public.vendedora_aparelhos where segredo_hash = p_segredo_hash for update;
  if not found or a.revogado_em is not null then return query select null::uuid, null::uuid, 'aparelho'; return; end if;
  select * into p from public.pessoas where id = a.pessoa_id and arquivado_em is null;
  if not found or not p.acesso_ativo or p.perfil_id <> 'vendedora' then return query select null::uuid, null::uuid, 'bloqueado'; return; end if;
  if a.pin_hash <> crypt(coalesce(p_pin, ''), a.pin_hash) then
    update public.vendedora_aparelhos set tentativas = tentativas + 1,
      revogado_em = case when tentativas + 1 >= 5 then now() end where id = a.id;
    return query select null::uuid, null::uuid, case when a.tentativas + 1 >= 5 then 'bloqueado' else 'pin:' || (5 - a.tentativas - 1) end;
    return;
  end if;
  update public.vendedora_aparelhos set tentativas = 0, ultimo_uso = now() where id = a.id;
  return query select p.id, p.usuario_id, 'ok';
end $$;

create or replace function public.vend_vincular_usuario(p_pessoa uuid, p_usuario uuid)
returns void language sql security definer set search_path = public as $$
  update public.pessoas set usuario_id = p_usuario where id = p_pessoa and usuario_id is null;
$$;

revoke all on function public.vend_ativar(text, text, text, text) from public, anon, authenticated;
revoke all on function public.vend_entrar(text, text) from public, anon, authenticated;
revoke all on function public.vend_vincular_usuario(uuid, uuid) from public, anon, authenticated;
grant execute on function public.vend_ativar(text, text, text, text) to service_role;
grant execute on function public.vend_entrar(text, text) to service_role;
grant execute on function public.vend_vincular_usuario(uuid, uuid) to service_role;

-- Login criado pela função das vendedoras (marcado no app_metadata, que só o servidor define) não cria pessoa nova:
-- a função liga o login à vendedora certa logo depois.
create or replace function public.vincular_novo_usuario()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  existente uuid;
  tem_admin boolean;
begin
  if coalesce(new.raw_app_meta_data ->> 'acesso', '') = 'vendedora' then
    return new;
  end if;
  select id into existente from public.pessoas
   where email = lower(new.email) and usuario_id is null and arquivado_em is null
   limit 1;
  if existente is not null then
    update public.pessoas set usuario_id = new.id where id = existente;
    return new;
  end if;

  select exists (select 1 from public.pessoas where perfil_id = 'admin' and acesso_ativo and arquivado_em is null)
    into tem_admin;

  insert into public.pessoas (nome, email, usuario_id, perfil_id, acesso_ativo, e_funcionaria)
  values (
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), nullif(new.raw_user_meta_data ->> 'name', ''), split_part(new.email, '@', 1)),
    lower(new.email), new.id,
    case when tem_admin then null else 'admin' end,
    not tem_admin,
    true);
  return new;
end $$;

-- Frase do dia
create table if not exists public.frases_dia (
  id serial primary key,
  texto text not null
);
alter table public.frases_dia enable row level security;
drop policy if exists ver on public.frases_dia;
create policy ver on public.frases_dia for select using (auth.uid() is not null);

insert into public.frases_dia (texto)
select t from unnest(array[
  'Cada cliente que entra é uma história nova. Seja a melhor parte do dia dela.',
  'Venda boa é aquela em que a cliente sai feliz e volta com uma amiga.',
  'Hoje é dia de fazer alguém se sentir linda.',
  'Um atendimento atencioso vale mais que qualquer liquidação.',
  'Constância vence talento: um passo por dia, todos os dias.',
  'Quem lembra do nome da cliente nunca é esquecida por ela.',
  'Uma mensagem no momento certo pode virar a venda da semana.',
  'Você não vende roupa: você entrega confiança.',
  'O "não" de hoje pode ser o "sim" de amanhã. Mantenha o contato.',
  'Sorriso no rosto e carinho no atendimento abrem qualquer porta.',
  'Meta não é peso, é direção. Vamos juntas.',
  'Cada peça tem a cliente certa. Seu trabalho é apresentar as duas.',
  'Grandes resultados nascem de pequenos cuidados.',
  'Conheça sua cliente e ela vai confiar no seu olhar.',
  'O dia começa com a primeira cliente bem atendida.',
  'Seu entusiasmo é contagiante: espalhe por aí.',
  'Lembrar do aniversário é mostrar que ela importa.',
  'Pós-venda é o começo da próxima venda.',
  'A vitrine chama, mas é você quem encanta.',
  'Faça hoje o atendimento que você gostaria de receber.',
  'Detalhe por detalhe, o resultado aparece.',
  'Cliente bem cuidada é cliente que volta.',
  'Acredite no seu potencial: ele é maior do que você imagina.',
  'Persistência transforma "talvez" em "vou levar".',
  'Hoje é um ótimo dia para bater recorde.',
  'Escute mais do que fala: a cliente mostra o caminho.',
  'O melhor provador é a sua sinceridade.',
  'Pequenas vitórias todos os dias viram uma grande conquista no fim do mês.',
  'Quem planta atenção colhe fidelidade.',
  'Você é a cara da Coreto para cada cliente que chega.',
  'Comece pelo que está na sua mão: chame uma cliente agora.',
  'Energia boa atrai venda boa.',
  'O segredo não é vender mais para uma, é encantar cada uma.',
  'Organização hoje é tranquilidade amanhã.',
  'Cada mensagem enviada é uma semente. Algumas brotam no mesmo dia.',
  'Seja a vendedora que a cliente pede pelo nome.',
  'Dia parado é dia de chamar a carteira.',
  'Coragem para oferecer, delicadeza para ouvir.',
  'Uma cliente satisfeita vale por dez anúncios.',
  'O seu cuidado faz a diferença que nenhuma etiqueta mostra.',
  'Não espere a cliente lembrar de você: lembre dela primeiro.',
  'O resultado do mês se constrói em cada dia.',
  'Foco, carinho e constância: a receita da semana.',
  'Quando você acredita na peça, a cliente acredita também.',
  'Hoje alguém vai sair daqui se sentindo especial graças a você.',
  'Recomeçar faz parte. Cada dia é uma nova chance.',
  'Seu atendimento é a melhor coleção da loja.',
  'Comemore cada venda: todas contam.',
  'Quem se dedica com o coração colhe resultados que duram.',
  'A cliente lembra de como você a fez se sentir.',
  'Uma boa conversa vende mais que um bom desconto.',
  'Siga em frente: o mês ainda tem muitas oportunidades.',
  'Pense em três clientes que adorariam a novidade e mande para elas.',
  'Seu talento é transformar uma visita em uma experiência.',
  'O sucesso é a soma de atendimentos bem feitos.',
  'Hoje vale a pena dar o seu melhor. Amanhã também.',
  'Clientes fiéis nascem de vendedoras atenciosas.',
  'Você está construindo a sua carteira, uma cliente por vez.',
  'Brilhe no atendimento e as vendas acompanham.',
  'O impossível só dura até alguém fazer. Por que não você?'
]) as t
where not exists (select 1 from public.frases_dia);

-- Painel da vendedora: o que ela vendeu (relatório diário do sistema de vendas, por vendedora) e a frase do dia.
create or replace function public.vendedora_painel(p_pessoa uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  eu uuid := public.pessoa_atual_id();
  alvo uuid := coalesce(p_pessoa, eu);
  p public.pessoas;
  chave text;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  ini date := date_trunc('month', hoje)::date;
  ini_ant date := (date_trunc('month', hoje) - interval '1 month')::date;
  dia_ant date := least((ini_ant + (hoje - ini))::date, (ini - 1));
  r jsonb;
  frase text;
begin
  if alvo is distinct from eu and not public.tem_permissao('comercial', 'aprovar') then raise exception 'Sem permissão.'; end if;
  select * into p from public.pessoas where id = alvo;
  if not found then return null; end if;
  chave := left(upper(trim(coalesce(p.nome_vendas, p.nome))), 15);

  with dias as (
    select d.data, sum((v->>'y')::numeric) valor
      from public.hera_dias d, jsonb_array_elements(case when jsonb_typeof(d.vendedoras) = 'array' then d.vendedoras else '[]' end) v
     where d.data >= ini_ant and upper(trim(v->>'x')) = chave
     group by d.data)
  select jsonb_build_object(
    'nome', split_part(coalesce(p.apelido, p.nome), ' ', 1),
    'tem_nome_vendas', p.nome_vendas is not null,
    'hoje', coalesce((select valor from dias where data = hoje), 0),
    'ontem', coalesce((select valor from dias where data = hoje - 1), 0),
    'mes', coalesce((select sum(valor) from dias where data >= ini), 0),
    'mes_ant_ate_hoje', coalesce((select sum(valor) from dias where data between ini_ant and dia_ant), 0),
    'mes_ant', coalesce((select sum(valor) from dias where data >= ini_ant and data < ini), 0),
    'dias_venda', (select count(*) from dias where data >= ini and valor > 0),
    'melhor_dia', (select jsonb_build_object('data', data, 'valor', valor) from dias where data >= ini order by valor desc limit 1),
    'semana', (select coalesce(jsonb_agg(jsonb_build_object('data', g::date, 'valor', coalesce(d.valor, 0)) order by g), '[]')
                 from generate_series(hoje - 6, hoje, interval '1 day') g left join dias d on d.data = g::date),
    'atualizado', (select max(atualizado_em) from public.hera_dias where data = hoje)
  ) into r;

  select texto into frase from public.frases_dia order by id
   offset ((hoje - date '2026-01-01') % greatest((select count(*) from public.frases_dia), 1)) limit 1;
  return r || jsonb_build_object('frase', frase);
end $$;
revoke all on function public.vendedora_painel(uuid) from public, anon;
grant execute on function public.vendedora_painel(uuid) to authenticated;
