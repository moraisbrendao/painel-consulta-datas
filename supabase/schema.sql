-- =====================================================================
-- PAINEL PREVENTIVO - LOGÍSTICA
-- Cole tudo no Supabase > SQL Editor > New query > Run.
-- Pode rodar de novo sempre que este arquivo mudar: as tratativas salvas
-- e a base enviada são mantidas.
-- =====================================================================

-- 1) Limpa o que sobrou do painel antigo (se ainda existir)
drop view if exists public.ultimo_retorno, public.envios cascade;
drop table if exists public.urgencias, public.usuarios_sac, public.notas, public.intelipost, public.intelipost_info,
  public.micro_status, public.responsaveis, public.retornos, public.pedidos, public.regras,
  public.entregas, public.atualizacao, public.admins cascade;
drop function if exists public.consulta_sac, public.meu_perfil, public.is_sac, public.importar_intelipost,
  public.chave_ms, public.restaurar_regras_padrao, public._carregar_regras_padrao, public.apagar_lote,
  public.enviar_retornos, public.importar_pedidos, public.substituir_entregas, public.is_admin cascade;

-- 2) Base de pedidos (vem da planilha da Intelipost; cada envio substitui a anterior)
create table if not exists public.base_pedidos (
  pedido              text primary key,
  nf                  text,
  canal               text,
  origem              text,
  transportadora      text,
  micro_status        text,
  status_intelipost   text,
  descricao           text,
  ultima_atualizacao  timestamp,
  data_expedicao      date,
  prev_original       date,
  prev_atual          date,
  prev_360            date,
  comentario_360      text,
  uf                  text,
  cidade              text,
  ocorrencia          text,
  qtd_tickets         integer,
  motivo_ticket       text,
  link_rastreio       text
);

create table if not exists public.base_info (
  id          integer primary key default 1 check (id = 1),
  arquivo     text,
  total       integer,
  enviado_por text,
  enviado_em  timestamptz not null default now()
);

-- 3) Tratativas da Logística (ficam salvas mesmo quando a base é trocada)
create table if not exists public.tratativas (
  pedido          text primary key,
  situacao        text,
  nova_data       date,
  observacao      text,
  atualizado_por  text not null default (auth.jwt() ->> 'email'),
  atualizado_em   timestamptz not null default now()
);

create or replace function public._carimbo_tratativa()
returns trigger language plpgsql as $$
begin
  new.atualizado_por := coalesce(auth.jwt() ->> 'email', new.atualizado_por);
  new.atualizado_em := now();
  return new;
end $$;
drop trigger if exists carimbo on public.tratativas;
create trigger carimbo before insert or update on public.tratativas
  for each row execute function public._carimbo_tratativa();

-- 4) Segurança: só quem tem login vê e altera. Ninguém se cadastra sozinho
--    (desligue "Allow new users to sign up" em Authentication).
alter table public.base_pedidos enable row level security;
alter table public.base_info    enable row level security;
alter table public.tratativas   enable row level security;

drop policy if exists "logados leem" on public.base_pedidos;
drop policy if exists "logados leem" on public.base_info;
drop policy if exists "logados leem" on public.tratativas;
drop policy if exists "logados alteram" on public.tratativas;
create policy "logados leem" on public.base_pedidos for select to authenticated using (true);
create policy "logados leem" on public.base_info    for select to authenticated using (true);
create policy "logados leem" on public.tratativas   for select to authenticated using (true);
create policy "logados alteram" on public.tratativas for all to authenticated using (true) with check (true);

revoke all on public.base_pedidos, public.base_info, public.tratativas from anon;
grant select on public.base_pedidos, public.base_info to authenticated;
grant select, insert, update, delete on public.tratativas to authenticated;

-- 5) Envio da planilha (em partes de até 2.000 linhas)
create or replace function public.importar_base(linhas jsonb, limpar boolean, arquivo text, total integer)
returns integer
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Faça login.'; end if;
  if public.e_sac() then raise exception 'O login do SAC só consulta.'; end if;
  if limpar then
    delete from public.base_pedidos where true;
    insert into public.base_info (id, arquivo, total, enviado_por, enviado_em)
    values (1, arquivo, total, auth.jwt() ->> 'email', now())
    on conflict (id) do update set arquivo = excluded.arquivo, total = excluded.total,
      enviado_por = excluded.enviado_por, enviado_em = excluded.enviado_em;
  end if;
  insert into public.base_pedidos
  select * from jsonb_populate_recordset(null::public.base_pedidos, linhas) r
  where r.pedido is not null and r.pedido <> ''
  on conflict (pedido) do update set
    nf = excluded.nf, canal = excluded.canal, origem = excluded.origem, transportadora = excluded.transportadora,
    micro_status = excluded.micro_status, status_intelipost = excluded.status_intelipost, descricao = excluded.descricao,
    ultima_atualizacao = excluded.ultima_atualizacao, data_expedicao = excluded.data_expedicao,
    prev_original = excluded.prev_original, prev_atual = excluded.prev_atual, prev_360 = excluded.prev_360,
    comentario_360 = excluded.comentario_360, uf = excluded.uf, cidade = excluded.cidade, ocorrencia = excluded.ocorrencia,
    qtd_tickets = excluded.qtd_tickets, motivo_ticket = excluded.motivo_ticket, link_rastreio = excluded.link_rastreio,
    data_criacao = excluded.data_criacao, data_entrega = excluded.data_entrega, range_atrasos = excluded.range_atrasos,
    dias_atraso = excluded.dias_atraso, status_prazo = excluded.status_prazo, sem_expedicao = excluded.sem_expedicao;
  return (select count(*) from public.base_pedidos);
end $$;
revoke all on function public.importar_base(jsonb, boolean, text, integer) from public, anon;
grant execute on function public.importar_base(jsonb, boolean, text, integer) to authenticated;

-- 6) Atualização em tempo real das tratativas para todos os usuários
do $$ begin
  alter publication supabase_realtime add table public.tratativas;
exception when others then null;   -- já adicionada (ou rodando fora do Supabase)
end $$;

-- 7) Arquivo da Intelipost (transactions): guarda só o número do pedido
--    dos ENTREGUES e CANCELADOS (status do transportador). Esses pedidos
--    somem do painel. Nenhum dado de cliente é enviado.
create table if not exists public.intelipost_fechados (
  pedido text primary key,
  status text
);
create table if not exists public.fechados_info (
  id           integer primary key default 1 check (id = 1),
  arquivo      text,
  total_linhas integer,
  fechados     integer,
  enviado_por  text,
  enviado_em   timestamptz not null default now()
);
alter table public.intelipost_fechados enable row level security;
alter table public.fechados_info enable row level security;
drop policy if exists "logados leem" on public.intelipost_fechados;
drop policy if exists "logados leem" on public.fechados_info;
create policy "logados leem" on public.intelipost_fechados for select to authenticated using (true);
create policy "logados leem" on public.fechados_info for select to authenticated using (true);
revoke all on public.intelipost_fechados, public.fechados_info from anon;
grant select on public.intelipost_fechados, public.fechados_info to authenticated;

-- pedidos da base que ainda estão em aberto (o painel lê daqui)
create or replace view public.base_aberta with (security_invoker = true) as
  select b.* from public.base_pedidos b
  where coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%'
    and not exists (select 1 from public.intelipost_fechados f where f.pedido = b.pedido);
revoke all on public.base_aberta from anon;
grant select on public.base_aberta to authenticated;

create or replace function public.importar_fechados(linhas jsonb, limpar boolean, arquivo text, total_linhas integer, fechados integer)
returns integer
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Faça login.'; end if;
  if public.e_sac() then raise exception 'O login do SAC só consulta.'; end if;
  if limpar then
    delete from public.intelipost_fechados where true;
    insert into public.fechados_info (id, arquivo, total_linhas, fechados, enviado_por, enviado_em)
    values (1, arquivo, total_linhas, fechados, auth.jwt() ->> 'email', now())
    on conflict (id) do update set arquivo = excluded.arquivo, total_linhas = excluded.total_linhas,
      fechados = excluded.fechados, enviado_por = excluded.enviado_por, enviado_em = excluded.enviado_em;
  end if;
  insert into public.intelipost_fechados (pedido, status)
  select r.pedido, r.status from jsonb_to_recordset(linhas) as r(pedido text, status text)
  where r.pedido is not null and r.pedido <> ''
  on conflict (pedido) do update set status = excluded.status;
  return (select count(*) from public.intelipost_fechados);
end $$;
revoke all on function public.importar_fechados(jsonb, boolean, text, integer, integer) from public, anon;
grant execute on function public.importar_fechados(jsonb, boolean, text, integer, integer) to authenticated;

-- 8) Ocorrências já cadastradas no portal (planilha enviada pela Logística todo dia).
--    Cada envio SOMA à lista (não apaga as dos dias anteriores).
create table if not exists public.ocorrencias_cadastradas (
  nf        text not null,
  serie     text not null default '',
  motivo    text,
  primeiro_envio timestamptz not null default now(),
  primary key (nf, serie)
);
create table if not exists public.ocorrencias_info (
  id          integer primary key default 1 check (id = 1),
  arquivo     text,
  linhas      integer,
  enviado_por text,
  enviado_em  timestamptz not null default now()
);
alter table public.ocorrencias_cadastradas enable row level security;
alter table public.ocorrencias_info enable row level security;
drop policy if exists "logados leem" on public.ocorrencias_cadastradas;
drop policy if exists "logados leem" on public.ocorrencias_info;
create policy "logados leem" on public.ocorrencias_cadastradas for select to authenticated using (true);
create policy "logados leem" on public.ocorrencias_info for select to authenticated using (true);
revoke all on public.ocorrencias_cadastradas, public.ocorrencias_info from anon;
grant select on public.ocorrencias_cadastradas, public.ocorrencias_info to authenticated;

create or replace function public.importar_ocorrencias(linhas jsonb, arquivo text, primeiro boolean, total integer)
returns integer
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Faça login.'; end if;
  if public.e_sac() then raise exception 'O login do SAC só consulta.'; end if;
  if primeiro then
    insert into public.ocorrencias_info (id, arquivo, linhas, enviado_por, enviado_em)
    values (1, arquivo, total, auth.jwt() ->> 'email', now())
    on conflict (id) do update set arquivo = excluded.arquivo, linhas = excluded.linhas,
      enviado_por = excluded.enviado_por, enviado_em = excluded.enviado_em;
  end if;
  insert into public.ocorrencias_cadastradas (nf, serie, motivo)
  select r.nf, coalesce(r.serie, ''), r.motivo from jsonb_to_recordset(linhas) as r(nf text, serie text, motivo text)
  where r.nf is not null and r.nf <> ''
  on conflict (nf, serie) do update set motivo = coalesce(excluded.motivo, public.ocorrencias_cadastradas.motivo);
  return (select count(*) from public.ocorrencias_cadastradas);
end $$;
revoke all on function public.importar_ocorrencias(jsonb, text, boolean, integer) from public, anon;
grant execute on function public.importar_ocorrencias(jsonb, text, boolean, integer) to authenticated;

-- 9) SAC: quem estiver na lista abaixo entra no painel vendo SÓ a "Consulta SAC"
--    (NF, pedido, canal, transportadora, micro status, data prometida, nova data,
--    observação da Logística e rastreio). A lista é preenchida pelo próprio painel,
--    na página Consulta SAC (quadro "Logins do SAC").
create table if not exists public.logins_sac (
  email        text primary key,
  incluido_por text,
  incluido_em  timestamptz not null default now()
);
alter table public.logins_sac enable row level security;
revoke all on public.logins_sac from anon;

create or replace function public.e_sac()
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.logins_sac where email = lower(auth.jwt() ->> 'email')) $$;
revoke all on function public.e_sac() from public, anon;
grant execute on function public.e_sac() to authenticated;

create or replace function public.meu_perfil_painel()
returns text language sql stable security definer set search_path = public
as $$ select case when public.e_sac() then 'sac' else 'logistica' end $$;
revoke all on function public.meu_perfil_painel() from public, anon;
grant execute on function public.meu_perfil_painel() to authenticated;

-- a Logística (quem não é SAC) cuida da lista; o SAC não lê nada direto das tabelas
drop policy if exists "logistica gerencia" on public.logins_sac;
create policy "logistica gerencia" on public.logins_sac for all to authenticated
  using ((select not public.e_sac())) with check ((select not public.e_sac()));
grant select, insert, delete on public.logins_sac to authenticated;

do $$
declare t text;
begin
  foreach t in array array['base_pedidos','base_info','tratativas','intelipost_fechados','fechados_info',
                           'ocorrencias_cadastradas','ocorrencias_info'] loop
    execute format('drop policy if exists "logados leem" on public.%I', t);
    execute format('create policy "logados leem" on public.%I for select to authenticated using ((select not public.e_sac()))', t);
  end loop;
end $$;
drop policy if exists "logados alteram" on public.tratativas;
create policy "logados alteram" on public.tratativas for all to authenticated
  using ((select not public.e_sac())) with check ((select not public.e_sac()));

-- o que o SAC vê: só pedidos em aberto e só estas colunas
create or replace function public.consultar_sac()
returns table (pedido text, nf text, canal text, transportadora text, micro_status text,
               prometido date, nova_data date, observacao text, atualizado_em timestamptz, link_rastreio text)
language sql stable security definer set search_path = public
as $$
  select b.pedido, b.nf, b.canal, b.transportadora, b.micro_status,
         coalesce(b.prev_original, b.prev_atual), t.nova_data, t.observacao, t.atualizado_em, b.link_rastreio
  from public.base_pedidos b
  left join public.tratativas t on t.pedido = b.pedido
  where auth.uid() is not null
    and not exists (select 1 from public.intelipost_fechados f where f.pedido = b.pedido)
    -- SAC vê só os vencidos, os que vencem hoje e os que vencem amanhã
    and (coalesce(b.prev_original, b.prev_atual) <= (now() at time zone 'America/Sao_Paulo')::date + 1
         or t.nova_data <= (now() at time zone 'America/Sao_Paulo')::date + 1)
  order by b.pedido
$$;
revoke all on function public.consultar_sac() from public, anon;
grant execute on function public.consultar_sac() to authenticated;

-- 10) Responsáveis: cada micro status tem um dono. Micro status sem dono aparece
--     como "Pendente de responsável". A Logística cuida disso na página Responsáveis.
create table if not exists public.pessoas_responsaveis (
  id    bigint generated always as identity primary key,
  nome  text not null unique,
  area  text
);
create table if not exists public.responsavel_por_ms (
  micro_status   text primary key,   -- nome do micro status em maiúsculas, sem acento
  responsavel_id bigint references public.pessoas_responsaveis(id) on delete cascade,
  atualizado_por text,
  atualizado_em  timestamptz not null default now()
);
alter table public.pessoas_responsaveis enable row level security;
alter table public.responsavel_por_ms enable row level security;
revoke all on public.pessoas_responsaveis, public.responsavel_por_ms from anon;
grant select, insert, update, delete on public.pessoas_responsaveis, public.responsavel_por_ms to authenticated;
drop policy if exists "logistica cuida" on public.pessoas_responsaveis;
drop policy if exists "logistica cuida" on public.responsavel_por_ms;
create policy "logistica cuida" on public.pessoas_responsaveis for all to authenticated
  using ((select not public.e_sac())) with check ((select not public.e_sac()));
create policy "logistica cuida" on public.responsavel_por_ms for all to authenticated
  using ((select not public.e_sac())) with check ((select not public.e_sac()));

create or replace function public._carimbo_responsavel()
returns trigger language plpgsql as $$
begin
  new.atualizado_por := coalesce(auth.jwt() ->> 'email', new.atualizado_por);
  new.atualizado_em := now();
  return new;
end $$;
drop trigger if exists carimbo on public.responsavel_por_ms;
create trigger carimbo before insert or update on public.responsavel_por_ms
  for each row execute function public._carimbo_responsavel();

-- 11) Fila do robô do portal de ocorrências (ccp.360multi.com).
--     O painel grava aqui os grupos pendentes; o robô (GitHub Actions) pega o pedido,
--     importa no portal e grava o resultado. Só a Logística (e o login do robô) mexe.
create table if not exists public.fila_portal (
  id            bigint generated always as identity primary key,
  criado_em     timestamptz not null default now(),
  criado_por    text,
  teste         boolean not null default false,   -- true = faz tudo menos "Enviar Notas"
  status        text not null default 'pendente', -- pendente | processando | feito | erro
  grupos        jsonb not null,                   -- [{ms, motivo, transportadora, posicao, notas:[{nf,serie}]}]
  resultado     jsonb,
  iniciado_em   timestamptz,
  terminado_em  timestamptz
);
alter table public.fila_portal enable row level security;
revoke all on public.fila_portal from anon;
grant select, insert, update on public.fila_portal to authenticated;
drop policy if exists "logistica cuida" on public.fila_portal;
create policy "logistica cuida" on public.fila_portal for all to authenticated
  using ((select not public.e_sac())) with check ((select not public.e_sac()));

create or replace function public._carimbo_fila()
returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then new.criado_por := coalesce(auth.jwt() ->> 'email', new.criado_por); end if;
  return new;
end $$;
drop trigger if exists carimbo on public.fila_portal;
create trigger carimbo before insert on public.fila_portal
  for each row execute function public._carimbo_fila();

-- o robô pega o pedido mais antigo da fila (um de cada vez)
create or replace function public.pegar_fila_portal()
returns setof public.fila_portal
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  -- pedido travado há mais de 1 hora volta como erro (o robô caiu no meio)
  update public.fila_portal set status = 'erro', terminado_em = now(),
    resultado = coalesce(resultado, '[]'::jsonb) || '[{"status":"erro","msg":"O robô parou no meio. Confira no portal antes de mandar de novo."}]'::jsonb
  where status = 'processando' and iniciado_em < now() - interval '1 hour';
  return query
  update public.fila_portal f set status = 'processando', iniciado_em = now()
  where f.id = (select id from public.fila_portal where status = 'pendente' order by id limit 1 for update skip locked)
  returning f.*;
end $$;
revoke all on function public.pegar_fila_portal() from public, anon;
grant execute on function public.pegar_fila_portal() to authenticated;

-- 12) Tickets abertos (planilha "detalhamento_tickets360", aba Tickets).
--     Guarda só nota, fila, tipo, motivo e nº do ticket. Cada envio substitui o anterior.
--     Nota que não está aqui = "Sem ticket".
create table if not exists public.tickets_abertos (
  nf         text primary key,   -- "Nota ticket" (número-série)
  fila       text,
  tipo       text,
  motivo     text,
  id_ticket  text,
  criado_em  timestamptz,
  qtd        integer not null default 1
);
create table if not exists public.tickets_info (
  id          integer primary key default 1 check (id = 1),
  arquivo     text,
  linhas      integer,
  enviado_por text,
  enviado_em  timestamptz not null default now()
);
alter table public.tickets_abertos enable row level security;
alter table public.tickets_info enable row level security;
revoke all on public.tickets_abertos, public.tickets_info from anon;
grant select on public.tickets_abertos, public.tickets_info to authenticated;
drop policy if exists "logados leem" on public.tickets_abertos;
drop policy if exists "logados leem" on public.tickets_info;
create policy "logados leem" on public.tickets_abertos for select to authenticated using ((select not public.e_sac()));
create policy "logados leem" on public.tickets_info for select to authenticated using ((select not public.e_sac()));

create or replace function public.importar_tickets(linhas jsonb, limpar boolean, arquivo text, total integer)
returns integer
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Faça login.'; end if;
  if public.e_sac() then raise exception 'O login do SAC só consulta.'; end if;
  if limpar then
    delete from public.tickets_abertos where true;
    insert into public.tickets_info (id, arquivo, linhas, enviado_por, enviado_em)
    values (1, arquivo, total, auth.jwt() ->> 'email', now())
    on conflict (id) do update set arquivo = excluded.arquivo, linhas = excluded.linhas,
      enviado_por = excluded.enviado_por, enviado_em = excluded.enviado_em;
  end if;
  insert into public.tickets_abertos (nf, fila, tipo, motivo, id_ticket, criado_em, qtd)
  select r.nf, r.fila, r.tipo, r.motivo, r.id_ticket, r.criado_em, coalesce(r.qtd, 1)
  from jsonb_to_recordset(linhas) as r(nf text, fila text, tipo text, motivo text, id_ticket text, criado_em timestamptz, qtd integer)
  where r.nf is not null and r.nf <> ''
  on conflict (nf) do update set fila = excluded.fila, tipo = excluded.tipo, motivo = excluded.motivo,
    id_ticket = excluded.id_ticket, criado_em = excluded.criado_em, qtd = excluded.qtd;
  return (select count(*) from public.tickets_abertos);
end $$;
revoke all on function public.importar_tickets(jsonb, boolean, text, integer) from public, anon;
grant execute on function public.importar_tickets(jsonb, boolean, text, integer) to authenticated;

-- 13) Chamar o robô na hora: quando entra um pedido na fila do robô, o Supabase avisa o
--     GitHub para rodar o robô (sem esperar o agendamento de 10 minutos, que às vezes atrasa).
--     Só funciona depois de guardar o token do GitHub no cofre do Supabase (passo do README).
do $$ begin create extension if not exists pg_net; exception when others then null; end $$;
create or replace function public._chamar_robo()
returns trigger language plpgsql security definer set search_path = public
as $$
declare tk text;
begin
  begin
    select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null;
  end;
  if tk is not null then
    perform net.http_post(
      url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-portal.yml/dispatches',
      headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                    'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
      body := '{"ref":"main"}'::jsonb);
  end if;
  return new;
end $$;
drop trigger if exists chamar_robo on public.fila_portal;
create trigger chamar_robo after insert on public.fila_portal
  for each row execute function public._chamar_robo();

-- 14) Reposições (planilha "TABELA DE ACOMPANHAMENTO", aba Export, enviada na página Reposição).
--     Guarda só os tickets de reposição (e os da fila "Atribuir transportador").
--     Cada envio acrescenta/atualiza pelo número do ticket (o histórico não se perde).
--     Pré entrega = criado pelo CCP (coluna Via) e na fila "Atribuir transportador".
drop function if exists public.importar_reposicoes(jsonb, boolean);
drop table if exists public.reposicoes;
create table if not exists public.reposicoes_tk (
  ticket          text primary key,
  criado_em       timestamp,      -- hora de Brasília, como vem na planilha
  criado_por      text,
  via             text,           -- por onde foi criado (ccp, 360app)
  fila            text,
  tipo            text,
  motivo          text,
  status          text,
  transportadora  text,           -- redespacho, se houver; senão a final
  nf              text
);
alter table public.reposicoes_tk add column if not exists via text;
create table if not exists public.reposicoes_tk_info (
  id          integer primary key default 1 check (id = 1),
  arquivo     text,
  linhas      integer,
  enviado_por text,
  enviado_em  timestamptz not null default now()
);
alter table public.reposicoes_tk enable row level security;
alter table public.reposicoes_tk_info enable row level security;
revoke all on public.reposicoes_tk, public.reposicoes_tk_info from anon;
grant select on public.reposicoes_tk, public.reposicoes_tk_info to authenticated;
drop policy if exists "logados leem" on public.reposicoes_tk;
drop policy if exists "logados leem" on public.reposicoes_tk_info;
create policy "logados leem" on public.reposicoes_tk for select to authenticated using ((select not public.e_sac()));
create policy "logados leem" on public.reposicoes_tk_info for select to authenticated using ((select not public.e_sac()));

create or replace function public.importar_reposicoes_tk(linhas jsonb, primeiro boolean, arquivo text, total integer)
returns integer
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Faça login.'; end if;
  if public.e_sac() then raise exception 'O login do SAC só consulta.'; end if;
  if primeiro then
    insert into public.reposicoes_tk_info (id, arquivo, linhas, enviado_por, enviado_em)
    values (1, arquivo, total, auth.jwt() ->> 'email', now())
    on conflict (id) do update set arquivo = excluded.arquivo, linhas = excluded.linhas,
      enviado_por = excluded.enviado_por, enviado_em = excluded.enviado_em;
  end if;
  insert into public.reposicoes_tk (ticket, criado_em, criado_por, via, fila, tipo, motivo, status, transportadora, nf)
  select r.ticket, r.criado_em, r.criado_por, r.via, r.fila, r.tipo, r.motivo, r.status, r.transportadora, r.nf
  from jsonb_to_recordset(linhas) as r(ticket text, criado_em timestamp, criado_por text, via text, fila text, tipo text,
                                       motivo text, status text, transportadora text, nf text)
  where r.ticket is not null and r.ticket <> ''
  on conflict (ticket) do update set criado_em = excluded.criado_em, criado_por = excluded.criado_por, via = excluded.via,
    fila = excluded.fila, tipo = excluded.tipo, motivo = excluded.motivo, status = excluded.status,
    transportadora = excluded.transportadora, nf = excluded.nf;
  return (select count(*) from public.reposicoes_tk);
end $$;
revoke all on function public.importar_reposicoes_tk(jsonb, boolean, text, integer) from public, anon;
grant execute on function public.importar_reposicoes_tk(jsonb, boolean, text, integer) to authenticated;

-- 15) Visão Gerencial: usa a própria base ("Enviar base"). Colunas a mais da planilha e uma leitura
--     compacta de todos os pedidos da base em uma chamada só.
drop function if exists public.intelipost_compacto();
drop function if exists public.importar_intelipost(jsonb, boolean);
drop table if exists public.intelipost_pedidos;
alter table public.base_pedidos add column if not exists data_criacao  date;
alter table public.base_pedidos add column if not exists data_entrega  date;
alter table public.base_pedidos add column if not exists range_atrasos text;
alter table public.base_pedidos add column if not exists dias_atraso   integer;
alter table public.base_pedidos add column if not exists status_prazo  text;
alter table public.base_pedidos add column if not exists sem_expedicao text;

create or replace function public.base_compacta()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select case when public.e_sac() then '[]'::jsonb else coalesce(jsonb_agg(jsonb_build_array(
    pedido, nf, canal, uf, transportadora, status_intelipost, micro_status, origem, data_criacao, data_expedicao, data_entrega,
    prev_original, prev_atual, ultima_atualizacao::date, range_atrasos, dias_atraso, status_prazo, sem_expedicao)), '[]'::jsonb) end
  from public.base_pedidos;
$$;
revoke all on function public.base_compacta() from public, anon;
grant execute on function public.base_compacta() to authenticated;

-- 16) Alterar pedidos: nova previsão de entrega na Intelipost.
--     A tela grava aqui (um registro por pedido, o pedido é a chave); o robô da Intelipost
--     (GitHub Actions) pega os pendentes, altera a data (hora sempre 23:59) e grava o resultado.
create table if not exists public.fila_intelipost (
  pedido      text primary key,
  nova_data   date not null,
  status      text not null default 'pendente',   -- pendente | processando | alterado | erro
  motivo      text,                               -- quando dá erro, o porquê (aparece na tela)
  pedido_por  text,
  pedido_em   timestamptz not null default now(),
  feito_em    timestamptz,
  tentativas  integer not null default 0,
  iniciado_em timestamptz
);
alter table public.fila_intelipost add column if not exists iniciado_em timestamptz;
alter table public.fila_intelipost enable row level security;
revoke all on public.fila_intelipost from anon;
grant select, delete on public.fila_intelipost to authenticated;
drop policy if exists "logistica cuida" on public.fila_intelipost;
create policy "logistica cuida" on public.fila_intelipost for all to authenticated
  using ((select not public.e_sac())) with check ((select not public.e_sac()));

-- a tela manda a lista [{pedido, nova_data}]; pedido que já estava na fila volta para pendente com a data nova
create or replace function public.enfileirar_intelipost(linhas jsonb)
returns integer
language plpgsql security definer set search_path = public
as $$
declare n integer;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  insert into public.fila_intelipost (pedido, nova_data, status, motivo, pedido_por, pedido_em, feito_em, tentativas)
  select trim(x ->> 'pedido'), (x ->> 'nova_data')::date, 'pendente', null, auth.jwt() ->> 'email', now(), null, 0
  from jsonb_array_elements(linhas) x
  where coalesce(trim(x ->> 'pedido'), '') <> '' and x ->> 'nova_data' is not null
  on conflict (pedido) do update set nova_data = excluded.nova_data, status = 'pendente', motivo = null,
    pedido_por = excluded.pedido_por, pedido_em = excluded.pedido_em, feito_em = null, tentativas = 0;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.enfileirar_intelipost(jsonb) from public, anon;
grant execute on function public.enfileirar_intelipost(jsonb) to authenticated;

-- o robô pega até N pendentes (os mais antigos primeiro)
create or replace function public.pegar_fila_intelipost(limite integer default 100)
returns setof public.fila_intelipost
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  update public.fila_intelipost set status = 'erro', feito_em = now(),
    motivo = 'O robô parou no meio. Confira na Intelipost antes de mandar de novo.'
  where status = 'processando' and iniciado_em < now() - interval '2 hours';
  return query
  update public.fila_intelipost f set status = 'processando', tentativas = f.tentativas + 1, iniciado_em = now()
  where f.pedido in (select pedido from public.fila_intelipost where status = 'pendente'
                     order by pedido_em, pedido limit greatest(1, least(limite, 200)) for update skip locked)
  returning f.*;
end $$;
revoke all on function public.pegar_fila_intelipost(integer) from public, anon;
grant execute on function public.pegar_fila_intelipost(integer) to authenticated;

-- o robô grava o resultado de cada pedido
create or replace function public.resultado_intelipost(p text, st text, mot text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  if st not in ('alterado', 'erro', 'pendente') then raise exception 'Status inválido.'; end if;
  update public.fila_intelipost set status = st, motivo = mot, feito_em = case when st = 'pendente' then null else now() end
  where pedido = p and status = 'processando';
end $$;
revoke all on function public.resultado_intelipost(text, text, text) from public, anon;
grant execute on function public.resultado_intelipost(text, text, text) to authenticated;

-- recados do robô para a tela (ex.: senha da Intelipost recusada). Nunca guarda senha:
-- só uma "impressão" (16 letras de um sha256) para saber se a senha ainda é a mesma que falhou.
create table if not exists public.robo_estado (
  nome          text primary key,
  valor         jsonb,
  atualizado_em timestamptz not null default now()
);
alter table public.robo_estado enable row level security;
revoke all on public.robo_estado from anon;
grant select, insert, update on public.robo_estado to authenticated;
drop policy if exists "logistica cuida" on public.robo_estado;
create policy "logistica cuida" on public.robo_estado for all to authenticated
  using ((select not public.e_sac())) with check ((select not public.e_sac()));

-- 17) Troca de notas (reposição TOTAL): tickets da fila "Ajuste de dados na Intelipost" (aba Reposições do
--     detalhamento_tickets). A tela calcula o método pelo DE × PARA e a série; quem pegou cada ticket e as
--     etapas marcadas ficam à vista para todos.
create table if not exists public.troca_notas (
  ticket          text primary key,
  pedido          text,
  nf_ticket       text,
  nf_nova         text,
  serie           text,
  chave           text,
  data_emissao    date,
  transp_promob   text,
  linhas          integer,
  metodo_manual   text,                           -- quando a Logística escolhe o método na mão
  etapas          jsonb not null default '{}'::jsonb,
  responsavel     text,
  pego_em         timestamptz,
  concluido_em    timestamptz,
  na_planilha     boolean not null default true,  -- false = saiu da fila na última planilha
  atualizado_em   timestamptz not null default now(),
  atualizado_por  text
);
alter table public.troca_notas add column if not exists tipo text not null default 'TOTAL';   -- TOTAL | PARCIAL (parcial não mexe nos volumes)
alter table public.troca_notas enable row level security;
revoke all on public.troca_notas from anon;
grant select, update on public.troca_notas to authenticated;
drop policy if exists "logistica cuida" on public.troca_notas;
create policy "logistica cuida" on public.troca_notas for all to authenticated
  using ((select not public.e_sac())) with check ((select not public.e_sac()));
create table if not exists public.troca_notas_info (
  id integer primary key default 1, arquivo text, linhas integer, enviado_por text, enviado_em timestamptz default now()
);
alter table public.troca_notas_info enable row level security;
revoke all on public.troca_notas_info from anon;
grant select on public.troca_notas_info to authenticated;
drop policy if exists "logistica cuida" on public.troca_notas_info;
create policy "logistica cuida" on public.troca_notas_info for select to authenticated using ((select not public.e_sac()));

create or replace function public._carimbo_troca()
returns trigger language plpgsql as $$
begin new.atualizado_em := now(); new.atualizado_por := coalesce(auth.jwt() ->> 'email', new.atualizado_por); return new; end $$;
drop trigger if exists carimbo on public.troca_notas;
create trigger carimbo before update on public.troca_notas for each row execute function public._carimbo_troca();

-- a planilha atualiza os dados do ticket e mantém quem pegou e as etapas marcadas
create or replace function public.importar_troca_notas(itens jsonb, arquivo text)
returns integer
language plpgsql security definer set search_path = public
as $$
declare n integer;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'O login do SAC só consulta.'; end if;
  update public.troca_notas set na_planilha = false
  where ticket not in (select x ->> 'ticket' from jsonb_array_elements(itens) x);
  insert into public.troca_notas (ticket, pedido, nf_ticket, nf_nova, serie, chave, data_emissao, transp_promob, linhas, na_planilha, tipo)
  select x ->> 'ticket', x ->> 'pedido', x ->> 'nf_ticket', x ->> 'nf_nova', x ->> 'serie', x ->> 'chave',
         nullif(x ->> 'data_emissao', '')::date, x ->> 'transp_promob', coalesce((x ->> 'linhas')::integer, 1), true,
         coalesce(nullif(x ->> 'tipo', ''), 'TOTAL')
  from jsonb_array_elements(itens) x where coalesce(x ->> 'ticket', '') <> ''
  on conflict (ticket) do update set pedido = excluded.pedido, nf_ticket = excluded.nf_ticket, nf_nova = excluded.nf_nova,
    serie = excluded.serie, chave = excluded.chave, data_emissao = excluded.data_emissao, transp_promob = excluded.transp_promob,
    linhas = excluded.linhas, na_planilha = true, tipo = excluded.tipo;
  get diagnostics n = row_count;
  insert into public.troca_notas_info (id, arquivo, linhas, enviado_por, enviado_em)
  values (1, arquivo, jsonb_array_length(itens), auth.jwt() ->> 'email', now())
  on conflict (id) do update set arquivo = excluded.arquivo, linhas = excluded.linhas, enviado_por = excluded.enviado_por, enviado_em = now();
  return n;
end $$;
revoke all on function public.importar_troca_notas(jsonb, text) from public, anon;
grant execute on function public.importar_troca_notas(jsonb, text) to authenticated;

-- 18) Robô da troca de notas: a Logística pede no painel ("Testar" sem salvar ou "Fazer" de verdade) e o robô
--     da Intelipost troca transportadora/método, faz a simulação de cotação, muda a Entrega prev., edita TODOS
--     os volumes e muda o status (Macro 12 · Micro 920 · Equipe_04 Troca de notas). As etapas 1 a 5 ficam marcadas.
alter table public.troca_notas add column if not exists robo_status text;        -- pendente | processando | testado | feito | erro
alter table public.troca_notas add column if not exists robo_modo text;          -- teste | real
alter table public.troca_notas add column if not exists robo_metodo text;
alter table public.troca_notas add column if not exists robo_transp text;
alter table public.troca_notas add column if not exists robo_msg text;
alter table public.troca_notas add column if not exists robo_passos jsonb;
alter table public.troca_notas add column if not exists robo_pedido_por text;
alter table public.troca_notas add column if not exists robo_pedido_em timestamptz;
alter table public.troca_notas add column if not exists robo_iniciado_em timestamptz;
alter table public.troca_notas add column if not exists robo_feito_em timestamptz;
alter table public.troca_notas add column if not exists prazo_dias integer;
alter table public.troca_notas add column if not exists nova_data date;

alter table public.troca_notas add column if not exists robo_prazo_manual integer;   -- prazo digitado no painel: o robô pula a simulação
drop function if exists public.pedir_robo_troca(text, text, text, text);
create or replace function public.pedir_robo_troca(tk text, metodo text, transp text, modo text, prazo integer default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if prazo is not null and (prazo < 1 or prazo > 60) then raise exception 'Prazo deve ser de 1 a 60 dias úteis.'; end if;
  if auth.uid() is null or public.e_sac() then raise exception 'O login do SAC só consulta.'; end if;
  if modo not in ('teste', 'real') then raise exception 'Modo inválido.'; end if;
  if coalesce(metodo, '') = '' or coalesce(transp, '') = '' then raise exception 'Sem método de entrega para este ticket.'; end if;
  update public.troca_notas set robo_status = 'pendente', robo_modo = modo, robo_metodo = metodo, robo_transp = transp,
    robo_msg = null, robo_passos = null, robo_prazo_manual = prazo, robo_pedido_por = auth.jwt() ->> 'email', robo_pedido_em = now(), robo_feito_em = null
  where ticket = tk and coalesce(robo_status, '') <> 'processando';
  if not found then raise exception 'O robô já está com este ticket (ou o ticket não existe).'; end if;
end $$;
revoke all on function public.pedir_robo_troca(text, text, text, text, integer) from public, anon;
grant execute on function public.pedir_robo_troca(text, text, text, text, integer) to authenticated;

create or replace function public.pegar_troca(limite integer default 20)
returns setof public.troca_notas language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  update public.troca_notas set robo_status = 'erro', robo_msg = 'O robô parou no meio (mais de 2 horas). Confira na Intelipost e peça de novo.'
  where robo_status = 'processando' and robo_iniciado_em < now() - interval '2 hours';
  return query
  update public.troca_notas t set robo_status = 'processando', robo_iniciado_em = now()
  where t.ticket in (select ticket from public.troca_notas where robo_status = 'pendente' order by robo_pedido_em limit limite for update skip locked)
  returning t.*;
end $$;
revoke all on function public.pegar_troca(integer) from public, anon;
grant execute on function public.pegar_troca(integer) to authenticated;

create or replace function public.resultado_troca(tk text, st text, msg text, passos jsonb, prazo integer, nova date)
returns void language plpgsql security definer set search_path = public as $$
declare et jsonb; quem text := 'robô';
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  select etapas into et from public.troca_notas where ticket = tk;
  if st = 'feito' then   -- marca as etapas que o robô fez (1 a 5 na Intelipost, 6 e 7 no ticket do Multi360)
    for i in 1..7 loop
      if coalesce((passos ->> i::text)::boolean, false) then et := coalesce(et, '{}'::jsonb) || jsonb_build_object(i::text, jsonb_build_object('por', quem, 'em', now())); end if;
    end loop;
  end if;
  update public.troca_notas set robo_status = st, robo_msg = msg, robo_passos = passos, prazo_dias = coalesce(prazo, prazo_dias),
    nova_data = coalesce(nova, nova_data), robo_feito_em = now(), etapas = coalesce(et, etapas)
  where ticket = tk;
end $$;
revoke all on function public.resultado_troca(text, text, text, jsonb, integer, date) from public, anon;
grant execute on function public.resultado_troca(text, text, text, jsonb, integer, date) to authenticated;

-- 19) Robô da Intelipost na hora: quando alguém clica em "Fazer com o robô" / "Testar com o robô"
--     (troca de notas) ou manda datas para a fila "Alterar pedidos", o Supabase chama o GitHub
--     para rodar o robô na mesma hora. Usa o mesmo token do cofre da parte 13 (github_robo_token).
create or replace function public._chamar_robo_intelipost()
returns trigger language plpgsql security definer set search_path = public
as $$
declare tk text;
begin
  begin
    select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null;
  end;
  if tk is not null then
    perform net.http_post(
      url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-intelipost.yml/dispatches',
      headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                    'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
      body := '{"ref":"main","inputs":{"modo":"real"}}'::jsonb);   -- "real" respeita o teste/real de cada pedido
  end if;
  return null;
end $$;
drop trigger if exists chamar_robo_troca on public.troca_notas;
create trigger chamar_robo_troca after update of robo_status on public.troca_notas
  for each row when (new.robo_status = 'pendente' and old.robo_status is distinct from 'pendente')
  execute function public._chamar_robo_intelipost();
drop trigger if exists chamar_robo_datas on public.fila_intelipost;
create trigger chamar_robo_datas after insert on public.fila_intelipost
  for each statement execute function public._chamar_robo_intelipost();

-- 20) Conferência SSW: o robô lê no rastreio público do SSW (ssw.inf.br) a previsão de entrega da
--     transportadora pela NF (sem a série) + CNPJ do remetente (pela série) e grava aqui.
--     O painel mostra "SSW dd/mm" ao lado da data prometida ao cliente.
create table if not exists public.previsao_ssw (
  pedido        text primary key,
  nf            text,
  previsao      date,
  situacao      text,          -- previsao | sem previsao | entregue | fora do ssw | sem permissao
  consultado_em timestamptz not null default now()
);
alter table public.previsao_ssw enable row level security;
revoke all on public.previsao_ssw from anon;
grant select on public.previsao_ssw to authenticated;
drop policy if exists "todos leem" on public.previsao_ssw;
create policy "todos leem" on public.previsao_ssw for select to authenticated using (true);
create or replace function public.gravar_ssw(linhas jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  insert into public.previsao_ssw (pedido, nf, previsao, situacao, consultado_em)
  select r.pedido, r.nf, r.previsao, r.situacao, now()
  from jsonb_to_recordset(linhas) as r(pedido text, nf text, previsao date, situacao text)
  where coalesce(r.pedido, '') <> ''
  on conflict (pedido) do update set nf = excluded.nf, previsao = excluded.previsao, situacao = excluded.situacao, consultado_em = now();
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.gravar_ssw(jsonb) from public, anon;
grant execute on function public.gravar_ssw(jsonb) to authenticated;

-- 21) Aba Conferência SSW: a Logística importa uma lista de pedidos (modelo Intelipost) e o robô confere
--     no rastreio do SSW se já foram entregues (para atualizar a Intelipost). Cada importação substitui a lista.
create table if not exists public.conferencia_ssw (
  pedido            text primary key,
  nf                text,
  transportadora    text,
  status_intelipost text,
  situacao          text not null default 'pendente',   -- pendente | entregue | nao entregue | fora do ssw | sem permissao | sem nf
  ultimo_evento     text,
  data_evento       date,
  data_entrega      date,
  consultado_em     timestamptz,
  importado_em      timestamptz not null default now(),
  importado_por     text
);
alter table public.conferencia_ssw add column if not exists prev_cliente date;
alter table public.conferencia_ssw enable row level security;
revoke all on public.conferencia_ssw from anon;
grant select on public.conferencia_ssw to authenticated;
drop policy if exists "logistica le" on public.conferencia_ssw;
create policy "logistica le" on public.conferencia_ssw for select to authenticated using ((select not public.e_sac()));

create or replace function public.importar_conferencia(linhas jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  delete from public.conferencia_ssw where true;
  insert into public.conferencia_ssw (pedido, nf, transportadora, status_intelipost, prev_cliente, situacao, importado_por)
  select distinct on (r.pedido) r.pedido, nullif(r.nf, ''), r.transportadora, r.status_intelipost, r.prev_cliente,
         case when coalesce(r.nf, '') = '' then 'sem nf' else 'pendente' end, auth.jwt() ->> 'email'
  from jsonb_to_recordset(linhas) as r(pedido text, nf text, transportadora text, status_intelipost text, prev_cliente date)
  where coalesce(r.pedido, '') <> '';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.importar_conferencia(jsonb) from public, anon;
grant execute on function public.importar_conferencia(jsonb) to authenticated;

create or replace function public.gravar_conferencia(linhas jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  update public.conferencia_ssw c set situacao = r.situacao, ultimo_evento = r.ultimo_evento, data_evento = r.data_evento,
    data_entrega = r.data_entrega, consultado_em = now()
  from jsonb_to_recordset(linhas) as r(pedido text, situacao text, ultimo_evento text, data_evento date, data_entrega date)
  where c.pedido = r.pedido;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.gravar_conferencia(jsonb) from public, anon;
grant execute on function public.gravar_conferencia(jsonb) to authenticated;

-- ao importar, chama o robô do SSW na hora (mesmo token da parte 13)
create or replace function public._chamar_robo_conferencia()
returns trigger language plpgsql security definer set search_path = public as $$
declare tk text;
begin
  begin select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null; end;
  if tk is not null then
    perform net.http_post(
      url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-ssw.yml/dispatches',
      headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                    'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
      body := '{"ref":"main","inputs":{"modo":"conferencia"}}'::jsonb);
  end if;
  return null;
end $$;
drop trigger if exists chamar_robo_conferencia on public.conferencia_ssw;
create trigger chamar_robo_conferencia after insert on public.conferencia_ssw
  for each statement execute function public._chamar_robo_conferencia();

-- =====================================================================
-- 22) Conferência SSW: detalhe do rastreio (Jadlog, Bento Brasil, Trânsito Brasil) para a janela do painel
--     (histórico de eventos com datas, status e unidades da transportadora; nada do destinatário)
alter table public.conferencia_ssw add column if not exists detalhe jsonb;
create or replace function public.gravar_conferencia(linhas jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  update public.conferencia_ssw c set situacao = r.situacao, ultimo_evento = r.ultimo_evento, data_evento = r.data_evento,
    data_entrega = r.data_entrega, detalhe = r.detalhe, consultado_em = now()
  from jsonb_to_recordset(linhas) as r(pedido text, situacao text, ultimo_evento text, data_evento date, data_entrega date, detalhe jsonb)
  where c.pedido = r.pedido;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.gravar_conferencia(jsonb) from public, anon;
grant execute on function public.gravar_conferencia(jsonb) to authenticated;

-- =====================================================================
-- 23) Senhas de rastreio do SSW por transportadora (campo "Senha (opcional)" do SSW), cadastradas no painel
--     Usadas pelo botão "Ver no SSW" e pelo robô. Quem está logado na Logística vê; o login do SAC não.
create table if not exists public.senhas_rastreio (
  transportadora text primary key,
  senha          text not null,
  atualizado_por text,
  atualizado_em  timestamptz not null default now()
);
alter table public.senhas_rastreio enable row level security;
drop policy if exists senhas_rastreio_ler on public.senhas_rastreio;
create policy senhas_rastreio_ler on public.senhas_rastreio for select to authenticated using (not public.e_sac());
create or replace function public.salvar_senha_rastreio(p_transportadora text, p_senha text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  if coalesce(trim(p_transportadora), '') = '' then raise exception 'Informe a transportadora.'; end if;
  if coalesce(p_senha, '') = '' then delete from public.senhas_rastreio where transportadora = trim(p_transportadora); return; end if;
  insert into public.senhas_rastreio (transportadora, senha, atualizado_por, atualizado_em)
  values (trim(p_transportadora), p_senha, (select email from auth.users where id = auth.uid()), now())
  on conflict (transportadora) do update set senha = excluded.senha, atualizado_por = excluded.atualizado_por, atualizado_em = now();
end $$;
revoke all on function public.salvar_senha_rastreio(text, text) from public, anon;
grant execute on function public.salvar_senha_rastreio(text, text) to authenticated;

-- =====================================================================
-- 24) Fila Aguardando entrega (aba Alterar pedidos): a Logística sobe o relatório de tickets da fila
--     "Aguardando entrega" do Multi360; o robô lê no chat do ticket a nova NF ("NF 123-7 emitida para o pedido"),
--     confere no rastreio se foi entregue e, se foi, executa a ação "Nota entregue?" → Sim com o print do rastreio.
--     A observação de cada ticket fica guardada até a baixa (não some quando o relatório é enviado de novo).
create table if not exists public.aguardando_entrega (
  ticket          text primary key,
  tipo            text,
  tipo_reposicao  text,
  motivo          text,
  pedido          text,            -- pedido canal
  pedido_promob   text,
  nf_original     text,
  transportadora  text,            -- "Transportadora do Ticket" (todas as linhas do ticket, separadas por " / ")
  transp_promob   text,
  ticket_criado   timestamptz,
  na_planilha     boolean not null default true,
  nf_nova         text,            -- lida pelo robô no chat do ticket
  nf_emitida_em   timestamptz,
  transp_chat     text,            -- "Transportadora definida: ..." do chat
  fila_360        text,            -- fila em que o robô achou o ticket
  situacao        text not null default 'pendente',  -- pendente | sem nf nova | entregue | nao entregue | sem cte | sem rastreio | sem permissao
  fonte           text,            -- SSW | Jadlog | Bento Brasil | Trânsito Brasil
  ultimo_evento   text,
  data_evento     date,
  data_entrega    date,
  insucesso       text,            -- micro status de insucesso (vai para a aba Ocorrências)
  detalhe         jsonb,
  consultado_em   timestamptz,
  baixa_status    text,            -- feita | teste | conferir | erro
  baixa_msg       text,
  baixa_em        timestamptz,
  importado_em    timestamptz not null default now(),
  importado_por   text
);
alter table public.aguardando_entrega enable row level security;
revoke all on public.aguardando_entrega from anon;
grant select on public.aguardando_entrega to authenticated;
drop policy if exists "logistica le" on public.aguardando_entrega;
create policy "logistica le" on public.aguardando_entrega for select to authenticated using ((select not public.e_sac()));

create table if not exists public.aguardando_obs (
  ticket         text primary key,
  observacao     text not null,
  atualizado_por text,
  atualizado_em  timestamptz not null default now()
);
alter table public.aguardando_obs enable row level security;
revoke all on public.aguardando_obs from anon;
grant select on public.aguardando_obs to authenticated;
drop policy if exists "logistica le" on public.aguardando_obs;
create policy "logistica le" on public.aguardando_obs for select to authenticated using ((select not public.e_sac()));

create table if not exists public.aguardando_info (
  id integer primary key default 1, arquivo text, linhas integer, enviado_por text, enviado_em timestamptz default now()
);
alter table public.aguardando_info enable row level security;
revoke all on public.aguardando_info from anon;
grant select on public.aguardando_info to authenticated;
drop policy if exists "logistica le" on public.aguardando_info;
create policy "logistica le" on public.aguardando_info for select to authenticated using ((select not public.e_sac()));

-- o relatório atualiza os dados do ticket e mantém o que o robô já achou; ticket que saiu do relatório fica escondido
create or replace function public.importar_aguardando(itens jsonb, arquivo text)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  update public.aguardando_entrega set na_planilha = false
  where ticket not in (select x ->> 'ticket' from jsonb_array_elements(itens) x);
  insert into public.aguardando_entrega (ticket, tipo, tipo_reposicao, motivo, pedido, pedido_promob, nf_original, transportadora,
    transp_promob, ticket_criado, na_planilha, importado_por)
  select x ->> 'ticket', x ->> 'tipo', x ->> 'tipo_reposicao', x ->> 'motivo', x ->> 'pedido', x ->> 'pedido_promob', x ->> 'nf_original',
         x ->> 'transportadora', x ->> 'transp_promob', nullif(x ->> 'ticket_criado', '')::timestamptz, true, auth.jwt() ->> 'email'
  from jsonb_array_elements(itens) x where coalesce(x ->> 'ticket', '') <> ''
  on conflict (ticket) do update set tipo = excluded.tipo, tipo_reposicao = excluded.tipo_reposicao, motivo = excluded.motivo,
    pedido = excluded.pedido, pedido_promob = excluded.pedido_promob, nf_original = excluded.nf_original,
    transportadora = excluded.transportadora, transp_promob = excluded.transp_promob, ticket_criado = excluded.ticket_criado,
    na_planilha = true, importado_em = now(), importado_por = excluded.importado_por;
  get diagnostics n = row_count;
  insert into public.aguardando_info (id, arquivo, linhas, enviado_por, enviado_em)
  values (1, arquivo, jsonb_array_length(itens), auth.jwt() ->> 'email', now())
  on conflict (id) do update set arquivo = excluded.arquivo, linhas = excluded.linhas, enviado_por = excluded.enviado_por, enviado_em = now();
  return n;
end $$;
revoke all on function public.importar_aguardando(jsonb, text) from public, anon;
grant execute on function public.importar_aguardando(jsonb, text) to authenticated;

-- o robô grava o que achou (só os campos que mandar); baixa feita = a observação sai
create or replace function public.gravar_aguardando(linhas jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  update public.aguardando_entrega a set
    nf_nova       = case when x ? 'nf_nova'       then x ->> 'nf_nova'                            else a.nf_nova end,
    nf_emitida_em = case when x ? 'nf_emitida_em' then nullif(x ->> 'nf_emitida_em', '')::timestamptz else a.nf_emitida_em end,
    transp_chat   = case when x ? 'transp_chat'   then x ->> 'transp_chat'                        else a.transp_chat end,
    fila_360      = case when x ? 'fila_360'      then x ->> 'fila_360'                           else a.fila_360 end,
    situacao      = case when x ? 'situacao'      then x ->> 'situacao'                           else a.situacao end,
    fonte         = case when x ? 'fonte'         then x ->> 'fonte'                              else a.fonte end,
    ultimo_evento = case when x ? 'ultimo_evento' then x ->> 'ultimo_evento'                      else a.ultimo_evento end,
    data_evento   = case when x ? 'data_evento'   then nullif(x ->> 'data_evento', '')::date      else a.data_evento end,
    data_entrega  = case when x ? 'data_entrega'  then nullif(x ->> 'data_entrega', '')::date     else a.data_entrega end,
    insucesso     = case when x ? 'insucesso'     then x ->> 'insucesso'                          else a.insucesso end,
    detalhe       = case when x ? 'detalhe'       then x -> 'detalhe'                             else a.detalhe end,
    consultado_em = case when x ? 'situacao'      then now()                                      else a.consultado_em end,
    baixa_status  = case when x ? 'baixa_status'  then x ->> 'baixa_status'                       else a.baixa_status end,
    baixa_msg     = case when x ? 'baixa_status'  then x ->> 'baixa_msg'                          else a.baixa_msg end,
    baixa_em      = case when x ? 'baixa_status'  then now()                                      else a.baixa_em end
  from jsonb_array_elements(linhas) x
  where a.ticket = x ->> 'ticket';
  get diagnostics n = row_count;
  delete from public.aguardando_obs o using jsonb_array_elements(linhas) x
  where o.ticket = x ->> 'ticket' and x ->> 'baixa_status' = 'feita';
  return n;
end $$;
revoke all on function public.gravar_aguardando(jsonb) from public, anon;
grant execute on function public.gravar_aguardando(jsonb) to authenticated;

create or replace function public.salvar_obs_aguardando(p_ticket text, p_obs text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  if coalesce(trim(p_obs), '') = '' then delete from public.aguardando_obs where ticket = p_ticket; return; end if;
  insert into public.aguardando_obs (ticket, observacao, atualizado_por, atualizado_em)
  values (p_ticket, trim(p_obs), auth.jwt() ->> 'email', now())
  on conflict (ticket) do update set observacao = excluded.observacao, atualizado_por = excluded.atualizado_por, atualizado_em = now();
end $$;
revoke all on function public.salvar_obs_aguardando(text, text) from public, anon;
grant execute on function public.salvar_obs_aguardando(text, text) to authenticated;

-- ao subir o relatório (ou clicar em "Rodar o robô agora"), chama o robô na hora (mesmo token da parte 13)
create or replace function public._chamar_robo_aguardando()
returns trigger language plpgsql security definer set search_path = public as $$
declare tk text;
begin
  begin select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null; end;
  if tk is not null then
    perform net.http_post(
      url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-ssw.yml/dispatches',
      headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                    'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
      body := '{"ref":"main","inputs":{"modo":"aguardando"}}'::jsonb);
  end if;
  return null;
end $$;
drop trigger if exists chamar_robo_aguardando on public.aguardando_info;
create trigger chamar_robo_aguardando after insert or update on public.aguardando_info
  for each statement execute function public._chamar_robo_aguardando();
create or replace function public.rodar_robo_aguardando()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  update public.aguardando_info set enviado_em = enviado_em where id = 1;
end $$;
revoke all on function public.rodar_robo_aguardando() from public, anon;
grant execute on function public.rodar_robo_aguardando() to authenticated;

-- =====================================================================
-- 25) Conferência SSW: botão "Conferir tudo agora" — o robô confere de novo nos rastreios todos os pedidos da lista
--     que não estão entregues. Se já tem uma conferência dessas em andamento, o botão só mostra o andamento (não recomeça).
create table if not exists public.conferencia_pedido (
  id integer primary key default 1, pedido_por text, pedido_em timestamptz, feito_em timestamptz
);
insert into public.conferencia_pedido (id) values (1) on conflict (id) do nothing;
alter table public.conferencia_pedido enable row level security;
revoke all on public.conferencia_pedido from anon;
grant select on public.conferencia_pedido to authenticated;
drop policy if exists "logistica le" on public.conferencia_pedido;
create policy "logistica le" on public.conferencia_pedido for select to authenticated using ((select not public.e_sac()));

create or replace function public.conferir_tudo_agora()
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.conferencia_pedido;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  select * into c from public.conferencia_pedido where id = 1;
  if c.pedido_em is not null and (c.feito_em is null or c.feito_em < c.pedido_em) and c.pedido_em > now() - interval '24 hours' then
    return jsonb_build_object('ja', true, 'pedido_em', c.pedido_em, 'pedido_por', c.pedido_por);
  end if;
  update public.conferencia_pedido set pedido_em = now(), pedido_por = auth.jwt() ->> 'email', feito_em = null where id = 1;
  return jsonb_build_object('ja', false, 'pedido_em', now(), 'pedido_por', auth.jwt() ->> 'email');
end $$;
revoke all on function public.conferir_tudo_agora() from public, anon;
grant execute on function public.conferir_tudo_agora() to authenticated;

create or replace function public.fim_conferencia_tudo()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  update public.conferencia_pedido set feito_em = now() where id = 1;
end $$;
revoke all on function public.fim_conferencia_tudo() from public, anon;
grant execute on function public.fim_conferencia_tudo() to authenticated;

create or replace function public._chamar_robo_conferir_tudo()
returns trigger language plpgsql security definer set search_path = public as $$
declare tk text;
begin
  if new.pedido_em is not distinct from old.pedido_em then return null; end if;
  begin select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null; end;
  if tk is not null then
    perform net.http_post(
      url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-ssw.yml/dispatches',
      headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                    'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
      body := '{"ref":"main","inputs":{"modo":"conferencia-tudo"}}'::jsonb);
  end if;
  return null;
end $$;
drop trigger if exists chamar_robo_conferir_tudo on public.conferencia_pedido;
create trigger chamar_robo_conferir_tudo after update on public.conferencia_pedido
  for each row execute function public._chamar_robo_conferir_tudo();

-- =====================================================================
-- 26) Fila Aguardando entrega (AT): mesmo fluxo da parte 24 para o relatório da fila "Aguardando entrega (AT)"
--     (Assistência Técnica). Cada relatório só mexe nos tickets da própria fila.
alter table public.aguardando_entrega add column if not exists fila_rel text not null default 'AE';   -- AE | AT
drop function if exists public.importar_aguardando(jsonb, text);
create or replace function public.importar_aguardando(itens jsonb, arquivo text, p_fila text default 'AE')
returns integer language plpgsql security definer set search_path = public as $$
declare n integer; f text := case when p_fila = 'AT' then 'AT' else 'AE' end;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  update public.aguardando_entrega set na_planilha = false
  where fila_rel = f and ticket not in (select x ->> 'ticket' from jsonb_array_elements(itens) x);
  insert into public.aguardando_entrega (ticket, tipo, tipo_reposicao, motivo, pedido, pedido_promob, nf_original, transportadora,
    transp_promob, ticket_criado, na_planilha, importado_por, fila_rel)
  select x ->> 'ticket', x ->> 'tipo', x ->> 'tipo_reposicao', x ->> 'motivo', x ->> 'pedido', x ->> 'pedido_promob', x ->> 'nf_original',
         x ->> 'transportadora', x ->> 'transp_promob', nullif(x ->> 'ticket_criado', '')::timestamptz, true, auth.jwt() ->> 'email', f
  from jsonb_array_elements(itens) x where coalesce(x ->> 'ticket', '') <> ''
  on conflict (ticket) do update set tipo = excluded.tipo, tipo_reposicao = excluded.tipo_reposicao, motivo = excluded.motivo,
    pedido = excluded.pedido, pedido_promob = excluded.pedido_promob, nf_original = excluded.nf_original,
    transportadora = excluded.transportadora, transp_promob = excluded.transp_promob, ticket_criado = excluded.ticket_criado,
    na_planilha = true, importado_em = now(), importado_por = excluded.importado_por, fila_rel = excluded.fila_rel;
  get diagnostics n = row_count;
  insert into public.aguardando_info (id, arquivo, linhas, enviado_por, enviado_em)
  values (case when f = 'AT' then 2 else 1 end, arquivo, jsonb_array_length(itens), auth.jwt() ->> 'email', now())
  on conflict (id) do update set arquivo = excluded.arquivo, linhas = excluded.linhas, enviado_por = excluded.enviado_por, enviado_em = now();
  return n;
end $$;
revoke all on function public.importar_aguardando(jsonb, text, text) from public, anon;
grant execute on function public.importar_aguardando(jsonb, text, text) to authenticated;
create or replace function public.rodar_robo_aguardando()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  update public.aguardando_info set enviado_em = enviado_em where true;
end $$;

-- =====================================================================
-- 27) Preventivo: quando a previsão do SSW é DEPOIS da data prometida de um pedido que vence nos próximos 5 dias
--     (hoje até +5), a nova data recebe sozinha a data do SSW. Ela fica até alguém mudar a nova data à mão
--     (aí o robô não mexe mais) ou o pedido sair como entregue/cancelado. Se o SSW mudar a previsão, a data automática acompanha.
alter table public.tratativas add column if not exists nova_data_fonte text;   -- 'ssw' = gravada pelo robô
create or replace function public._carimbo_tratativa()
returns trigger language plpgsql as $$
begin
  new.atualizado_por := coalesce(auth.jwt() ->> 'email', new.atualizado_por);
  new.atualizado_em := now();
  if coalesce(current_setting('painel.ssw', true), '') = '1' then new.atualizado_por := 'SSW (automático)';
  -- nova data mudada por uma pessoa: deixa de ser automática
  elsif tg_op = 'INSERT' then new.nova_data_fonte := null;
  elsif new.nova_data is distinct from old.nova_data then new.nova_data_fonte := null;
  end if;
  return new;
end $$;

create or replace function public._ssw_nova_data(p_pedidos text[])
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  perform set_config('painel.ssw', '1', true);
  insert into public.tratativas (pedido, nova_data, nova_data_fonte, atualizado_por)
  select b.pedido, s.previsao, 'ssw', 'SSW (automático)'
  from public.base_aberta b
  join public.previsao_ssw s on s.pedido = b.pedido
  left join public.tratativas t on t.pedido = b.pedido
  where (p_pedidos is null or b.pedido = any(p_pedidos))
    and s.previsao is not null and s.situacao <> 'entregue'
    and coalesce(b.transportadora, '') !~* '(formato|transiga)'
    and coalesce(b.prev_original, b.prev_atual) between current_date and current_date + 5
    and s.previsao > coalesce(b.prev_original, b.prev_atual)
    and (t.pedido is null or t.nova_data is null or (t.nova_data_fonte = 'ssw' and t.nova_data <> s.previsao))
  on conflict (pedido) do update set nova_data = excluded.nova_data, nova_data_fonte = 'ssw';
  get diagnostics n = row_count;
  perform set_config('painel.ssw', '', true);
  return n;
end $$;
revoke all on function public._ssw_nova_data(text[]) from public, anon, authenticated;

create or replace function public.gravar_ssw(linhas jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  insert into public.previsao_ssw (pedido, nf, previsao, situacao, consultado_em)
  select r.pedido, r.nf, r.previsao, r.situacao, now()
  from jsonb_to_recordset(linhas) as r(pedido text, nf text, previsao date, situacao text)
  where coalesce(r.pedido, '') <> ''
  on conflict (pedido) do update set nf = excluded.nf, previsao = excluded.previsao, situacao = excluded.situacao, consultado_em = now();
  get diagnostics n = row_count;
  perform public._ssw_nova_data(array(select r.pedido from jsonb_to_recordset(linhas) as r(pedido text)));
  return n;
end $$;
revoke all on function public.gravar_ssw(jsonb) from public, anon;
grant execute on function public.gravar_ssw(jsonb) to authenticated;

-- já aplica nos pedidos que hoje estão assim
select public._ssw_nova_data(null) as novas_datas_do_ssw;

-- =====================================================================
-- 28) Nova data automática também pela aba Conferência SSW: o robô guarda a previsão do rastreio (SSW, Jadlog,
--     Bento Brasil, Trânsito Brasil) dos não entregues; se vence de hoje a 5 dias e a previsão é depois da
--     prometida ao cliente, a Nova data recebe a previsão (mesmas regras da parte 27).
create or replace function public._conf_nova_data(p_pedidos text[])
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  perform set_config('painel.ssw', '1', true);
  insert into public.tratativas (pedido, nova_data, nova_data_fonte, atualizado_por)
  select c.pedido, (c.detalhe ->> 'previsao')::date, 'ssw', 'SSW (automático)'
  from public.conferencia_ssw c
  left join public.tratativas t on t.pedido = c.pedido
  where (p_pedidos is null or c.pedido = any(p_pedidos))
    and c.situacao <> 'entregue'
    and coalesce(c.detalhe ->> 'previsao', '') ~ '^\d{4}-\d{2}-\d{2}$'
    and coalesce(c.transportadora, '') !~* '(formato|transiga)'
    and c.prev_cliente between current_date and current_date + 5
    and (c.detalhe ->> 'previsao')::date > c.prev_cliente
    and (t.pedido is null or t.nova_data is null or (t.nova_data_fonte = 'ssw' and t.nova_data <> (c.detalhe ->> 'previsao')::date))
  on conflict (pedido) do update set nova_data = excluded.nova_data, nova_data_fonte = 'ssw';
  get diagnostics n = row_count;
  perform set_config('painel.ssw', '', true);
  return n;
end $$;
revoke all on function public._conf_nova_data(text[]) from public, anon, authenticated;

create or replace function public.gravar_conferencia(linhas jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  update public.conferencia_ssw c set situacao = r.situacao, ultimo_evento = r.ultimo_evento, data_evento = r.data_evento,
    data_entrega = r.data_entrega, detalhe = r.detalhe, consultado_em = now()
  from jsonb_to_recordset(linhas) as r(pedido text, situacao text, ultimo_evento text, data_evento date, data_entrega date, detalhe jsonb)
  where c.pedido = r.pedido;
  get diagnostics n = row_count;
  perform public._conf_nova_data(array(select r.pedido from jsonb_to_recordset(linhas) as r(pedido text)));
  return n;
end $$;
revoke all on function public.gravar_conferencia(jsonb) from public, anon;
grant execute on function public.gravar_conferencia(jsonb) to authenticated;

-- já aplica no que a conferência tem hoje (Jadlog, Bento e Trânsito já trazem a previsão)
select public._conf_nova_data(null) as novas_datas_da_conferencia;

-- =====================================================================
-- 29) Nova data automática também para os pedidos já vencidos/atrasados (não só os que vencem em até 5 dias),
--     quando o rastreio tem previsão atualizada (de hoje em diante) e depois da prometida.
create or replace function public._ssw_nova_data(p_pedidos text[])
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  perform set_config('painel.ssw', '1', true);
  insert into public.tratativas (pedido, nova_data, nova_data_fonte, atualizado_por)
  select b.pedido, s.previsao, 'ssw', 'SSW (automático)'
  from public.base_aberta b
  join public.previsao_ssw s on s.pedido = b.pedido
  left join public.tratativas t on t.pedido = b.pedido
  where (p_pedidos is null or b.pedido = any(p_pedidos))
    and s.previsao is not null and s.situacao <> 'entregue'
    and coalesce(b.transportadora, '') !~* '(formato|transiga)'
    and coalesce(b.prev_original, b.prev_atual) <= current_date + 5
    and s.previsao >= current_date
    and s.previsao > coalesce(b.prev_original, b.prev_atual)
    and (t.pedido is null or t.nova_data is null or (t.nova_data_fonte = 'ssw' and t.nova_data <> s.previsao))
  on conflict (pedido) do update set nova_data = excluded.nova_data, nova_data_fonte = 'ssw';
  get diagnostics n = row_count;
  perform set_config('painel.ssw', '', true);
  return n;
end $$;
revoke all on function public._ssw_nova_data(text[]) from public, anon, authenticated;

create or replace function public._conf_nova_data(p_pedidos text[])
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  perform set_config('painel.ssw', '1', true);
  insert into public.tratativas (pedido, nova_data, nova_data_fonte, atualizado_por)
  select c.pedido, (c.detalhe ->> 'previsao')::date, 'ssw', 'SSW (automático)'
  from public.conferencia_ssw c
  left join public.tratativas t on t.pedido = c.pedido
  where (p_pedidos is null or c.pedido = any(p_pedidos))
    and c.situacao <> 'entregue'
    and coalesce(c.detalhe ->> 'previsao', '') ~ '^\d{4}-\d{2}-\d{2}$'
    and coalesce(c.transportadora, '') !~* '(formato|transiga)'
    and c.prev_cliente <= current_date + 5
    and (c.detalhe ->> 'previsao')::date >= current_date
    and (c.detalhe ->> 'previsao')::date > c.prev_cliente
    and (t.pedido is null or t.nova_data is null or (t.nova_data_fonte = 'ssw' and t.nova_data <> (c.detalhe ->> 'previsao')::date))
  on conflict (pedido) do update set nova_data = excluded.nova_data, nova_data_fonte = 'ssw';
  get diagnostics n = row_count;
  perform set_config('painel.ssw', '', true);
  return n;
end $$;
revoke all on function public._conf_nova_data(text[]) from public, anon, authenticated;

select public._ssw_nova_data(null) as do_preventivo, public._conf_nova_data(null) as da_conferencia;

-- ============ PARTE 30: logins do painel (trocar senha sem e-mail) ============
-- As contas são criadas pela Logística no Supabase (Authentication › Users › Add user).
-- No painel a Logística vê os logins e gera uma senha provisória para quem esqueceu;
-- a pessoa troca por uma dela no primeiro acesso.
drop trigger if exists so_email_empresa on auth.users;
drop function if exists public._so_email_empresa();

-- quem administra os logins (página Logins). Os e-mails são incluídos à mão no SQL Editor:
--   insert into public.admins_painel(email) values ('fulano@empresa.com') on conflict do nothing;
create table if not exists public.admins_painel (email text primary key);
alter table public.admins_painel enable row level security;
revoke all on public.admins_painel from anon, authenticated;
create or replace function public.e_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.admins_painel where email = lower(auth.jwt() ->> 'email')) $$;
revoke all on function public.e_admin() from public, anon;
grant execute on function public.e_admin() to authenticated;

-- lista do SAC: só os administradores mexem (o e_sac() continua lendo, pois é security definer)
drop policy if exists "logistica gerencia" on public.logins_sac;
drop policy if exists "admin gerencia" on public.logins_sac;
create policy "admin gerencia" on public.logins_sac for all to authenticated
  using ((select public.e_admin())) with check ((select public.e_admin()));

create or replace function public.listar_logins()
returns table(email text, criado_em timestamptz, ultimo_acesso timestamptz, sac boolean, trocar_senha boolean)
language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is null or not public.e_admin() then raise exception 'sem permissão'; end if;
  return query
    select u.email::text, u.created_at, u.last_sign_in_at,
           exists (select 1 from public.logins_sac s where s.email = lower(u.email)),
           coalesce((u.raw_user_meta_data ->> 'trocar_senha')::boolean, false)
    from auth.users u order by lower(u.email);
end $$;
revoke all on function public.listar_logins() from public, anon;
grant execute on function public.listar_logins() to authenticated;

create or replace function public.senha_provisoria(p_email text)
returns text language plpgsql volatile security definer set search_path = public
as $$
declare
  alfa constant text := 'abcdefghjkmnpqrstuvwxyz23456789';
  b bytea := extensions.gen_random_bytes(8);
  nova text := '';
begin
  if auth.uid() is null or not public.e_admin() then raise exception 'sem permissão'; end if;
  for i in 0..7 loop nova := nova || substr(alfa, get_byte(b, i) % length(alfa) + 1, 1); end loop;
  update auth.users
     set encrypted_password = extensions.crypt(nova, extensions.gen_salt('bf')),
         raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || '{"trocar_senha": true}'::jsonb,
         updated_at = now()
   where lower(email) = lower(trim(p_email));
  if not found then raise exception 'login não encontrado'; end if;
  return nova;
end $$;
revoke all on function public.senha_provisoria(text) from public, anon;
grant execute on function public.senha_provisoria(text) to authenticated;

-- ============ PARTE 31: histórico diário da base (aba Transportadoras) ============
-- Uma foto por dia, tirada do 1º arquivo enviado no botão "Enviar base" naquele dia (os seguintes não mudam a foto).
-- dados = lista de grupos [transportadora, canal, uf, volume, em aberto, atrasados, em risco, entregues no prazo, entregues c/ atraso]
create table if not exists public.historico_base (
  dia        date primary key,
  dados      jsonb not null,
  arquivo    text,
  gravado_por text,
  gravado_em timestamptz not null default now()
);
alter table public.historico_base enable row level security;
drop policy if exists "logados leem" on public.historico_base;
create policy "logados leem" on public.historico_base for select to authenticated using ((select not public.e_sac()));
grant select on public.historico_base to authenticated;

create or replace function public.gravar_historico(p_dia date, p_dados jsonb, p_arquivo text)
returns boolean language plpgsql security definer set search_path = public
as $$
declare n integer;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'sem permissão'; end if;
  if p_dia is null or p_dia > current_date + 1 or jsonb_typeof(p_dados) <> 'array' then raise exception 'dados inválidos'; end if;
  insert into public.historico_base (dia, dados, arquivo, gravado_por)
  values (p_dia, p_dados, left(p_arquivo, 200), auth.jwt() ->> 'email')
  on conflict (dia) do nothing;
  get diagnostics n = row_count;
  return n > 0;   -- false = esse dia já tinha foto
end $$;
revoke all on function public.gravar_historico(date, jsonb, text) from public, anon;
grant execute on function public.gravar_historico(date, jsonb, text) to authenticated;

-- ============ PARTE 32: Excel da Visão Gerencial no modelo de 55 colunas ============
-- (a) colunas a mais da base (ID Any, Pedido Anymarket, CEP, chave, valores, CT-e, SKU...) guardadas juntas em "extra"
alter table public.base_pedidos add column if not exists extra jsonb;
create or replace function public.importar_base(linhas jsonb, limpar boolean, arquivo text, total integer)
returns integer
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Faça login.'; end if;
  if public.e_sac() then raise exception 'O login do SAC só consulta.'; end if;
  if limpar then
    delete from public.base_pedidos where true;
    insert into public.base_info (id, arquivo, total, enviado_por, enviado_em)
    values (1, arquivo, total, auth.jwt() ->> 'email', now())
    on conflict (id) do update set arquivo = excluded.arquivo, total = excluded.total,
      enviado_por = excluded.enviado_por, enviado_em = excluded.enviado_em;
  end if;
  insert into public.base_pedidos
  select * from jsonb_populate_recordset(null::public.base_pedidos, linhas) r
  where r.pedido is not null and r.pedido <> ''
  on conflict (pedido) do update set
    nf = excluded.nf, canal = excluded.canal, origem = excluded.origem, transportadora = excluded.transportadora,
    micro_status = excluded.micro_status, status_intelipost = excluded.status_intelipost, descricao = excluded.descricao,
    ultima_atualizacao = excluded.ultima_atualizacao, data_expedicao = excluded.data_expedicao,
    prev_original = excluded.prev_original, prev_atual = excluded.prev_atual, prev_360 = excluded.prev_360,
    comentario_360 = excluded.comentario_360, uf = excluded.uf, cidade = excluded.cidade, ocorrencia = excluded.ocorrencia,
    qtd_tickets = excluded.qtd_tickets, motivo_ticket = excluded.motivo_ticket, link_rastreio = excluded.link_rastreio,
    data_criacao = excluded.data_criacao, data_entrega = excluded.data_entrega, range_atrasos = excluded.range_atrasos,
    dias_atraso = excluded.dias_atraso, status_prazo = excluded.status_prazo, sem_expedicao = excluded.sem_expedicao,
    extra = excluded.extra;
  return (select count(*) from public.base_pedidos);
end $$;
revoke all on function public.importar_base(jsonb, boolean, text, integer) from public, anon;
grant execute on function public.importar_base(jsonb, boolean, text, integer) to authenticated;

-- (b) abas Ocorrências, Reposições e Assistência Técnica do detalhamento_tickets360 (substituídas a cada "Enviar tickets")
create table if not exists public.detalhe_nf (
  nf           text primary key,
  tem_ocorr    boolean,
  ocorr_status text,
  ocorr_msg    text,
  ocorr_em     text,
  tem_repo     boolean,
  repo_nf      text,
  tem_at       boolean
);
alter table public.detalhe_nf enable row level security;
drop policy if exists "logados leem" on public.detalhe_nf;
create policy "logados leem" on public.detalhe_nf for select to authenticated using ((select not public.e_sac()));
grant select on public.detalhe_nf to authenticated;

create or replace function public.importar_detalhe_nf(linhas jsonb, limpar boolean)
returns integer language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or public.e_sac() then raise exception 'sem permissão'; end if;
  if limpar then delete from public.detalhe_nf where true; end if;
  insert into public.detalhe_nf (nf, tem_ocorr, ocorr_status, ocorr_msg, ocorr_em, tem_repo, repo_nf, tem_at)
  select r.nf, r.tem_ocorr, r.ocorr_status, left(r.ocorr_msg, 1000), r.ocorr_em, r.tem_repo, r.repo_nf, r.tem_at
  from jsonb_to_recordset(linhas) as r(nf text, tem_ocorr boolean, ocorr_status text, ocorr_msg text, ocorr_em text, tem_repo boolean, repo_nf text, tem_at boolean)
  where r.nf is not null and r.nf <> ''
  on conflict (nf) do update set tem_ocorr = excluded.tem_ocorr, ocorr_status = excluded.ocorr_status, ocorr_msg = excluded.ocorr_msg,
    ocorr_em = excluded.ocorr_em, tem_repo = excluded.tem_repo, repo_nf = excluded.repo_nf, tem_at = excluded.tem_at;
  return (select count(*) from public.detalhe_nf);
end $$;
revoke all on function public.importar_detalhe_nf(jsonb, boolean) from public, anon;
grant execute on function public.importar_detalhe_nf(jsonb, boolean) to authenticated;

-- =================================================================
-- 33) DESFEITA (2026-11-16): o arquivo da Intelipost NÃO acrescenta pedidos; a base (BI) manda em tudo.
-- A Intelipost só tira da base os entregues/cancelados (Preventivo e Consulta SAC) e alimenta a Conferência SSW.
-- =================================================================
create or replace view public.base_aberta with (security_invoker = true) as
  select b.* from public.base_pedidos b
  where coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%'
    and not exists (select 1 from public.intelipost_fechados f where f.pedido = b.pedido);
drop function if exists public.importar_abertos(jsonb, boolean);
drop table if exists public.intelipost_abertos;

-- =================================================================
-- 34) Tabela de apelidos das transportadoras (página Transportadora divergente)
-- A Logística cadastra no painel: transportadora da coluna H, apelido, trecho buscado no nome do Promob e ID do método.
-- =================================================================
create table if not exists public.apelidos_transp (
  h              text primary key,
  apelido        text,
  chave          text not null,
  id_metodo      integer,
  atualizado_por text default (auth.jwt() ->> 'email'),
  atualizado_em  timestamptz default now()
);
alter table public.apelidos_transp enable row level security;
drop policy if exists "logistica le" on public.apelidos_transp;
create policy "logistica le" on public.apelidos_transp for select to authenticated using ((select not public.e_sac()));
drop policy if exists "logistica altera" on public.apelidos_transp;
create policy "logistica altera" on public.apelidos_transp for all to authenticated
  using ((select not public.e_sac())) with check ((select not public.e_sac()));
revoke all on public.apelidos_transp from anon;
grant select, insert, update, delete on public.apelidos_transp to authenticated;

-- =================================================================
-- 35) Consulta de entregas (SAC): ocorrência e reposição em andamento embaixo de cada nota
-- O detalhamento de tickets passa a guardar o ID do ticket de reposição e a fila atual dele.
-- =================================================================
alter table public.detalhe_nf add column if not exists repo_ticket text;   -- IDs dos tickets de reposição da nota, separados por vírgula
alter table public.detalhe_nf add column if not exists repo_fila text;

create or replace function public.importar_detalhe_nf(linhas jsonb, limpar boolean)
returns integer language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or public.e_sac() then raise exception 'sem permissão'; end if;
  if limpar then delete from public.detalhe_nf where true; end if;
  insert into public.detalhe_nf (nf, tem_ocorr, ocorr_status, ocorr_msg, ocorr_em, tem_repo, repo_nf, tem_at, repo_ticket, repo_fila)
  select r.nf, r.tem_ocorr, r.ocorr_status, left(r.ocorr_msg, 1000), r.ocorr_em, r.tem_repo, r.repo_nf, r.tem_at, left(r.repo_ticket, 200), r.repo_fila
  from jsonb_to_recordset(linhas) as r(nf text, tem_ocorr boolean, ocorr_status text, ocorr_msg text, ocorr_em text, tem_repo boolean, repo_nf text, tem_at boolean, repo_ticket text, repo_fila text)
  where r.nf is not null and r.nf <> ''
  on conflict (nf) do update set tem_ocorr = excluded.tem_ocorr, ocorr_status = excluded.ocorr_status, ocorr_msg = excluded.ocorr_msg,
    ocorr_em = excluded.ocorr_em, tem_repo = excluded.tem_repo, repo_nf = excluded.repo_nf, tem_at = excluded.tem_at,
    repo_ticket = excluded.repo_ticket, repo_fila = excluded.repo_fila;
  return (select count(*) from public.detalhe_nf);
end $$;
revoke all on function public.importar_detalhe_nf(jsonb, boolean) from public, anon;
grant execute on function public.importar_detalhe_nf(jsonb, boolean) to authenticated;

-- mesma regra do painel (chaveNF): tira zeros à esquerda e ".0" de cada parte do "número-série"
create or replace function public.chave_nf(v text) returns text language sql immutable as $$
  select string_agg(regexp_replace(regexp_replace(trim(p), '\.0+$', ''), '^0+(?=\d)', ''), '-' order by i)
  from unnest(string_to_array(trim(coalesce(v, '')), '-')) with ordinality as x(p, i)
$$;

drop function if exists public.consultar_sac();
create or replace function public.consultar_sac()
returns table (pedido text, nf text, canal text, transportadora text, micro_status text,
               prometido date, nova_data date, observacao text, atualizado_em timestamptz, link_rastreio text,
               tem_ocorr boolean, ocorr_status text, ocorr_msg text, ocorr_em text, tem_repo boolean, repo_ticket text, repo_fila text, repo_nf text)
language sql stable security definer set search_path = public
as $$
  select b.pedido, b.nf, b.canal, b.transportadora, b.micro_status,
         coalesce(b.prev_original, b.prev_atual), t.nova_data, t.observacao, t.atualizado_em, b.link_rastreio,
         d.tem_ocorr, d.ocorr_status, d.ocorr_msg, d.ocorr_em, d.tem_repo, d.repo_ticket, d.repo_fila, d.repo_nf
  from public.base_pedidos b
  left join public.tratativas t on t.pedido = b.pedido
  left join public.detalhe_nf d on d.nf = public.chave_nf(b.nf)
  where auth.uid() is not null
    and not exists (select 1 from public.intelipost_fechados f where f.pedido = b.pedido)
    and (coalesce(b.prev_original, b.prev_atual) <= (now() at time zone 'America/Sao_Paulo')::date + 1
         or t.nova_data <= (now() at time zone 'America/Sao_Paulo')::date + 1)
  order by b.pedido
$$;
revoke all on function public.consultar_sac() from public, anon;
grant execute on function public.consultar_sac() to authenticated;

-- =================================================================
-- 36) BI de Reposições
-- a) Mais colunas da TABELA DE ACOMPANHAMENTO (um ticket por linha: é a contagem oficial)
-- b) Histórico acumulado da aba Reposições do detalhamento Tickets360: cada envio é guardado e nada é apagado
-- =================================================================
alter table public.reposicoes_tk add column if not exists filial         text;      -- Central de Distribuição
alter table public.reposicoes_tk add column if not exists responsavel    text;
alter table public.reposicoes_tk add column if not exists atualizado_em  timestamp; -- Data da Última Atualização
alter table public.reposicoes_tk add column if not exists finalizado_em  timestamp; -- Data de Finalização
alter table public.reposicoes_tk add column if not exists tempo_resolucao numeric;  -- Tempo de Resolução do Ticket (dia)
alter table public.reposicoes_tk add column if not exists estagnada      text;      -- Flag - Ticket Sem Atualização > 2 Dias
alter table public.reposicoes_tk add column if not exists transp_final   text;      -- coluna Q
alter table public.reposicoes_tk add column if not exists transp_redesp  text;      -- coluna R
alter table public.reposicoes_tk add column if not exists pedido         text;      -- Hub - Número do Marketplace
alter table public.reposicoes_tk add column if not exists valor_pedido   numeric;   -- Hub - Valor Total (valor do pedido, não da reposição)

create or replace function public.importar_reposicoes_tk(linhas jsonb, primeiro boolean, arquivo text, total integer)
returns integer
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Faça login.'; end if;
  if public.e_sac() then raise exception 'O login do SAC só consulta.'; end if;
  if primeiro then
    insert into public.reposicoes_tk_info (id, arquivo, linhas, enviado_por, enviado_em)
    values (1, arquivo, total, auth.jwt() ->> 'email', now())
    on conflict (id) do update set arquivo = excluded.arquivo, linhas = excluded.linhas,
      enviado_por = excluded.enviado_por, enviado_em = excluded.enviado_em;
  end if;
  insert into public.reposicoes_tk (ticket, criado_em, criado_por, via, fila, tipo, motivo, status, transportadora, nf,
    filial, responsavel, atualizado_em, finalizado_em, tempo_resolucao, estagnada, transp_final, transp_redesp, pedido, valor_pedido)
  select r.ticket, r.criado_em, r.criado_por, r.via, r.fila, r.tipo, r.motivo, r.status, r.transportadora, r.nf,
    r.filial, r.responsavel, r.atualizado_em, r.finalizado_em, r.tempo_resolucao, r.estagnada, r.transp_final, r.transp_redesp, r.pedido, r.valor_pedido
  from jsonb_to_recordset(linhas) as r(ticket text, criado_em timestamp, criado_por text, via text, fila text, tipo text,
    motivo text, status text, transportadora text, nf text, filial text, responsavel text, atualizado_em timestamp,
    finalizado_em timestamp, tempo_resolucao numeric, estagnada text, transp_final text, transp_redesp text, pedido text, valor_pedido numeric)
  where r.ticket is not null and r.ticket <> ''
  on conflict (ticket) do update set criado_em = excluded.criado_em, criado_por = excluded.criado_por, via = excluded.via,
    fila = excluded.fila, tipo = excluded.tipo, motivo = excluded.motivo, status = excluded.status,
    transportadora = excluded.transportadora, nf = excluded.nf, filial = excluded.filial, responsavel = excluded.responsavel,
    atualizado_em = excluded.atualizado_em, finalizado_em = excluded.finalizado_em, tempo_resolucao = excluded.tempo_resolucao,
    estagnada = excluded.estagnada, transp_final = excluded.transp_final, transp_redesp = excluded.transp_redesp,
    pedido = excluded.pedido, valor_pedido = excluded.valor_pedido;
  return (select count(*) from public.reposicoes_tk);
end $$;
revoke all on function public.importar_reposicoes_tk(jsonb, boolean, text, integer) from public, anon;
grant execute on function public.importar_reposicoes_tk(jsonb, boolean, text, integer) to authenticated;

-- b) envios do detalhamento (um por arquivo) e histórico da aba Reposições (ticket × nova NF × envio). Só inserção.
create table if not exists public.repo_envios (
  id           bigserial primary key,
  arquivo      text,
  assinatura   text unique,                 -- impressão do conteúdo: o mesmo arquivo não entra duas vezes
  extraido_em  timestamptz not null,        -- quando o arquivo foi gerado (data do arquivo, conferida por quem envia)
  enviado_em   timestamptz not null default now(),
  enviado_por  text default (auth.jwt() ->> 'email'),
  linhas       integer,
  tickets      integer
);
create table if not exists public.repo_hist (
  envio_id              bigint not null references public.repo_envios(id),
  ticket                text not null,
  nf_nova               text not null default '',   -- '' = ainda sem nova NF
  data_criacao_ticket   timestamp,
  id_any                text,
  id_pedido             text,
  id_intelipost         text,
  nota_ticket           text,
  data_saida_nota_ticket timestamp,
  tipo_ticket           text,
  fila_atual            text,
  tipo_reposicao        text,
  transp_definida       text,
  pedido_promob         text,
  chave_nf_nova         text,
  data_emissao_nf       timestamp,
  data_saida_nf         timestamp,
  transp_promob         text,
  transp_redesp_promob  text,
  primary key (envio_id, ticket, nf_nova)
);
create index if not exists repo_hist_ticket on public.repo_hist (ticket);
alter table public.repo_envios enable row level security;
alter table public.repo_hist enable row level security;
revoke all on public.repo_envios, public.repo_hist from anon;
revoke insert, update, delete, truncate on public.repo_envios, public.repo_hist from authenticated;
grant select on public.repo_envios, public.repo_hist to authenticated;
drop policy if exists "logistica le" on public.repo_envios;
drop policy if exists "logistica le" on public.repo_hist;
create policy "logistica le" on public.repo_envios for select to authenticated using ((select not public.e_sac()));
create policy "logistica le" on public.repo_hist for select to authenticated using ((select not public.e_sac()));

-- abre um envio; devolve o número dele (ou erro se o mesmo arquivo já foi guardado)
create or replace function public.abrir_envio_repo(p_arquivo text, p_assinatura text, p_extraido_em timestamptz, p_linhas integer, p_tickets integer)
returns bigint language plpgsql security definer set search_path = public
as $$
declare n bigint;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'sem permissão'; end if;
  if exists (select 1 from public.repo_envios where assinatura = p_assinatura) then raise exception 'Esse detalhamento já está no histórico.'; end if;
  insert into public.repo_envios (arquivo, assinatura, extraido_em, enviado_por, linhas, tickets)
  values (p_arquivo, p_assinatura, p_extraido_em, auth.jwt() ->> 'email', p_linhas, p_tickets) returning id into n;
  return n;
end $$;
revoke all on function public.abrir_envio_repo(text, text, timestamptz, integer, integer) from public, anon;
grant execute on function public.abrir_envio_repo(text, text, timestamptz, integer, integer) to authenticated;

-- grava as linhas de um envio (em lotes). Só acrescenta: linha repetida do mesmo envio é ignorada, nada é alterado.
create or replace function public.gravar_hist_repo(p_envio bigint, linhas jsonb)
returns integer language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or public.e_sac() then raise exception 'sem permissão'; end if;
  if not exists (select 1 from public.repo_envios where id = p_envio and enviado_em > now() - interval '1 hour') then raise exception 'envio inválido'; end if;
  insert into public.repo_hist (envio_id, ticket, nf_nova, data_criacao_ticket, id_any, id_pedido, id_intelipost, nota_ticket, data_saida_nota_ticket,
    tipo_ticket, fila_atual, tipo_reposicao, transp_definida, pedido_promob, chave_nf_nova, data_emissao_nf, data_saida_nf, transp_promob, transp_redesp_promob)
  select p_envio, r.ticket, coalesce(r.nf_nova, ''), r.data_criacao_ticket, r.id_any, r.id_pedido, r.id_intelipost, r.nota_ticket, r.data_saida_nota_ticket,
    r.tipo_ticket, r.fila_atual, r.tipo_reposicao, r.transp_definida, r.pedido_promob, r.chave_nf_nova, r.data_emissao_nf, r.data_saida_nf, r.transp_promob, r.transp_redesp_promob
  from jsonb_to_recordset(linhas) as r(ticket text, nf_nova text, data_criacao_ticket timestamp, id_any text, id_pedido text, id_intelipost text, nota_ticket text,
    data_saida_nota_ticket timestamp, tipo_ticket text, fila_atual text, tipo_reposicao text, transp_definida text, pedido_promob text, chave_nf_nova text,
    data_emissao_nf timestamp, data_saida_nf timestamp, transp_promob text, transp_redesp_promob text)
  where r.ticket is not null and r.ticket <> ''
  on conflict do nothing;
  return (select count(*) from public.repo_hist where envio_id = p_envio);
end $$;
revoke all on function public.gravar_hist_repo(bigint, jsonb) from public, anon;
grant execute on function public.gravar_hist_repo(bigint, jsonb) to authenticated;

-- visão atual consolidada: 1 linha por ticket; cada campo = o valor preenchido mais recente
create or replace view public.repo_atual with (security_invoker = true) as
with h as (select x.*, e.extraido_em from public.repo_hist x join public.repo_envios e on e.id = x.envio_id),
ult as (select max(id) as envio_id from public.repo_envios),
mud as (   -- mudança de fila ou de NF entre envios
  select ticket, extraido_em, string_agg(coalesce(fila_atual, '') || '|' || nf_nova, ',' order by nf_nova) as estado from h group by ticket, envio_id, extraido_em),
mud2 as (select ticket, extraido_em, estado, lag(estado) over (partition by ticket order by extraido_em) as antes from mud)
select h.ticket,
  (array_agg(h.data_criacao_ticket order by h.extraido_em desc) filter (where h.data_criacao_ticket is not null))[1] as data_criacao_ticket,
  (array_agg(h.nota_ticket order by h.extraido_em desc) filter (where h.nota_ticket is not null))[1] as nota_ticket,
  (array_agg(h.id_intelipost order by h.extraido_em desc) filter (where h.id_intelipost is not null))[1] as id_intelipost,
  (array_agg(h.fila_atual order by h.extraido_em desc) filter (where h.fila_atual is not null))[1] as fila_atual,
  (array_agg(h.tipo_reposicao order by h.extraido_em desc) filter (where h.tipo_reposicao is not null))[1] as tipo_reposicao,
  (array_agg(h.transp_definida order by h.extraido_em desc) filter (where h.transp_definida is not null))[1] as transp_definida,
  (array_agg(h.pedido_promob order by h.extraido_em desc) filter (where h.pedido_promob is not null))[1] as pedido_promob,
  string_agg(distinct nullif(h.nf_nova, ''), ', ') as nfs_novas,
  (array_agg(h.chave_nf_nova order by h.extraido_em desc) filter (where h.chave_nf_nova is not null))[1] as chave_nf_nova,
  min(h.data_emissao_nf) as data_emissao_nf,
  min(h.data_saida_nf) as data_saida_nf,
  (array_agg(h.transp_promob order by h.extraido_em desc) filter (where h.transp_promob is not null))[1] as transp_promob,
  (array_agg(h.transp_redesp_promob order by h.extraido_em desc) filter (where h.transp_redesp_promob is not null))[1] as transp_redesp_promob,
  min(h.extraido_em) as primeiro_envio_em,
  max(h.extraido_em) as ultimo_envio_em,
  count(distinct h.envio_id) as envios,
  min(h.extraido_em) filter (where h.nf_nova <> '') as nf_vista_em,
  (select max(m.extraido_em) from mud2 m where m.ticket = h.ticket and m.antes is distinct from m.estado) as ultima_mudanca_em,
  bool_or(h.envio_id = (select envio_id from ult)) as no_ultimo_envio
from h group by h.ticket;
grant select on public.repo_atual to authenticated;
-- 37) Rastreio da Transiga por webhook: a Transiga manda os eventos para a função transiga-webhook,
--     que guarda só NF, status/ocorrência, datas e previsão (nada de nomes, documentos, endereço ou fotos)
create table if not exists public.rastreio_transiga (
  nf text primary key,              -- chave_nf("número-série")
  encomenda text,
  codigo text,
  descricao text,
  data_evento timestamp,
  previsao date,
  entregue boolean not null default false,
  data_entrega timestamp,
  eventos integer not null default 0,
  recebido_em timestamptz not null default now()
);
alter table public.rastreio_transiga enable row level security;
revoke all on public.rastreio_transiga from anon;
revoke insert, update, delete, truncate on public.rastreio_transiga from authenticated;
grant select on public.rastreio_transiga to authenticated;
drop policy if exists "logistica le" on public.rastreio_transiga;
create policy "logistica le" on public.rastreio_transiga for select to authenticated using ((select not public.e_sac()));

create or replace function public.receber_transiga(linhas jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare r record; n integer := 0;
begin
  for r in select * from jsonb_to_recordset(linhas) as x(numero text, serie text, encomenda text, codigo text, descricao text, data_evento timestamp, previsao date, entregue boolean)
           where coalesce(x.numero, '') <> '' order by x.data_evento nulls first loop
    insert into public.rastreio_transiga as t (nf, encomenda, codigo, descricao, data_evento, previsao, entregue, data_entrega, eventos, recebido_em)
    values (public.chave_nf(r.numero || '-' || coalesce(r.serie, '')), nullif(r.encomenda, ''), nullif(r.codigo, ''), left(nullif(r.descricao, ''), 80),
      r.data_evento, r.previsao, coalesce(r.entregue, false), case when r.entregue then r.data_evento end, 1, now())
    on conflict (nf) do update set
      encomenda = coalesce(excluded.encomenda, t.encomenda),
      codigo = case when t.data_evento is null or excluded.data_evento >= t.data_evento then coalesce(excluded.codigo, t.codigo) else t.codigo end,
      descricao = case when t.data_evento is null or excluded.data_evento >= t.data_evento then coalesce(excluded.descricao, t.descricao) else t.descricao end,
      data_evento = greatest(t.data_evento, excluded.data_evento),
      previsao = coalesce(excluded.previsao, t.previsao),
      entregue = t.entregue or excluded.entregue,
      data_entrega = coalesce(t.data_entrega, excluded.data_entrega),
      eventos = t.eventos + 1,
      recebido_em = now();
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.receber_transiga(jsonb) from public, anon, authenticated;
grant execute on function public.receber_transiga(jsonb) to service_role;
-- 38) Conferência SSW em lotes a cada 30 min (06:20 às 23:50, Brasília) chamada pelo próprio Supabase,
--     porque o agendamento do GitHub atrasa ou não dispara. Usa o token do cofre da parte 13 (github_robo_token).
create extension if not exists pg_cron;
create or replace function public._robo_ssw_lote()
returns void language plpgsql security definer set search_path = public as $$
declare tk text;
begin
  begin select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null; end;
  if tk is not null then
    perform net.http_post(
      url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-ssw.yml/dispatches',
      headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                    'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
      body := '{"ref":"main","inputs":{"modo":"lote","auto":"1"}}'::jsonb);
  end if;
end $$;
revoke all on function public._robo_ssw_lote() from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname = 'robo-ssw-lote';
select cron.unschedule(jobid) from cron.job where jobname = 'robo-ssw-lote-noite';
-- horários em UTC (Brasília + 3h): 06:00–17:30 de 30 em 30 min, 18:00, depois 20h, 22h, 00h, 02h e 04h
select cron.schedule('robo-ssw-lote', '0,30 9-20 * * *', 'select public._robo_ssw_lote()');
select cron.schedule('robo-ssw-lote-noite', '0 21,23,1,3,5,7 * * *', 'select public._robo_ssw_lote()');
-- 39) Análise de canais: impactos de reputação por canal (Amazon: avaliações negativas, garantia A a Z, estornos;
--     Mercado Livre: reclamações e mediações). Cada envio substitui a lista do canal. Só a Logística lê.
create table if not exists public.canal_impactos (
  canal       text not null,
  id_pedido   text not null,     -- id do pedido no canal (ex.: 701-1234567-1234567 / 2000012345678901)
  tipo        text not null default '',
  data_pedido date,
  primary key (canal, id_pedido, tipo)
);
create table if not exists public.canal_impactos_info (
  canal       text primary key,
  arquivo     text,
  linhas      integer,
  vendas_60d  integer,           -- vendas do canal nos últimos 60 dias (se informado; senão o painel conta pela base)
  enviado_por text,
  enviado_em  timestamptz not null default now()
);
alter table public.canal_impactos enable row level security;
alter table public.canal_impactos_info enable row level security;
revoke all on public.canal_impactos, public.canal_impactos_info from anon;
revoke insert, update, delete, truncate on public.canal_impactos, public.canal_impactos_info from authenticated;
grant select on public.canal_impactos, public.canal_impactos_info to authenticated;
drop policy if exists "logistica le" on public.canal_impactos;
drop policy if exists "logistica le" on public.canal_impactos_info;
create policy "logistica le" on public.canal_impactos for select to authenticated using ((select not public.e_sac()));
create policy "logistica le" on public.canal_impactos_info for select to authenticated using ((select not public.e_sac()));

create or replace function public.importar_impactos(p_canal text, p_arquivo text, linhas jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  delete from public.canal_impactos where canal = p_canal;
  insert into public.canal_impactos (canal, id_pedido, tipo, data_pedido)
  select distinct p_canal, left(r.id_pedido, 60), left(coalesce(r.tipo, ''), 60), r.data_pedido
  from jsonb_to_recordset(linhas) as r(id_pedido text, tipo text, data_pedido date)
  where coalesce(r.id_pedido, '') <> ''
  on conflict do nothing;
  get diagnostics n = row_count;
  insert into public.canal_impactos_info (canal, arquivo, linhas, enviado_por, enviado_em)
  values (p_canal, p_arquivo, n, auth.jwt() ->> 'email', now())
  on conflict (canal) do update set arquivo = excluded.arquivo, linhas = excluded.linhas, enviado_por = excluded.enviado_por, enviado_em = excluded.enviado_em;
  return n;
end $$;
revoke all on function public.importar_impactos(text, text, jsonb) from public, anon;
grant execute on function public.importar_impactos(text, text, jsonb) to authenticated;

create or replace function public.salvar_vendas_canal(p_canal text, p_vendas integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  insert into public.canal_impactos_info (canal, vendas_60d, enviado_por) values (p_canal, p_vendas, auth.jwt() ->> 'email')
  on conflict (canal) do update set vendas_60d = excluded.vendas_60d;
end $$;
revoke all on function public.salvar_vendas_canal(text, integer) from public, anon;
grant execute on function public.salvar_vendas_canal(text, integer) to authenticated;

-- =================================================================
-- 40) Preventivo com os mesmos números da Visão Gerencial + histórico de retornos das transportadoras
-- base_aberta_bi: pedidos em aberto pela BASE (igual à Visão Gerencial); entregue_ip marca os que o arquivo da Intelipost já deu como entregue/cancelado.
-- retornos_hist: cada mudança de nova data / observação (tela, Enviar retornos ou robô do SSW) fica guardada, para medir promessa quebrada e retornos por pedido.
-- =================================================================
create or replace view public.base_aberta_bi with (security_invoker = true) as
  select b.*, exists (select 1 from public.intelipost_fechados f where f.pedido = b.pedido) as entregue_ip
  from public.base_pedidos b
  where coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%';
revoke all on public.base_aberta_bi from anon;
grant select on public.base_aberta_bi to authenticated;

create table if not exists public.retornos_hist (
  id              bigserial primary key,
  pedido          text not null,
  nova_data       date,
  nova_data_antes date,
  observacao      text,
  fonte           text,
  feito_por       text,
  feito_em        timestamptz not null default now()
);
create index if not exists retornos_hist_pedido on public.retornos_hist (pedido, feito_em desc);
alter table public.retornos_hist enable row level security;
revoke all on public.retornos_hist from anon;
revoke insert, update, delete, truncate on public.retornos_hist from authenticated;
grant select on public.retornos_hist to authenticated;
drop policy if exists "logistica le" on public.retornos_hist;
create policy "logistica le" on public.retornos_hist for select to authenticated using ((select not public.e_sac()));

create or replace function public._log_retorno() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.nova_data is distinct from old.nova_data or new.observacao is distinct from old.observacao then
    insert into public.retornos_hist (pedido, nova_data, nova_data_antes, observacao, fonte, feito_por)
    values (new.pedido, new.nova_data, case when tg_op = 'UPDATE' then old.nova_data end, left(new.observacao, 1000), new.nova_data_fonte, new.atualizado_por);
  end if;
  return new;
end $$;
drop trigger if exists log_retorno on public.tratativas;
create trigger log_retorno after insert or update on public.tratativas for each row execute function public._log_retorno();

-- resumo por pedido (últimos 60 dias): quantos retornos, quantas promessas quebradas (nova data trocada depois de já ter passado), primeiro e último retorno
create or replace function public.resumo_retornos() returns table (pedido text, retornos integer, quebradas integer, primeiro timestamptz, ultimo timestamptz)
language sql stable security invoker set search_path = public as $$
  select h.pedido, count(*)::int, count(*) filter (where h.nova_data_antes is not null and h.nova_data_antes < (h.feito_em at time zone 'America/Sao_Paulo')::date and h.nova_data is distinct from h.nova_data_antes)::int,
         min(h.feito_em), max(h.feito_em)
  from public.retornos_hist h where h.feito_em > now() - interval '60 days' group by h.pedido;
$$;
revoke all on function public.resumo_retornos() from public, anon;
grant execute on function public.resumo_retornos() to authenticated;


-- ============ PARTE 41: Carregar planilha sem estourar o tempo do banco ============
create or replace function public.importar_base(linhas jsonb, limpar boolean, arquivo text, total integer)
returns integer
language plpgsql security definer set search_path = public
set statement_timeout = '120s'
as $$
declare n integer;
begin
  if auth.uid() is null then raise exception 'Faça login.'; end if;
  if public.e_sac() then raise exception 'O login do SAC só consulta.'; end if;
  if limpar then
    truncate public.base_pedidos;   -- bem mais rápido que delete (era o que estourava o tempo)
    insert into public.base_info (id, arquivo, total, enviado_por, enviado_em)
    values (1, arquivo, total, auth.jwt() ->> 'email', now())
    on conflict (id) do update set arquivo = excluded.arquivo, total = excluded.total,
      enviado_por = excluded.enviado_por, enviado_em = excluded.enviado_em;
  end if;
  insert into public.base_pedidos
  select * from jsonb_populate_recordset(null::public.base_pedidos, linhas) r
  where r.pedido is not null and r.pedido <> ''
  on conflict (pedido) do update set
    nf = excluded.nf, canal = excluded.canal, origem = excluded.origem, transportadora = excluded.transportadora,
    micro_status = excluded.micro_status, status_intelipost = excluded.status_intelipost, descricao = excluded.descricao,
    ultima_atualizacao = excluded.ultima_atualizacao, data_expedicao = excluded.data_expedicao,
    prev_original = excluded.prev_original, prev_atual = excluded.prev_atual, prev_360 = excluded.prev_360,
    comentario_360 = excluded.comentario_360, uf = excluded.uf, cidade = excluded.cidade, ocorrencia = excluded.ocorrencia,
    qtd_tickets = excluded.qtd_tickets, motivo_ticket = excluded.motivo_ticket, link_rastreio = excluded.link_rastreio,
    data_criacao = excluded.data_criacao, data_entrega = excluded.data_entrega, range_atrasos = excluded.range_atrasos,
    dias_atraso = excluded.dias_atraso, status_prazo = excluded.status_prazo, sem_expedicao = excluded.sem_expedicao,
    extra = excluded.extra;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.importar_base(jsonb, boolean, text, integer) from public, anon;
grant execute on function public.importar_base(jsonb, boolean, text, integer) to authenticated;

-- ============ PARTE 42: Carregar planilha mais rápido (só manda o que mudou, em formato de colunas) ============
alter table public.base_pedidos add column if not exists h text;   -- "impressão digital" da linha, calculada no navegador
-- lista pedido + impressão digital (para o navegador saber o que mudou)
create or replace function public.base_hashes()
returns jsonb language sql stable security invoker set search_path = public
set statement_timeout = '60s'
as $$ select coalesce(jsonb_agg(jsonb_build_array(pedido, h)), '[]'::jsonb) from public.base_pedidos $$;
revoke all on function public.base_hashes() from public, anon;
grant execute on function public.base_hashes() to authenticated;
-- grava um lote: cols = nomes das colunas (as que começam com "x:" vão para "extra"), linhas = [[valores], ...],
-- hs = impressão digital de cada linha, remover = pedidos que não estão mais na planilha, fim = último lote (atualiza base_info)
create or replace function public.importar_base_c(cols text[], linhas jsonb, hs text[], remover text[], fim boolean, arquivo text, total integer)
returns integer language plpgsql security definer set search_path = public
set statement_timeout = '120s'
as $$
declare n integer := 0;
begin
  if auth.uid() is null then raise exception 'Faça login.'; end if;
  if public.e_sac() then raise exception 'O login do SAC só consulta.'; end if;
  if remover is not null and cardinality(remover) > 0 then
    delete from public.base_pedidos where pedido = any(remover);
  end if;
  if linhas is not null and jsonb_array_length(linhas) > 0 then
    insert into public.base_pedidos
    select (jsonb_populate_record(null::public.base_pedidos,
              coalesce(a.base, '{}'::jsonb) || jsonb_build_object('extra', coalesce(a.ex, '{}'::jsonb), 'h', hs[l.i]))).*
    from jsonb_array_elements(linhas) with ordinality as l(r, i)
    cross join lateral (
      select jsonb_object_agg(c.nome, l.r -> (c.j::int - 1)) filter (where c.nome not like 'x:%') as base,
             jsonb_object_agg(substr(c.nome, 3), l.r -> (c.j::int - 1)) filter (where c.nome like 'x:%' and jsonb_typeof(l.r -> (c.j::int - 1)) not in ('null')) as ex
      from unnest(cols) with ordinality as c(nome, j)
    ) a
    where coalesce(l.r ->> 0, '') <> ''
    on conflict (pedido) do update set
      nf = excluded.nf, canal = excluded.canal, origem = excluded.origem, transportadora = excluded.transportadora,
      micro_status = excluded.micro_status, status_intelipost = excluded.status_intelipost, descricao = excluded.descricao,
      ultima_atualizacao = excluded.ultima_atualizacao, data_expedicao = excluded.data_expedicao,
      prev_original = excluded.prev_original, prev_atual = excluded.prev_atual, prev_360 = excluded.prev_360,
      comentario_360 = excluded.comentario_360, uf = excluded.uf, cidade = excluded.cidade, ocorrencia = excluded.ocorrencia,
      qtd_tickets = excluded.qtd_tickets, motivo_ticket = excluded.motivo_ticket, link_rastreio = excluded.link_rastreio,
      data_criacao = excluded.data_criacao, data_entrega = excluded.data_entrega, range_atrasos = excluded.range_atrasos,
      dias_atraso = excluded.dias_atraso, status_prazo = excluded.status_prazo, sem_expedicao = excluded.sem_expedicao,
      extra = excluded.extra, h = excluded.h;
    get diagnostics n = row_count;
  end if;
  if fim then
    insert into public.base_info (id, arquivo, total, enviado_por, enviado_em)
    values (1, arquivo, total, auth.jwt() ->> 'email', now())
    on conflict (id) do update set arquivo = excluded.arquivo, total = excluded.total,
      enviado_por = excluded.enviado_por, enviado_em = excluded.enviado_em;
  end if;
  return n;
end $$;
revoke all on function public.importar_base_c(text[], jsonb, text[], text[], boolean, text, integer) from public, anon;
grant execute on function public.importar_base_c(text[], jsonb, text[], text[], boolean, text, integer) to authenticated;

-- ============ PARTE 43: Cobrança do dia — retornos padronizados (palavras → categoria) com responsável ============
create table if not exists public.retorno_regras (
  categoria      text primary key,
  palavras       text[] not null default '{}',
  responsavel_id bigint references public.pessoas_responsaveis(id) on delete set null,
  ordem          integer not null default 0,
  atualizado_por text,
  atualizado_em  timestamptz not null default now()
);
alter table public.retorno_regras enable row level security;
revoke all on public.retorno_regras from anon;
grant select, insert, update, delete on public.retorno_regras to authenticated;
drop policy if exists "logistica cuida" on public.retorno_regras;
create policy "logistica cuida" on public.retorno_regras for all to authenticated
  using ((select not public.e_sac())) with check ((select not public.e_sac()));
drop trigger if exists carimbo on public.retorno_regras;
create trigger carimbo before insert or update on public.retorno_regras
  for each row execute function public._carimbo_responsavel();

-- ============ PARTE 44: abas que cada login pode usar ============
-- Sem linha (ou paginas nulo) = todas as abas. Só os administradores (admins_painel) mudam.
create table if not exists public.acessos_paginas (
  email          text primary key,
  paginas        text[],
  atualizado_por text,
  atualizado_em  timestamptz not null default now()
);
alter table public.acessos_paginas enable row level security;
revoke all on public.acessos_paginas from anon, authenticated;

-- cada pessoa lê só as abas dela
create or replace function public.meu_acesso()
returns text[] language sql stable security definer set search_path = public
as $$ select paginas from public.acessos_paginas where email = lower(auth.jwt() ->> 'email') $$;
revoke all on function public.meu_acesso() from public, anon;
grant execute on function public.meu_acesso() to authenticated;

-- administrador lê de todos
create or replace function public.listar_acessos()
returns table(email text, paginas text[]) language plpgsql stable security definer set search_path = public
as $$
begin
  if auth.uid() is null or not public.e_admin() then raise exception 'sem permissão'; end if;
  return query select a.email, a.paginas from public.acessos_paginas a;
end $$;
revoke all on function public.listar_acessos() from public, anon;
grant execute on function public.listar_acessos() to authenticated;

-- administrador grava (p_paginas nulo = todas as abas)
create or replace function public.salvar_acesso(p_email text, p_paginas text[])
returns void language plpgsql volatile security definer set search_path = public
as $$
begin
  if auth.uid() is null or not public.e_admin() then raise exception 'sem permissão'; end if;
  if p_paginas is null then
    delete from public.acessos_paginas where email = lower(trim(p_email));
  else
    insert into public.acessos_paginas (email, paginas, atualizado_por, atualizado_em)
    values (lower(trim(p_email)), p_paginas, auth.jwt() ->> 'email', now())
    on conflict (email) do update set paginas = excluded.paginas, atualizado_por = excluded.atualizado_por, atualizado_em = now();
  end if;
end $$;
revoke all on function public.salvar_acesso(text, text[]) from public, anon;
grant execute on function public.salvar_acesso(text, text[]) to authenticated;

-- ============ PARTE 45: Scallia — retorno dos pedidos (webhook: faturado, coletado, entregue, cancelado) ============
-- Uma linha por pedido × marco (o Scallia manda cada marco uma vez). Só número/série/chave da NF, transportadora e data.
create table if not exists public.scallia_eventos (
  pedido         text not null default '',
  marco          text not null,
  nf             text,
  serie          text,
  chave          text,
  transportadora text,
  data_evento    timestamptz,
  recebido_em    timestamptz not null default now(),
  primary key (pedido, marco, nf)
);
alter table public.scallia_eventos alter column nf set default '';
create index if not exists scallia_eventos_nf on public.scallia_eventos (nf, serie);
alter table public.scallia_eventos enable row level security;
revoke all on public.scallia_eventos from anon;
grant select on public.scallia_eventos to authenticated;
drop policy if exists "logados leem" on public.scallia_eventos;
create policy "logados leem" on public.scallia_eventos for select to authenticated using ((select not public.e_sac()));

-- só a função do webhook (service_role) grava
create or replace function public.receber_scallia(linhas jsonb)
returns integer language plpgsql volatile security definer set search_path = public
as $$
declare n integer;
begin
  insert into public.scallia_eventos (pedido, marco, nf, serie, chave, transportadora, data_evento)
  select distinct on (1, 2, 3) * from (
    select coalesce(nullif(x->>'pedido',''), '') p, coalesce(nullif(x->>'marco',''), 'desconhecido') m, coalesce(nullif(x->>'nf',''), '') n,
           nullif(x->>'serie','') s, nullif(x->>'chave','') c, nullif(x->>'transportadora','') t, nullif(x->>'data_evento','')::timestamptz d
    from jsonb_array_elements(linhas) x) z
  on conflict (pedido, marco, nf) do update set serie = coalesce(excluded.serie, scallia_eventos.serie), chave = coalesce(excluded.chave, scallia_eventos.chave),
    transportadora = coalesce(excluded.transportadora, scallia_eventos.transportadora), data_evento = coalesce(excluded.data_evento, scallia_eventos.data_evento), recebido_em = now();
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.receber_scallia(jsonb) from public, anon, authenticated;
grant execute on function public.receber_scallia(jsonb) to service_role;

-- ============ PARTE 46: cópia compartilhada da base (abre mais rápido para todos) ============
-- Pasta privada "copias" no Storage: o 1º login que abre o painel depois de um envio guarda um arquivo
-- compactado com a base; os outros baixam só esse arquivo. Só logins da Logística (SAC não usa).
insert into storage.buckets (id, name, public)
values ('copias', 'copias', false)
on conflict (id) do update set public = false;

drop policy if exists "copias ler" on storage.objects;
drop policy if exists "copias gravar" on storage.objects;
drop policy if exists "copias trocar" on storage.objects;
drop policy if exists "copias apagar" on storage.objects;
create policy "copias ler" on storage.objects for select to authenticated
  using (bucket_id = 'copias' and (select not public.e_sac()));
create policy "copias gravar" on storage.objects for insert to authenticated
  with check (bucket_id = 'copias' and (select not public.e_sac()));
create policy "copias trocar" on storage.objects for update to authenticated
  using (bucket_id = 'copias' and (select not public.e_sac()))
  with check (bucket_id = 'copias' and (select not public.e_sac()));
create policy "copias apagar" on storage.objects for delete to authenticated
  using (bucket_id = 'copias' and (select not public.e_sac()));

-- ============ PARTE 47: Reposição — coluna Grupo da tabela de acompanhamento (Logística, Sac, Faturamento, Projetos) ============
alter table public.reposicoes_tk add column if not exists grupo text;
create or replace function public.importar_reposicoes_tk(linhas jsonb, primeiro boolean, arquivo text, total integer)
returns integer
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Faça login.'; end if;
  if public.e_sac() then raise exception 'O login do SAC só consulta.'; end if;
  if primeiro then
    insert into public.reposicoes_tk_info (id, arquivo, linhas, enviado_por, enviado_em)
    values (1, arquivo, total, auth.jwt() ->> 'email', now())
    on conflict (id) do update set arquivo = excluded.arquivo, linhas = excluded.linhas,
      enviado_por = excluded.enviado_por, enviado_em = excluded.enviado_em;
  end if;
  insert into public.reposicoes_tk (ticket, criado_em, criado_por, via, fila, tipo, motivo, status, transportadora, nf,
    filial, responsavel, atualizado_em, finalizado_em, tempo_resolucao, estagnada, transp_final, transp_redesp, pedido, valor_pedido, grupo)
  select r.ticket, r.criado_em, r.criado_por, r.via, r.fila, r.tipo, r.motivo, r.status, r.transportadora, r.nf,
    r.filial, r.responsavel, r.atualizado_em, r.finalizado_em, r.tempo_resolucao, r.estagnada, r.transp_final, r.transp_redesp, r.pedido, r.valor_pedido, r.grupo
  from jsonb_to_recordset(linhas) as r(ticket text, criado_em timestamp, criado_por text, via text, fila text, tipo text,
    motivo text, status text, transportadora text, nf text, filial text, responsavel text, atualizado_em timestamp,
    finalizado_em timestamp, tempo_resolucao numeric, estagnada text, transp_final text, transp_redesp text, pedido text, valor_pedido numeric, grupo text)
  where r.ticket is not null and r.ticket <> ''
  on conflict (ticket) do update set criado_em = excluded.criado_em, criado_por = excluded.criado_por, via = excluded.via,
    fila = excluded.fila, tipo = excluded.tipo, motivo = excluded.motivo, status = excluded.status,
    transportadora = excluded.transportadora, nf = excluded.nf, filial = excluded.filial, responsavel = excluded.responsavel,
    atualizado_em = excluded.atualizado_em, finalizado_em = excluded.finalizado_em, tempo_resolucao = excluded.tempo_resolucao,
    estagnada = excluded.estagnada, transp_final = excluded.transp_final, transp_redesp = excluded.transp_redesp,
    pedido = excluded.pedido, valor_pedido = excluded.valor_pedido, grupo = excluded.grupo;
  return (select count(*) from public.reposicoes_tk);
end $$;
revoke all on function public.importar_reposicoes_tk(jsonb, boolean, text, integer) from public, anon;
grant execute on function public.importar_reposicoes_tk(jsonb, boolean, text, integer) to authenticated;

-- ============================================================
-- PARTE 48) Reposição: itens/volumes de cada ticket (robô lê o Multi360) + cadastro de volumes (planilha "VOLUMES JADLOG")
create table if not exists public.volumes_cad (
  codigo        text primary key,          -- ex.: 76157.0001
  descricao     text,
  atualizado_em timestamptz default now()
);
create table if not exists public.repo_itens_tk (     -- um registro por ticket lido
  ticket        text primary key,
  lido_em       timestamptz not null default now(),
  fila          text,                      -- fila na hora da leitura
  eventos_ok    boolean,                   -- achou o quadro Reposição em Eventos
  volumes       integer,                   -- "N Volumes" do quadro
  parcial       text,                      -- Parcial / Total
  quando        text,                      -- Antes / Depois da entrega
  pdf_ok        boolean,                   -- leu o PDF da nota (pré-entrega)
  dest_doc      text,                      -- cpf / cnpj (nunca o número nem o nome)
  cobrado_transp text,                     -- transportadora cobrada (CNPJ de transportadora no destinatário)
  erro          text
);
create table if not exists public.repo_itens (        -- um registro por volume do ticket
  ticket  text not null,
  codigo  text not null,
  fonte   text not null default 'eventos',  -- eventos / pdf
  primary key (ticket, codigo)
);
alter table public.volumes_cad enable row level security;
alter table public.repo_itens_tk enable row level security;
alter table public.repo_itens enable row level security;
revoke all on public.volumes_cad, public.repo_itens_tk, public.repo_itens from anon;
grant select, insert, update, delete on public.volumes_cad, public.repo_itens_tk, public.repo_itens to authenticated;
drop policy if exists "logistica le" on public.volumes_cad;
drop policy if exists "logistica grava" on public.volumes_cad;
drop policy if exists "logistica le" on public.repo_itens_tk;
drop policy if exists "logistica grava" on public.repo_itens_tk;
drop policy if exists "logistica le" on public.repo_itens;
drop policy if exists "logistica grava" on public.repo_itens;
create policy "logistica le" on public.volumes_cad for select to authenticated using ((select not public.e_sac()));
create policy "logistica grava" on public.volumes_cad for all to authenticated using ((select not public.e_sac())) with check ((select not public.e_sac()));
create policy "logistica le" on public.repo_itens_tk for select to authenticated using ((select not public.e_sac()));
create policy "logistica grava" on public.repo_itens_tk for all to authenticated using ((select not public.e_sac())) with check ((select not public.e_sac()));
create policy "logistica le" on public.repo_itens for select to authenticated using ((select not public.e_sac()));
create policy "logistica grava" on public.repo_itens for all to authenticated using ((select not public.e_sac())) with check ((select not public.e_sac()));

-- robô lê os tickets em Aguardando entrega 2x por dia (08:00 e 14:00 de Brasília)
create or replace function public._robo_repo_itens()
returns void language plpgsql security definer set search_path = public as $$
declare tk text;
begin
  begin select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null; end;
  if tk is not null then
    perform net.http_post(
      url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-ssw.yml/dispatches',
      headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                    'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
      body := '{"ref":"main","inputs":{"modo":"repo-itens","auto":"1"}}'::jsonb);
  end if;
end $$;
revoke all on function public._robo_repo_itens() from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname = 'robo-repo-itens';
select cron.schedule('robo-repo-itens', '0 11,17 * * *', 'select public._robo_repo_itens()');

-- ============================================================
-- PARTE 49) Barrar entrega: planilha de tickets "Barrar entrega" + conferência do robô (rastreio e portal) + decisão da Logística
create table if not exists public.barrar_entrega (
  nf              text primary key,      -- "1070-35"
  ticket          text,
  transp_pedido   text,                  -- redespacho Promob, senão transportador Promob
  status_intelipost text,
  ticket_criado   timestamp,
  na_planilha     boolean not null default true,
  rastreio        jsonb,                 -- {situacao, fonte, evento, data_evento, transp, achou_palavra}
  portal          jsonb,                 -- {achou, transp, prazo, anotacao, anotacao_por, anotacao_em}
  mesma_transp    boolean,
  sugestao        text,                  -- barrar / nao_barrar / manual
  sugestao_opcao  text,
  sugestao_motivo text,
  conferido_em    timestamptz,
  decisao         text,                  -- barrar / nao_barrar (aprovado por alguém da Logística)
  decisao_opcao   text,
  decisao_motivo  text,
  decisao_por     text,
  decisao_em      timestamptz,
  portal_status   text,                  -- feito / erro
  portal_msg      text,
  portal_em       timestamptz,
  print_path      text                   -- print da anotação (bucket "barrar")
  ,print_rastreio  text                   -- print do rastreio (bucket "barrar")
  ,ticket_status   text                   -- prints no ticket do Multi360: feito / erro
  ,ticket_msg      text
  ,ticket_em       timestamptz
);
create table if not exists public.barrar_info (
  id integer primary key default 1 check (id = 1), arquivo text, linhas integer, enviado_por text, enviado_em timestamptz default now()
);
alter table public.barrar_entrega enable row level security;
alter table public.barrar_info enable row level security;
revoke all on public.barrar_entrega, public.barrar_info from anon;
grant select, insert, update, delete on public.barrar_entrega, public.barrar_info to authenticated;
drop policy if exists "logistica cuida" on public.barrar_entrega;
drop policy if exists "logistica cuida" on public.barrar_info;
create policy "logistica cuida" on public.barrar_entrega for all to authenticated using ((select not public.e_sac())) with check ((select not public.e_sac()));
create policy "logistica cuida" on public.barrar_info for all to authenticated using ((select not public.e_sac())) with check ((select not public.e_sac()));

-- planilha nova: quem saiu da planilha fica fora (na_planilha=false); o que o robô e as pessoas já fizeram fica guardado
create or replace function public.importar_barrar(linhas jsonb, arquivo text)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  update public.barrar_entrega set na_planilha = false where na_planilha is true;
  insert into public.barrar_entrega (nf, ticket, transp_pedido, status_intelipost, ticket_criado, na_planilha)
  select x->>'nf', x->>'ticket', x->>'transp_pedido', x->>'status_intelipost', nullif(x->>'ticket_criado','')::timestamp, true
  from jsonb_array_elements(linhas) x where coalesce(x->>'nf','') <> ''
  on conflict (nf) do update set ticket = excluded.ticket, transp_pedido = excluded.transp_pedido,
    status_intelipost = excluded.status_intelipost, ticket_criado = excluded.ticket_criado, na_planilha = true;
  get diagnostics n = row_count;
  insert into public.barrar_info (id, arquivo, linhas, enviado_por, enviado_em) values (1, arquivo, n, auth.jwt() ->> 'email', now())
  on conflict (id) do update set arquivo = excluded.arquivo, linhas = excluded.linhas, enviado_por = excluded.enviado_por, enviado_em = now();
  return n;
end $$;
revoke all on function public.importar_barrar(jsonb, text) from public, anon;
grant execute on function public.importar_barrar(jsonb, text) to authenticated;

-- botões do painel: "Conferir agora" (modo barrar) e "Mandar para o portal" (modo barrar-portal)
create or replace function public.rodar_robo_barrar(modo text)
returns void language plpgsql security definer set search_path = public as $$
declare tk text;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  if modo not in ('barrar', 'barrar-portal') then raise exception 'Modo inválido.'; end if;
  begin select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null; end;
  if tk is null then raise exception 'Falta o token do robô no Supabase (github_robo_token).'; end if;
  perform net.http_post(
    url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-ssw.yml/dispatches',
    headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                  'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
    body := jsonb_build_object('ref', 'main', 'inputs', jsonb_build_object('modo', modo)));
end $$;
revoke all on function public.rodar_robo_barrar(text) from public, anon;
grant execute on function public.rodar_robo_barrar(text) to authenticated;

-- prints das anotações (privado; só a Logística)
insert into storage.buckets (id, name, public) values ('barrar', 'barrar', false) on conflict (id) do nothing;
drop policy if exists "barrar ler" on storage.objects;
drop policy if exists "barrar gravar" on storage.objects;
drop policy if exists "barrar trocar" on storage.objects;
create policy "barrar ler" on storage.objects for select to authenticated using (bucket_id = 'barrar' and (select not public.e_sac()));
create policy "barrar gravar" on storage.objects for insert to authenticated with check (bucket_id = 'barrar' and (select not public.e_sac()));
create policy "barrar trocar" on storage.objects for update to authenticated using (bucket_id = 'barrar' and (select not public.e_sac()));
-- PARTE 50) Reposições › Falta de volumes: planilha de tickets + robô que olha se a transportadora retornou
--   (no ticket do Multi360: mensagens "Externo" enviadas pelo portal do transportador; no portal: anotações em Reposições › Faltas / Inversões)
create table if not exists public.falta_volumes (
  ticket          text primary key,
  nf              text,                  -- "615-35"
  transp          text,                  -- redespacho se houver, senão a transportadora (da planilha)
  motivo          text,                  -- motivo do ticket (planilha; se vazio, o robô lê no ticket)
  fila            text,
  ticket_criado   timestamp,
  na_planilha     boolean not null default true,
  retorno_360     jsonb,                 -- [{quando, texto}] mensagens da transportadora no ticket (sem o nome de quem escreveu)
  portal          jsonb,                 -- {achou, transp, solicitado, prazo, anotacoes:[{quando, texto}]}
  motivo_ticket   text,
  tem_retorno     boolean,
  ultimo_retorno_em timestamptz,
  conferido_em    timestamptz,
  erro            text
);
create table if not exists public.falta_volumes_info (
  id integer primary key default 1 check (id = 1), arquivo text, linhas integer, enviado_por text, enviado_em timestamptz default now()
);
alter table public.falta_volumes enable row level security;
alter table public.falta_volumes_info enable row level security;
revoke all on public.falta_volumes, public.falta_volumes_info from anon;
grant select, insert, update, delete on public.falta_volumes, public.falta_volumes_info to authenticated;
drop policy if exists "logistica cuida" on public.falta_volumes;
drop policy if exists "logistica cuida" on public.falta_volumes_info;
create policy "logistica cuida" on public.falta_volumes for all to authenticated using ((select not public.e_sac())) with check ((select not public.e_sac()));
create policy "logistica cuida" on public.falta_volumes_info for all to authenticated using ((select not public.e_sac())) with check ((select not public.e_sac()));

create or replace function public.importar_faltas(linhas jsonb, arquivo text)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  update public.falta_volumes set na_planilha = false where na_planilha is true;
  insert into public.falta_volumes (ticket, nf, transp, motivo, fila, ticket_criado, na_planilha)
  select x->>'ticket', nullif(x->>'nf',''), nullif(x->>'transp',''), nullif(x->>'motivo',''), nullif(x->>'fila',''), nullif(x->>'ticket_criado','')::timestamp, true
  from jsonb_array_elements(linhas) x where coalesce(x->>'ticket','') <> ''
  on conflict (ticket) do update set nf = coalesce(excluded.nf, falta_volumes.nf), transp = coalesce(excluded.transp, falta_volumes.transp),
    motivo = coalesce(excluded.motivo, falta_volumes.motivo), fila = excluded.fila, ticket_criado = coalesce(excluded.ticket_criado, falta_volumes.ticket_criado), na_planilha = true;
  get diagnostics n = row_count;
  insert into public.falta_volumes_info (id, arquivo, linhas, enviado_por, enviado_em) values (1, arquivo, n, auth.jwt() ->> 'email', now())
  on conflict (id) do update set arquivo = excluded.arquivo, linhas = excluded.linhas, enviado_por = excluded.enviado_por, enviado_em = now();
  return n;
end $$;
revoke all on function public.importar_faltas(jsonb, text) from public, anon;
grant execute on function public.importar_faltas(jsonb, text) to authenticated;

-- botão "Conferir retornos agora" (modo faltas) — mesmo token do robô
create or replace function public.rodar_robo_faltas()
returns void language plpgsql security definer set search_path = public as $$
declare tk text;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  begin select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null; end;
  if tk is null then raise exception 'Falta o token do robô no Supabase (github_robo_token).'; end if;
  perform net.http_post(
    url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-ssw.yml/dispatches',
    headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                  'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
    body := jsonb_build_object('ref', 'main', 'inputs', jsonb_build_object('modo', 'faltas')));
end $$;
revoke all on function public.rodar_robo_faltas() from public, anon;
grant execute on function public.rodar_robo_faltas() to authenticated;
-- PARTE 51) Preventivo · Fase 1: memória dos pedidos (pedido_mudancas), feriados, dias úteis e tempos reais de entrega
-- Nada do que existe muda: só acrescenta tabelas, gatilhos que ANOTAM mudanças e uma função de cálculo.

-- 1) Memória: uma linha cada vez que um campo de um pedido muda (nunca apaga, nunca altera)
create table if not exists public.pedido_mudancas (
  id      bigserial primary key,
  pedido  text not null,
  campo   text not null,      -- micro_status, status_intelipost, prev_atual, transportadora, redespacho, data_expedicao, emissao_cte, data_entrega, previsao_transp (SSW), previsao_rastreio, evento_transp, situacao_transp
  antes   text,
  depois  text,
  fonte   text,               -- base | ssw | rastreio:<fonte>
  quando  timestamptz not null default now()
);
create index if not exists pedido_mudancas_pc on public.pedido_mudancas (pedido, campo, quando desc);
create index if not exists pedido_mudancas_q on public.pedido_mudancas (quando);
alter table public.pedido_mudancas enable row level security;
revoke all on public.pedido_mudancas from anon;
grant select on public.pedido_mudancas to authenticated;
drop policy if exists "logistica le" on public.pedido_mudancas;
create policy "logistica le" on public.pedido_mudancas for select to authenticated using ((select not public.e_sac()));

create or replace function public._pm_anota(p text, c text, a text, d text, f text, novo boolean)
returns void language plpgsql security definer set search_path = public as $$
declare ult text;
begin
  if p is null then return; end if;
  if novo then   -- linha nova (pedido novo ou base recarregada do zero): compara com o último valor anotado
    select m.depois into ult from public.pedido_mudancas m where m.pedido = p and m.campo = c order by m.quando desc, m.id desc limit 1;
    if found and ult is not distinct from d then return; end if;
    if not found and d is null then return; end if;
    a := ult;
  elsif a is not distinct from d then return; end if;
  insert into public.pedido_mudancas (pedido, campo, antes, depois, fonte) values (p, c, a, d, f);
end $$;
revoke all on function public._pm_anota(text, text, text, text, text, boolean) from public, anon, authenticated;

create or replace function public._pm_base() returns trigger language plpgsql security definer set search_path = public as $$
declare novo boolean := tg_op = 'INSERT';
begin
  perform public._pm_anota(new.pedido, 'micro_status',      case when novo then null else old.micro_status end, new.micro_status, 'base', novo);
  perform public._pm_anota(new.pedido, 'status_intelipost', case when novo then null else old.status_intelipost end, new.status_intelipost, 'base', novo);
  perform public._pm_anota(new.pedido, 'prev_atual',        case when novo then null else old.prev_atual::text end, new.prev_atual::text, 'base', novo);
  perform public._pm_anota(new.pedido, 'transportadora',    case when novo then null else old.transportadora end, new.transportadora, 'base', novo);
  perform public._pm_anota(new.pedido, 'redespacho',        case when novo then null else nullif(old.extra->>'redespacho', '') end, nullif(new.extra->>'redespacho', ''), 'base', novo);
  perform public._pm_anota(new.pedido, 'data_expedicao',    case when novo then null else old.data_expedicao::text end, new.data_expedicao::text, 'base', novo);
  perform public._pm_anota(new.pedido, 'emissao_cte',       case when novo then null else nullif(old.extra->>'emissao_cte', '') end, nullif(new.extra->>'emissao_cte', ''), 'base', novo);
  perform public._pm_anota(new.pedido, 'data_entrega',      case when novo then null else old.data_entrega::text end, new.data_entrega::text, 'base', novo);
  return null;
end $$;
drop trigger if exists pm_base on public.base_pedidos;
create trigger pm_base after insert or update on public.base_pedidos for each row execute function public._pm_base();

create or replace function public._pm_ssw() returns trigger language plpgsql security definer set search_path = public as $$
declare novo boolean := tg_op = 'INSERT';
begin
  if new.previsao is not null then
    perform public._pm_anota(new.pedido, 'previsao_transp', case when novo then null else old.previsao::text end, new.previsao::text, 'ssw', novo);
  end if;
  return null;
end $$;
drop trigger if exists pm_ssw on public.previsao_ssw;
create trigger pm_ssw after insert or update on public.previsao_ssw for each row execute function public._pm_ssw();

create or replace function public._pm_conf() returns trigger language plpgsql security definer set search_path = public as $$
declare novo boolean := tg_op = 'INSERT'; f text := 'rastreio:' || coalesce(new.detalhe->>'fonte', 'ssw');
begin
  perform public._pm_anota(new.pedido, 'evento_transp',
    case when novo then null else nullif(concat_ws(' @ ', old.ultimo_evento, old.data_evento::text), '') end,
    nullif(concat_ws(' @ ', new.ultimo_evento, new.data_evento::text), ''), f, novo);
  perform public._pm_anota(new.pedido, 'situacao_transp', case when novo then null else old.situacao end, new.situacao, f, novo);
  if new.detalhe->>'previsao' is not null then
    perform public._pm_anota(new.pedido, 'previsao_rastreio', case when novo then null else old.detalhe->>'previsao' end, new.detalhe->>'previsao', f, novo);
  end if;
  return null;
end $$;
drop trigger if exists pm_conf on public.conferencia_ssw;
create trigger pm_conf after insert or update on public.conferencia_ssw for each row execute function public._pm_conf();

-- ponto de partida: o micro status atual de cada pedido em aberto, com a data da última atualização na Intelipost (só uma vez)
insert into public.pedido_mudancas (pedido, campo, antes, depois, fonte, quando)
select b.pedido, 'micro_status', null, b.micro_status, 'inicial', coalesce(b.ultima_atualizacao::timestamptz, now())
from public.base_pedidos b
where b.micro_status is not null and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%'
  and not exists (select 1 from public.pedido_mudancas m where m.pedido = b.pedido and m.campo = 'micro_status');

-- 2) Feriados (nacional: uf = ''; estadual: uf; municipal: uf + cidade em maiúsculas sem acento)
create table if not exists public.feriados (
  data   date not null,
  uf     text not null default '',
  cidade text not null default '',
  nome   text,
  primary key (data, uf, cidade)
);
alter table public.feriados enable row level security;
revoke all on public.feriados from anon;
grant select, insert, update, delete on public.feriados to authenticated;
drop policy if exists "todos leem" on public.feriados;
drop policy if exists "logistica cuida" on public.feriados;
create policy "todos leem" on public.feriados for select to authenticated using (true);
create policy "logistica cuida" on public.feriados for all to authenticated using ((select not public.e_sac())) with check ((select not public.e_sac()));
insert into public.feriados (data, uf, cidade, nome) values
  ('2026-01-01','','','Confraternização Universal'), ('2026-02-16','','','Carnaval'), ('2026-02-17','','','Carnaval'), ('2026-04-03','','','Sexta-feira Santa'),
  ('2026-04-21','','','Tiradentes'), ('2026-05-01','','','Dia do Trabalho'), ('2026-06-04','','','Corpus Christi'), ('2026-09-07','','','Independência'),
  ('2026-10-12','','','Nossa Senhora Aparecida'), ('2026-11-02','','','Finados'), ('2026-11-15','','','Proclamação da República'), ('2026-11-20','','','Consciência Negra'),
  ('2026-12-25','','','Natal'),
  ('2027-01-01','','','Confraternização Universal'), ('2027-02-08','','','Carnaval'), ('2027-02-09','','','Carnaval'), ('2027-03-26','','','Sexta-feira Santa'),
  ('2027-04-21','','','Tiradentes'), ('2027-05-01','','','Dia do Trabalho'), ('2027-05-27','','','Corpus Christi'), ('2027-09-07','','','Independência'),
  ('2027-10-12','','','Nossa Senhora Aparecida'), ('2027-11-02','','','Finados'), ('2027-11-15','','','Proclamação da República'), ('2027-11-20','','','Consciência Negra'),
  ('2027-12-25','','','Natal'),
  ('2026-07-09','SP','','Revolução Constitucionalista'), ('2027-07-09','SP','','Revolução Constitucionalista'),
  ('2026-04-23','RJ','','São Jorge'), ('2027-04-23','RJ','','São Jorge'),
  ('2026-07-02','BA','','Independência da Bahia'), ('2027-07-02','BA','','Independência da Bahia'),
  ('2026-09-20','RS','','Revolução Farroupilha'), ('2027-09-20','RS','','Revolução Farroupilha'),
  ('2026-03-25','CE','','Data Magna do Ceará'), ('2027-03-25','CE','','Data Magna do Ceará'),
  ('2026-12-19','PR','','Emancipação do Paraná'), ('2027-12-19','PR','','Emancipação do Paraná'),
  ('2026-09-05','AM','','Elevação do Amazonas'), ('2027-09-05','AM','','Elevação do Amazonas'),
  ('2026-08-15','PA','','Adesão do Pará'), ('2027-08-15','PA','','Adesão do Pará'),
  ('2026-01-25','SP','SAO PAULO','Aniversário de São Paulo'), ('2027-01-25','SP','SAO PAULO','Aniversário de São Paulo'),
  ('2026-01-20','RJ','RIO DE JANEIRO','São Sebastião'), ('2027-01-20','RJ','RIO DE JANEIRO','São Sebastião')
on conflict do nothing;

create or replace function public._sem_acento(t text) returns text language sql immutable as $$
  select upper(trim(translate(coalesce(t, ''), 'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ', 'aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC')))
$$;
-- dias úteis entre a (exclusive) e b (inclusive), sem sábado, domingo e feriados do destino
create or replace function public.dias_uteis(a date, b date, uf text default '', cidade text default '')
returns integer language sql stable set search_path = public as $$
  select case when a is null or b is null then null
              when b < a then -(select count(*) from generate_series(b + 1, a, interval '1 day') g(d)
                                 where extract(isodow from g.d) < 6 and not exists (select 1 from public.feriados f where f.data = g.d::date and (f.uf = '' or (f.uf = upper(coalesce($3, '')) and (f.cidade = '' or f.cidade = public._sem_acento($4))))))::int
              else (select count(*) from generate_series(a + 1, b, interval '1 day') g(d)
                     where extract(isodow from g.d) < 6 and not exists (select 1 from public.feriados f where f.data = g.d::date and (f.uf = '' or (f.uf = upper(coalesce($3, '')) and (f.cidade = '' or f.cidade = public._sem_acento($4))))))::int end
$$;
grant execute on function public.dias_uteis(date, date, text, text) to authenticated;

-- 3) Tempos reais por transportadora efetiva (redespacho, senão transportadora) × UF × cidade, das entregas dos últimos 3 meses
create table if not exists public.tempos_referencia (
  trecho       text not null,     -- expedicao_entrega | cte_entrega | criacao_expedicao | expedicao_cte
  transp       text not null,
  uf           text not null default '',
  cidade       text not null default '',
  n            integer not null,
  p50          numeric, p80 numeric, p90 numeric, media numeric,
  no_prazo     numeric,           -- % entregue até a promessa original (só no trecho expedicao_entrega)
  periodo_de   date, periodo_ate date,
  calculado_em timestamptz not null default now(),
  primary key (trecho, transp, uf, cidade)
);
alter table public.tempos_referencia enable row level security;
revoke all on public.tempos_referencia from anon;
grant select on public.tempos_referencia to authenticated;
drop policy if exists "logistica le" on public.tempos_referencia;
create policy "logistica le" on public.tempos_referencia for select to authenticated using ((select not public.e_sac()));

create or replace function public._data_ok(t text) returns date language plpgsql immutable as $$
begin return case when t ~ '^\d{4}-\d{2}-\d{2}' then left(t, 10)::date else null end; exception when others then return null; end $$;
create or replace function public._transp_efetiva(t text, redesp text) returns text language sql immutable as $$
  select case when x ~* 'tempo\s*justo|^vm\M|vm transp' then 'VM TRANSPORTES / TEMPO JUSTO' else x end
  from (select upper(trim(coalesce(nullif(trim(coalesce(redesp, '')), ''), nullif(trim(coalesce(t, '')), ''), '(SEM TRANSPORTADORA)'))) as x) s
$$;

create or replace function public.recalcular_tempos()
returns integer language plpgsql security definer set search_path = public set statement_timeout = '300s' as $$
declare n integer; ate date := current_date; de date := current_date - 92;
begin
  if auth.uid() is not null and public.e_sac() then raise exception 'Sem permissão.'; end if;
  create temp table _ent on commit drop as
    select public._transp_efetiva(b.transportadora, b.extra->>'redespacho') as transp, coalesce(nullif(upper(trim(coalesce(b.uf, ''))), ''), '?') as uf, coalesce(nullif(public._sem_acento(b.cidade), ''), '?') as cidade,
           b.data_criacao, b.data_expedicao, public._data_ok(b.extra->>'emissao_cte') as cte, b.data_entrega, b.prev_original
    from public.base_pedidos b
    where b.data_entrega between de and ate and coalesce(b.status_intelipost, '') ilike 'entregue%';
  create temp table _t on commit drop as
    select 'expedicao_entrega'::text as trecho, transp, uf, cidade, public.dias_uteis(data_expedicao, data_entrega, uf, cidade) as d, (data_entrega <= prev_original) as ok from _ent where data_expedicao is not null and data_expedicao <= data_entrega
    union all select 'cte_entrega', transp, uf, cidade, public.dias_uteis(cte, data_entrega, uf, cidade), null from _ent where cte is not null and cte <= data_entrega
    union all select 'criacao_expedicao', transp, uf, cidade, public.dias_uteis(data_criacao, data_expedicao, uf, cidade), null from _ent where data_criacao is not null and data_expedicao is not null and data_criacao <= data_expedicao
    union all select 'expedicao_cte', transp, uf, cidade, public.dias_uteis(data_expedicao, cte, uf, cidade), null from _ent where data_expedicao is not null and cte is not null and data_expedicao <= cte;
  delete from public.tempos_referencia where true;
  insert into public.tempos_referencia (trecho, transp, uf, cidade, n, p50, p80, p90, media, no_prazo, periodo_de, periodo_ate, calculado_em)
  select trecho, transp, coalesce(uf, ''), coalesce(cidade, ''), count(*),
         round(percentile_cont(0.5) within group (order by d)::numeric, 1), round(percentile_cont(0.8) within group (order by d)::numeric, 1),
         round(percentile_cont(0.9) within group (order by d)::numeric, 1), round(avg(d)::numeric, 1),
         case when count(ok) > 0 then round(100.0 * count(*) filter (where ok) / count(ok), 1) end, de, ate, now()
  from _t group by grouping sets ((trecho, transp), (trecho, transp, uf), (trecho, transp, uf, cidade));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.recalcular_tempos() from public, anon;
grant execute on function public.recalcular_tempos() to authenticated;
-- recalcula todo dia às 06:30 (Brasília)
select cron.unschedule(jobid) from cron.job where jobname = 'tempos-referencia';
select cron.schedule('tempos-referencia', '30 9 * * *', 'select public.recalcular_tempos()');
select public.recalcular_tempos();

-- PARTE 52) Reposições › Filas atualizadas e ocorrências
--   filas_tk: tickets EM ABERTO da tabela de acompanhamento (todas as filas, não só reposição). Cada envio substitui o anterior.
--   fila_responsavel: quem cuida de cada fila (a Logística edita no painel; muda de um dia para o outro).
--   ocorrencias_tk: aba Ocorrências do detalhamento de tickets (ou a planilha de ocorrências). Cada envio substitui o anterior.
--   Nome de quem escreveu a última mensagem NÃO é guardado.
create table if not exists public.filas_tk (
  ticket        text primary key,
  nf            text,
  pedido        text,
  grupo         text,
  canal         text,
  fila          text,
  tipo          text,
  motivo        text,
  status        text,
  transportadora text,          -- redespacho, se houver; senão a final
  criado_em     timestamp,
  atualizado_em timestamp       -- Data da Última Atualização
);
create table if not exists public.filas_tk_info (
  id integer primary key default 1 check (id = 1), arquivo text, linhas integer, enviado_por text, enviado_em timestamptz default now()
);
create table if not exists public.fila_responsavel (
  fila          text primary key,
  responsavel   text,
  atualizado_por text,
  atualizado_em timestamptz not null default now()
);
create table if not exists public.ocorrencias_tk (
  id            bigserial primary key,
  nf            text,
  transportador text,
  criado_em     timestamp,
  motivo        text,
  status        text,
  operacao      text,
  canal         text,
  solicitante   text,           -- Último Solicitante (Multimoveis / Transportador)
  mensagem      text,           -- Última Mensagem (até 500 letras)
  mensagem_em   timestamp,
  status_macro  text,
  status_micro  text,
  dias_arquivo  integer         -- "Dias sem atualização" da planilha, quando vier
);
create index if not exists ocorrencias_tk_nf on public.ocorrencias_tk (nf);
create table if not exists public.ocorrencias_tk_info (
  id integer primary key default 1 check (id = 1), arquivo text, linhas integer, enviado_por text, enviado_em timestamptz default now()
);
alter table public.filas_tk enable row level security;
alter table public.filas_tk_info enable row level security;
alter table public.fila_responsavel enable row level security;
alter table public.ocorrencias_tk enable row level security;
alter table public.ocorrencias_tk_info enable row level security;
revoke all on public.filas_tk, public.filas_tk_info, public.fila_responsavel, public.ocorrencias_tk, public.ocorrencias_tk_info from anon;
grant select on public.filas_tk, public.filas_tk_info, public.ocorrencias_tk, public.ocorrencias_tk_info to authenticated;
grant select, insert, update, delete on public.fila_responsavel to authenticated;
drop policy if exists "logistica le" on public.filas_tk;
drop policy if exists "logistica le" on public.filas_tk_info;
drop policy if exists "logistica le" on public.ocorrencias_tk;
drop policy if exists "logistica le" on public.ocorrencias_tk_info;
drop policy if exists "logistica cuida" on public.fila_responsavel;
create policy "logistica le" on public.filas_tk for select to authenticated using ((select not public.e_sac()));
create policy "logistica le" on public.filas_tk_info for select to authenticated using ((select not public.e_sac()));
create policy "logistica le" on public.ocorrencias_tk for select to authenticated using ((select not public.e_sac()));
create policy "logistica le" on public.ocorrencias_tk_info for select to authenticated using ((select not public.e_sac()));
create policy "logistica cuida" on public.fila_responsavel for all to authenticated using ((select not public.e_sac())) with check ((select not public.e_sac()));

create or replace function public.importar_filas_tk(linhas jsonb, limpar boolean, arquivo text, total integer)
returns integer language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  if limpar then
    delete from public.filas_tk where true;
    insert into public.filas_tk_info (id, arquivo, linhas, enviado_por, enviado_em) values (1, arquivo, total, auth.jwt() ->> 'email', now())
    on conflict (id) do update set arquivo = excluded.arquivo, linhas = excluded.linhas, enviado_por = excluded.enviado_por, enviado_em = now();
  end if;
  insert into public.filas_tk (ticket, nf, pedido, grupo, canal, fila, tipo, motivo, status, transportadora, criado_em, atualizado_em)
  select r.ticket, r.nf, r.pedido, r.grupo, r.canal, r.fila, r.tipo, r.motivo, r.status, r.transportadora, r.criado_em, r.atualizado_em
  from jsonb_to_recordset(linhas) as r(ticket text, nf text, pedido text, grupo text, canal text, fila text, tipo text, motivo text, status text,
                                       transportadora text, criado_em timestamp, atualizado_em timestamp)
  where coalesce(r.ticket, '') <> ''
  on conflict (ticket) do update set nf = excluded.nf, pedido = excluded.pedido, grupo = excluded.grupo, canal = excluded.canal, fila = excluded.fila,
    tipo = excluded.tipo, motivo = excluded.motivo, status = excluded.status, transportadora = excluded.transportadora,
    criado_em = excluded.criado_em, atualizado_em = excluded.atualizado_em;
  return (select count(*) from public.filas_tk);
end $$;
revoke all on function public.importar_filas_tk(jsonb, boolean, text, integer) from public, anon;
grant execute on function public.importar_filas_tk(jsonb, boolean, text, integer) to authenticated;

create or replace function public.importar_ocorrencias_tk(linhas jsonb, limpar boolean, arquivo text, total integer)
returns integer language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  if limpar then
    delete from public.ocorrencias_tk where true;
    insert into public.ocorrencias_tk_info (id, arquivo, linhas, enviado_por, enviado_em) values (1, arquivo, total, auth.jwt() ->> 'email', now())
    on conflict (id) do update set arquivo = excluded.arquivo, linhas = excluded.linhas, enviado_por = excluded.enviado_por, enviado_em = now();
  end if;
  insert into public.ocorrencias_tk (nf, transportador, criado_em, motivo, status, operacao, canal, solicitante, mensagem, mensagem_em, status_macro, status_micro, dias_arquivo)
  select r.nf, r.transportador, r.criado_em, r.motivo, r.status, r.operacao, r.canal, r.solicitante, left(r.mensagem, 500), r.mensagem_em, r.status_macro, r.status_micro, r.dias_arquivo
  from jsonb_to_recordset(linhas) as r(nf text, transportador text, criado_em timestamp, motivo text, status text, operacao text, canal text, solicitante text,
                                       mensagem text, mensagem_em timestamp, status_macro text, status_micro text, dias_arquivo integer)
  where coalesce(r.nf, '') <> '';
  return (select count(*) from public.ocorrencias_tk);
end $$;
revoke all on function public.importar_ocorrencias_tk(jsonb, boolean, text, integer) from public, anon;
grant execute on function public.importar_ocorrencias_tk(jsonb, boolean, text, integer) to authenticated;

-- PARTE 53) Falta de volumes: data prometida pela transportadora + anotações da Logística, com histórico de cada alteração
alter table public.falta_volumes add column if not exists data_prometida date;
alter table public.falta_volumes add column if not exists anotacao text;
alter table public.falta_volumes add column if not exists editado_por text;
alter table public.falta_volumes add column if not exists editado_em timestamptz;

create table if not exists public.falta_volumes_hist (
  id      bigserial primary key,
  ticket  text not null,
  campo   text not null,     -- data_prometida | anotacao
  antes   text,
  depois  text,
  por     text,
  quando  timestamptz not null default now()
);
create index if not exists falta_volumes_hist_tk on public.falta_volumes_hist (ticket, quando desc);
alter table public.falta_volumes_hist enable row level security;
revoke all on public.falta_volumes_hist from anon;
grant select on public.falta_volumes_hist to authenticated;
drop policy if exists "logistica le" on public.falta_volumes_hist;
create policy "logistica le" on public.falta_volumes_hist for select to authenticated using ((select not public.e_sac()));

create or replace function public._fv_anota()
returns trigger language plpgsql security definer set search_path = public as $$
declare quem text := nullif(coalesce(auth.jwt() ->> 'email', ''), '');
begin
  if new.data_prometida is distinct from old.data_prometida then
    insert into public.falta_volumes_hist (ticket, campo, antes, depois, por) values (new.ticket, 'data_prometida', old.data_prometida::text, new.data_prometida::text, quem);
    new.editado_por := quem; new.editado_em := now();
  end if;
  if new.anotacao is distinct from old.anotacao then
    insert into public.falta_volumes_hist (ticket, campo, antes, depois, por) values (new.ticket, 'anotacao', old.anotacao, new.anotacao, quem);
    new.editado_por := quem; new.editado_em := now();
  end if;
  return new;
end $$;
drop trigger if exists fv_anota on public.falta_volumes;
create trigger fv_anota before update on public.falta_volumes for each row execute function public._fv_anota();

-- PARTE 54) Mantém viva a sessão do robô na Intelipost (a Intelipost derruba depois de 240 min sem uso e pede o código de novo).
-- De 2 em 2 horas o Supabase chama o robô no modo "manter": ele só abre a Intelipost com a sessão guardada e guarda de novo.
-- Se a sessão já tiver caído, ele NÃO pede código fora de hora: deixa um aviso no painel e o código é pedido no próximo envio.
create or replace function public._robo_intelipost_manter()
returns void language plpgsql security definer set search_path = public as $$
declare tk text;
begin
  begin select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null; end;
  if tk is not null then
    perform net.http_post(
      url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-intelipost.yml/dispatches',
      headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                    'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
      body := '{"ref":"main","inputs":{"modo":"manter"}}'::jsonb);
  end if;
end $$;
revoke all on function public._robo_intelipost_manter() from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname = 'robo-intelipost-manter';
select cron.schedule('robo-intelipost-manter', '15 */2 * * *', 'select public._robo_intelipost_manter()');

-- PARTE 55) Fila Aguardando entrega (AE e AT): o robô roda SÓ quando alguém clica em "Rodar o robô agora".
-- Antes ele também era chamado sozinho ao subir o relatório. Agora subir o relatório só guarda os tickets.
drop trigger if exists chamar_robo_aguardando on public.aguardando_info;
create or replace function public.rodar_robo_aguardando()
returns void language plpgsql security definer set search_path = public as $$
declare tk text;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  begin select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null; end;
  if tk is null then raise exception 'Falta o token do robô no Supabase (github_robo_token).'; end if;
  perform net.http_post(
    url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-ssw.yml/dispatches',
    headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                  'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
    body := '{"ref":"main","inputs":{"modo":"aguardando"}}'::jsonb);
end $$;
revoke all on function public.rodar_robo_aguardando() from public, anon;
grant execute on function public.rodar_robo_aguardando() to authenticated;

-- ============================================================
-- PARTE 56) Consulta SAC mais rápida: a consulta antiga passava do tempo (statement timeout) e a tela ficava em "Carregando…".
--   Filtra primeiro (vencidos, hoje e amanhã), calcula a chave da nota só desses e devolve tudo numa chamada só.
create or replace function public.consultar_sac_json()
returns jsonb language sql stable security definer set search_path = public
as $$
  with lim as (select (now() at time zone 'America/Sao_Paulo')::date + 1 as d),
  x as materialized (
    select b.pedido, b.nf, b.canal, b.transportadora, b.micro_status, coalesce(b.prev_original, b.prev_atual) as prometido,
           t.nova_data, t.observacao, t.atualizado_em, b.link_rastreio
    from public.base_pedidos b
    left join public.tratativas t on t.pedido = b.pedido
    cross join lim
    where auth.uid() is not null
      and (coalesce(b.prev_original, b.prev_atual) <= lim.d or t.nova_data <= lim.d)
  ),
  y as materialized (
    select x.*, public.chave_nf(x.nf) as k from x
    where not exists (select 1 from public.intelipost_fechados f where f.pedido = x.pedido)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'pedido', y.pedido, 'nf', y.nf, 'canal', y.canal, 'transportadora', y.transportadora, 'micro_status', y.micro_status,
           'prometido', y.prometido, 'nova_data', y.nova_data, 'observacao', y.observacao, 'atualizado_em', y.atualizado_em, 'link_rastreio', y.link_rastreio,
           'tem_ocorr', d.tem_ocorr, 'ocorr_status', d.ocorr_status, 'ocorr_msg', d.ocorr_msg, 'ocorr_em', d.ocorr_em,
           'tem_repo', d.tem_repo, 'repo_ticket', d.repo_ticket, 'repo_fila', d.repo_fila, 'repo_nf', d.repo_nf) order by y.pedido), '[]'::jsonb)
  from y left join public.detalhe_nf d on d.nf = y.k
$$;
revoke all on function public.consultar_sac_json() from public, anon;
grant execute on function public.consultar_sac_json() to authenticated;

-- ============================================================
-- PARTE 57) Consulta SAC: só pedidos EM ABERTO pela base (igual ao Preventivo: tira status Entregue/Cancelado da planilha base).
--   Sem esse filtro vinham também os entregues dos últimos meses (mais de 8 mil linhas) e a consulta passava do tempo.
create or replace function public.consultar_sac_json()
returns jsonb language sql stable security definer set search_path = public
as $$
  with lim as (select (now() at time zone 'America/Sao_Paulo')::date + 1 as d),
  x as materialized (
    select b.pedido, b.nf, b.canal, b.transportadora, b.micro_status, coalesce(b.prev_original, b.prev_atual) as prometido,
           t.nova_data, t.observacao, t.atualizado_em, b.link_rastreio
    from public.base_pedidos b
    left join public.tratativas t on t.pedido = b.pedido
    cross join lim
    where auth.uid() is not null
      and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%'
      and (coalesce(b.prev_original, b.prev_atual) <= lim.d or t.nova_data <= lim.d)
  ),
  y as materialized (
    select x.*, public.chave_nf(x.nf) as k from x
    where not exists (select 1 from public.intelipost_fechados f where f.pedido = x.pedido)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'pedido', y.pedido, 'nf', y.nf, 'canal', y.canal, 'transportadora', y.transportadora, 'micro_status', y.micro_status,
           'prometido', y.prometido, 'nova_data', y.nova_data, 'observacao', y.observacao, 'atualizado_em', y.atualizado_em, 'link_rastreio', y.link_rastreio,
           'tem_ocorr', d.tem_ocorr, 'ocorr_status', d.ocorr_status, 'ocorr_msg', d.ocorr_msg, 'ocorr_em', d.ocorr_em,
           'tem_repo', d.tem_repo, 'repo_ticket', d.repo_ticket, 'repo_fila', d.repo_fila, 'repo_nf', d.repo_nf) order by y.pedido), '[]'::jsonb)
  from y left join public.detalhe_nf d on d.nf = y.k
$$;
revoke all on function public.consultar_sac_json() from public, anon;
grant execute on function public.consultar_sac_json() to authenticated;

-- versão antiga (o painel usa se a nova faltar), com o mesmo filtro
drop function if exists public.consultar_sac();
create or replace function public.consultar_sac()
returns table (pedido text, nf text, canal text, transportadora text, micro_status text,
               prometido date, nova_data date, observacao text, atualizado_em timestamptz, link_rastreio text)
language sql stable security definer set search_path = public
as $$
  select b.pedido, b.nf, b.canal, b.transportadora, b.micro_status,
         coalesce(b.prev_original, b.prev_atual), t.nova_data, t.observacao, t.atualizado_em, b.link_rastreio
  from public.base_pedidos b
  left join public.tratativas t on t.pedido = b.pedido
  where auth.uid() is not null
    and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%'
    and not exists (select 1 from public.intelipost_fechados f where f.pedido = b.pedido)
    -- SAC vê só os vencidos, os que vencem hoje e os que vencem amanhã
    and (coalesce(b.prev_original, b.prev_atual) <= (now() at time zone 'America/Sao_Paulo')::date + 1
         or t.nova_data <= (now() at time zone 'America/Sao_Paulo')::date + 1)
  order by b.pedido
$$;
revoke all on function public.consultar_sac() from public, anon;
grant execute on function public.consultar_sac() to authenticated;

-- ============================================================
-- PARTE 58) Consulta SAC em partes de 1000 pedidos (pela ordem do número do pedido, usando o índice).
--   Cada chamada é curta e não passa do tempo limite, mesmo com o banco ocupado pelos robôs.
create or replace function public.consultar_sac_pag(p_depois text default '')
returns table (pedido text, nf text, canal text, transportadora text, micro_status text,
               prometido date, nova_data date, observacao text, atualizado_em timestamptz, link_rastreio text,
               tem_ocorr boolean, ocorr_status text, ocorr_msg text, ocorr_em text, tem_repo boolean, repo_ticket text, repo_fila text, repo_nf text)
language sql stable security definer set search_path = public
as $$
  with x as materialized (
    select b.pedido, b.nf, b.canal, b.transportadora, b.micro_status, coalesce(b.prev_original, b.prev_atual) as prometido,
           t.nova_data, t.observacao, t.atualizado_em, b.link_rastreio
    from public.base_pedidos b
    left join public.tratativas t on t.pedido = b.pedido
    where auth.uid() is not null
      and b.pedido > coalesce(p_depois, '')
      and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%'
      and (coalesce(b.prev_original, b.prev_atual) <= (now() at time zone 'America/Sao_Paulo')::date + 1
           or t.nova_data <= (now() at time zone 'America/Sao_Paulo')::date + 1)
      and not exists (select 1 from public.intelipost_fechados f where f.pedido = b.pedido)
    order by b.pedido
    limit 1000
  )
  select x.pedido, x.nf, x.canal, x.transportadora, x.micro_status, x.prometido, x.nova_data, x.observacao, x.atualizado_em, x.link_rastreio,
         d.tem_ocorr, d.ocorr_status, d.ocorr_msg, d.ocorr_em, d.tem_repo, d.repo_ticket, d.repo_fila, d.repo_nf
  from x left join public.detalhe_nf d on d.nf = public.chave_nf(x.nf)
  order by x.pedido
$$;
revoke all on function public.consultar_sac_pag(text) from public, anon;
grant execute on function public.consultar_sac_pag(text) to authenticated;

-- ============================================================
-- PARTE 59) Consulta SAC rápida de verdade. O diagnóstico mostrou que o banco percorria ~50 mil pedidos já entregues
--   para achar os em aberto. Agora há um índice só dos pedidos em aberto pela data prometida, e a consulta parte dele
--   (e das tratativas com nova data), sem varrer a base inteira.
create index if not exists base_pedidos_sac_abertos on public.base_pedidos ((coalesce(prev_original, prev_atual)))
  where coalesce(status_intelipost, '') not ilike 'entregue%' and coalesce(status_intelipost, '') not ilike 'cancelado%';
create index if not exists tratativas_nova_data on public.tratativas (nova_data);

create or replace function public.consultar_sac_pag(p_depois text default '')
returns table (pedido text, nf text, canal text, transportadora text, micro_status text,
               prometido date, nova_data date, observacao text, atualizado_em timestamptz, link_rastreio text,
               tem_ocorr boolean, ocorr_status text, ocorr_msg text, ocorr_em text, tem_repo boolean, repo_ticket text, repo_fila text, repo_nf text)
language sql stable security definer set search_path = public
as $$
  with lim as (select (now() at time zone 'America/Sao_Paulo')::date + 1 as d),
  cand as (
    select b.pedido from public.base_pedidos b, lim
    where coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%'
      and coalesce(b.prev_original, b.prev_atual) <= lim.d
    union
    select t.pedido from public.tratativas t, lim where t.nova_data <= lim.d
  ),
  x as materialized (
    select b.pedido, b.nf, b.canal, b.transportadora, b.micro_status, coalesce(b.prev_original, b.prev_atual) as prometido,
           t.nova_data, t.observacao, t.atualizado_em, b.link_rastreio
    from cand c
    join public.base_pedidos b on b.pedido = c.pedido
    left join public.tratativas t on t.pedido = b.pedido
    where auth.uid() is not null
      and c.pedido > coalesce(p_depois, '')
      and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%'
      and not exists (select 1 from public.intelipost_fechados f where f.pedido = b.pedido)
    order by b.pedido
    limit 1000
  )
  select x.pedido, x.nf, x.canal, x.transportadora, x.micro_status, x.prometido, x.nova_data, x.observacao, x.atualizado_em, x.link_rastreio,
         d.tem_ocorr, d.ocorr_status, d.ocorr_msg, d.ocorr_em, d.tem_repo, d.repo_ticket, d.repo_fila, d.repo_nf
  from x left join public.detalhe_nf d on d.nf = public.chave_nf(x.nf)
  order by x.pedido
$$;
revoke all on function public.consultar_sac_pag(text) from public, anon;
grant execute on function public.consultar_sac_pag(text) to authenticated;

-- ============================================================
-- PARTE 60) Dropshipping › pedidos desmembrados (um pedido com 2 notas).
--   Relatório paralelo (botão "Subir pedidos desmembrados" no Dropshipping): Ordem de Compra = Pedido Anymarket da base.
--   Cada envio substitui o anterior.
create table if not exists public.drop_desmembrados (
  id            bigserial primary key,
  ordem_compra  text not null,
  chave         text not null,      -- ordem de compra só com letras e números, em maiúsculas (para ligar com o Pedido Anymarket)
  nf            text,
  transportadora text,
  status        text,
  emissao       date
);
create index if not exists drop_desmembrados_chave on public.drop_desmembrados (chave);
create table if not exists public.drop_desmembrados_info (
  id integer primary key default 1 check (id = 1), arquivo text, linhas integer, enviado_por text, enviado_em timestamptz default now()
);
alter table public.drop_desmembrados enable row level security;
alter table public.drop_desmembrados_info enable row level security;
revoke all on public.drop_desmembrados, public.drop_desmembrados_info from anon;
grant select on public.drop_desmembrados, public.drop_desmembrados_info to authenticated;
drop policy if exists "logistica le" on public.drop_desmembrados;
drop policy if exists "logistica le" on public.drop_desmembrados_info;
create policy "logistica le" on public.drop_desmembrados for select to authenticated using ((select not public.e_sac()));
create policy "logistica le" on public.drop_desmembrados_info for select to authenticated using ((select not public.e_sac()));

create or replace function public.importar_desmembrados(linhas jsonb, limpar boolean, arquivo text, total integer)
returns integer language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  if limpar then
    delete from public.drop_desmembrados where true;
    insert into public.drop_desmembrados_info (id, arquivo, linhas, enviado_por, enviado_em) values (1, arquivo, total, auth.jwt() ->> 'email', now())
    on conflict (id) do update set arquivo = excluded.arquivo, linhas = excluded.linhas, enviado_por = excluded.enviado_por, enviado_em = now();
  end if;
  insert into public.drop_desmembrados (ordem_compra, chave, nf, transportadora, status, emissao)
  select r.ordem_compra, r.chave, r.nf, r.transportadora, r.status, r.emissao
  from jsonb_to_recordset(linhas) as r(ordem_compra text, chave text, nf text, transportadora text, status text, emissao date)
  where coalesce(r.chave, '') <> '';
  return (select count(*) from public.drop_desmembrados);
end $$;
revoke all on function public.importar_desmembrados(jsonb, boolean, text, integer) from public, anon;
grant execute on function public.importar_desmembrados(jsonb, boolean, text, integer) to authenticated;


-- ============ PARTE 61: Falta de volumes · dias sem retorno contam da nossa última cobrança no 360 (Externo) ============
alter table public.falta_volumes add column if not exists cobrado_em timestamptz;   -- última mensagem "Externo" da nossa equipe no ticket
notify pgrst, 'reload schema';


-- ============ PARTE 62: Alterar pedidos · o robô da Intelipost só roda quando alguém clica em "Enviar para o robô" ============
-- Colocar pedidos na fila não chama mais o robô sozinho (a troca de notas continua chamando na hora).
drop trigger if exists chamar_robo_datas on public.fila_intelipost;

create or replace function public.rodar_robo_intelipost()
returns void language plpgsql security definer set search_path = public as $$
declare tk text;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  begin select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null; end;
  if tk is null then raise exception 'Falta o token do robô no Supabase (github_robo_token).'; end if;
  perform net.http_post(
    url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-intelipost.yml/dispatches',
    headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                  'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
    body := '{"ref":"main","inputs":{"modo":"real"}}'::jsonb);
end $$;
revoke all on function public.rodar_robo_intelipost() from public, anon;
grant execute on function public.rodar_robo_intelipost() to authenticated;


-- ============ PARTE 63: Dropshipping · desmembrados no formato do relatório Consulta do Promob ============
-- Colunas novas: Pedido (Promob), Item, Descrição e Qtde. A nota passa a ser opcional (vem da base pelo Pedido Promob).
alter table public.drop_desmembrados add column if not exists pedido text;
alter table public.drop_desmembrados add column if not exists item text;
alter table public.drop_desmembrados add column if not exists descricao text;
alter table public.drop_desmembrados add column if not exists qtde numeric;

create or replace function public.importar_desmembrados(linhas jsonb, limpar boolean, arquivo text, total integer)
returns integer language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  if limpar then
    delete from public.drop_desmembrados where true;
    insert into public.drop_desmembrados_info (id, arquivo, linhas, enviado_por, enviado_em) values (1, arquivo, total, auth.jwt() ->> 'email', now())
    on conflict (id) do update set arquivo = excluded.arquivo, linhas = excluded.linhas, enviado_por = excluded.enviado_por, enviado_em = now();
  end if;
  insert into public.drop_desmembrados (ordem_compra, chave, nf, transportadora, status, emissao, pedido, item, descricao, qtde)
  select r.ordem_compra, r.chave, r.nf, r.transportadora, r.status, r.emissao, r.pedido, r.item, r.descricao, r.qtde
  from jsonb_to_recordset(linhas) as r(ordem_compra text, chave text, nf text, transportadora text, status text, emissao date, pedido text, item text, descricao text, qtde numeric)
  where coalesce(r.chave, '') <> '';
  return (select count(*) from public.drop_desmembrados);
end $$;
revoke all on function public.importar_desmembrados(jsonb, boolean, text, integer) from public, anon;
grant execute on function public.importar_desmembrados(jsonb, boolean, text, integer) to authenticated;
notify pgrst, 'reload schema';


-- ============ PARTE 64: Alterar pedidos › Nota não localizada (fila "Nota não localizada (Sem Emissão)" do Multi360) ============
-- Planilha de tickets da fila → robô olha o rastreio de cada nota e executa a ação no ticket:
--   em rastreio → "voltar para o barrar"; entregue → voltar para o barrar + não barrado (Entregue);
--   fora do rastreio e passou do prazo (série 35: 30 dias; 34 e 25: 7 dias úteis desde a criação do ticket) → "seguir para cancelamento".
-- Histórico: as notas nunca são apagadas (na_planilha = false quando saem da planilha). Depois do cancelamento o robô
-- continua olhando o rastreio e avisa se aparecer CT-e.
create table if not exists public.nao_localizada (
  nf               text primary key,        -- "1070-35"
  ticket           text,
  serie            text,
  transp_pedido    text,                    -- redespacho Promob, senão transportador Promob
  transp_ticket    text,                    -- "Transportadora do Ticket" da planilha (se vier)
  status_intelipost text,
  canal            text,
  motivo           text,
  ticket_criado    timestamp,
  na_planilha      boolean not null default true,
  primeira_vez     timestamptz default now(),
  ultima_planilha  timestamptz default now(),
  rastreio         jsonb,                   -- {situacao, fonte, evento, data_evento, transp, alvo}
  conferido_em     timestamptz,
  sugestao         text,                    -- voltar_barrar / entregue / cancelar / aguardar / manual
  sugestao_motivo  text,
  prazo_ate        date,                    -- até quando espera aparecer no rastreio
  segurar          boolean default false,   -- a Logística pediu para o robô não mexer
  acao             text,                    -- ação executada no ticket: voltar_barrar / entregue / cancelar
  acao_status      text,                    -- feito / erro / teste
  acao_msg         text,
  acao_em          timestamptz,
  print_rastreio   text,                    -- print do rastreio (bucket "barrar")
  cte_depois       jsonb,                   -- rastreio que apareceu DEPOIS do cancelamento
  cte_alerta_em    timestamptz,
  cte_visto_por    text,
  cte_visto_em     timestamptz
);
create index if not exists nao_localizada_planilha on public.nao_localizada (na_planilha);
create table if not exists public.nao_localizada_info (
  id integer primary key default 1 check (id = 1), arquivo text, linhas integer, enviado_por text, enviado_em timestamptz default now()
);
alter table public.nao_localizada enable row level security;
alter table public.nao_localizada_info enable row level security;
revoke all on public.nao_localizada, public.nao_localizada_info from anon;
grant select, insert, update, delete on public.nao_localizada, public.nao_localizada_info to authenticated;
drop policy if exists "logistica cuida" on public.nao_localizada;
drop policy if exists "logistica cuida" on public.nao_localizada_info;
create policy "logistica cuida" on public.nao_localizada for all to authenticated using ((select not public.e_sac())) with check ((select not public.e_sac()));
create policy "logistica cuida" on public.nao_localizada_info for all to authenticated using ((select not public.e_sac())) with check ((select not public.e_sac()));

create or replace function public.importar_nao_localizada(linhas jsonb, arquivo text)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  update public.nao_localizada set na_planilha = false where na_planilha is true;
  insert into public.nao_localizada (nf, ticket, serie, transp_pedido, transp_ticket, status_intelipost, canal, motivo, ticket_criado, na_planilha, ultima_planilha)
  select x->>'nf', x->>'ticket', x->>'serie', x->>'transp_pedido', nullif(x->>'transp_ticket',''), x->>'status_intelipost', x->>'canal', x->>'motivo',
         nullif(x->>'ticket_criado','')::timestamp, true, now()
  from jsonb_array_elements(linhas) x where coalesce(x->>'nf','') <> ''
  on conflict (nf) do update set ticket = excluded.ticket, serie = excluded.serie, transp_pedido = excluded.transp_pedido, transp_ticket = excluded.transp_ticket,
    status_intelipost = excluded.status_intelipost, canal = excluded.canal, motivo = excluded.motivo, ticket_criado = excluded.ticket_criado,
    na_planilha = true, ultima_planilha = now(),
    -- ticket que voltou para a fila depois de uma ação: o robô olha de novo
    acao = case when public.nao_localizada.acao_status = 'feito' and public.nao_localizada.ticket is distinct from excluded.ticket then null else public.nao_localizada.acao end,
    acao_status = case when public.nao_localizada.acao_status = 'feito' and public.nao_localizada.ticket is distinct from excluded.ticket then null else public.nao_localizada.acao_status end;
  get diagnostics n = row_count;
  insert into public.nao_localizada_info (id, arquivo, linhas, enviado_por, enviado_em) values (1, arquivo, n, auth.jwt() ->> 'email', now())
  on conflict (id) do update set arquivo = excluded.arquivo, linhas = excluded.linhas, enviado_por = excluded.enviado_por, enviado_em = now();
  return n;
end $$;
revoke all on function public.importar_nao_localizada(jsonb, text) from public, anon;
grant execute on function public.importar_nao_localizada(jsonb, text) to authenticated;

-- botão "Rodar o robô" (modo naoloc) e "Teste sem salvar" (naoloc-teste)
create or replace function public.rodar_robo_naoloc(modo text)
returns void language plpgsql security definer set search_path = public as $$
declare tk text;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  if modo not in ('naoloc', 'naoloc-teste') then raise exception 'Modo inválido.'; end if;
  begin select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null; end;
  if tk is null then raise exception 'Falta o token do robô no Supabase (github_robo_token).'; end if;
  perform net.http_post(
    url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-ssw.yml/dispatches',
    headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                  'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
    body := jsonb_build_object('ref', 'main', 'inputs', jsonb_build_object('modo', modo)));
end $$;
revoke all on function public.rodar_robo_naoloc(text) from public, anon;
grant execute on function public.rodar_robo_naoloc(text) to authenticated;
notify pgrst, 'reload schema';
-- ============================================================
-- PARTE 65) Reposição: SLA de cada ticket lido no Multi360 (Detalhes do SLA) + histórico de cada leitura (pedido da Brenda, 24/11/2026)
create table if not exists public.repo_sla (
  ticket       text primary key,
  fila         text,
  situacao     text,          -- DENTRO DO PRAZO / EXPIRADO / AINDA NÃO DEFINIDO ...
  inicio       timestamptz,
  prazo_360    timestamptz,   -- prazo do 360 (horas corridas)
  horas        numeric,
  restante     text,
  lido_em      timestamptz not null default now(),
  erro         text
);
create table if not exists public.repo_sla_hist (
  id           bigserial primary key,
  ticket       text not null,
  fila         text,
  situacao     text,
  inicio       timestamptz,
  prazo_360    timestamptz,
  horas        numeric,
  lido_em      timestamptz not null default now()
);
create index if not exists repo_sla_hist_ticket on public.repo_sla_hist (ticket, lido_em);
alter table public.repo_sla enable row level security;
alter table public.repo_sla_hist enable row level security;
revoke all on public.repo_sla, public.repo_sla_hist from anon;
grant select, insert, update, delete on public.repo_sla to authenticated;
grant select, insert on public.repo_sla_hist to authenticated;
grant usage, select on sequence public.repo_sla_hist_id_seq to authenticated;
drop policy if exists "logistica le" on public.repo_sla;
drop policy if exists "logistica grava" on public.repo_sla;
drop policy if exists "logistica le" on public.repo_sla_hist;
drop policy if exists "logistica grava" on public.repo_sla_hist;
create policy "logistica le" on public.repo_sla for select to authenticated using ((select not public.e_sac()));
create policy "logistica grava" on public.repo_sla for all to authenticated using ((select not public.e_sac())) with check ((select not public.e_sac()));
create policy "logistica le" on public.repo_sla_hist for select to authenticated using ((select not public.e_sac()));
create policy "logistica grava" on public.repo_sla_hist for insert to authenticated with check ((select not public.e_sac()));

-- robô lê o SLA dos tickets em aberto 2x por dia (08:30 e 14:30 de Brasília)
create or replace function public._robo_repo_sla()
returns void language plpgsql security definer set search_path = public as $$
declare tk text;
begin
  begin select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null; end;
  if tk is not null then
    perform net.http_post(
      url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-ssw.yml/dispatches',
      headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                    'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
      body := '{"ref":"main","inputs":{"modo":"repo-sla","auto":"1"}}'::jsonb);
  end if;
end $$;
revoke all on function public._robo_repo_sla() from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname = 'robo-repo-sla';
select cron.schedule('robo-repo-sla', '30 11,17 * * *', 'select public._robo_repo_sla()');

-- ============ PARTE 66: Reposição — coluna "Qtd Fora do SLA" da tabela de acompanhamento (Monitoramento de SLA, todos os casos) ============
alter table public.reposicoes_tk add column if not exists qtd_fora_sla numeric;
create or replace function public.importar_reposicoes_tk(linhas jsonb, primeiro boolean, arquivo text, total integer)
returns integer
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Faça login.'; end if;
  if public.e_sac() then raise exception 'O login do SAC só consulta.'; end if;
  if primeiro then
    insert into public.reposicoes_tk_info (id, arquivo, linhas, enviado_por, enviado_em)
    values (1, arquivo, total, auth.jwt() ->> 'email', now())
    on conflict (id) do update set arquivo = excluded.arquivo, linhas = excluded.linhas,
      enviado_por = excluded.enviado_por, enviado_em = excluded.enviado_em;
  end if;
  insert into public.reposicoes_tk (ticket, criado_em, criado_por, via, fila, tipo, motivo, status, transportadora, nf,
    filial, responsavel, atualizado_em, finalizado_em, tempo_resolucao, estagnada, transp_final, transp_redesp, pedido, valor_pedido, grupo, qtd_fora_sla)
  select r.ticket, r.criado_em, r.criado_por, r.via, r.fila, r.tipo, r.motivo, r.status, r.transportadora, r.nf,
    r.filial, r.responsavel, r.atualizado_em, r.finalizado_em, r.tempo_resolucao, r.estagnada, r.transp_final, r.transp_redesp, r.pedido, r.valor_pedido, r.grupo, r.qtd_fora_sla
  from jsonb_to_recordset(linhas) as r(ticket text, criado_em timestamp, criado_por text, via text, fila text, tipo text,
    motivo text, status text, transportadora text, nf text, filial text, responsavel text, atualizado_em timestamp,
    finalizado_em timestamp, tempo_resolucao numeric, estagnada text, transp_final text, transp_redesp text, pedido text, valor_pedido numeric, grupo text, qtd_fora_sla numeric)
  where r.ticket is not null and r.ticket <> ''
  on conflict (ticket) do update set criado_em = excluded.criado_em, criado_por = excluded.criado_por, via = excluded.via,
    fila = excluded.fila, tipo = excluded.tipo, motivo = excluded.motivo, status = excluded.status,
    transportadora = excluded.transportadora, nf = excluded.nf, filial = excluded.filial, responsavel = excluded.responsavel,
    atualizado_em = excluded.atualizado_em, finalizado_em = excluded.finalizado_em, tempo_resolucao = excluded.tempo_resolucao,
    estagnada = excluded.estagnada, transp_final = excluded.transp_final, transp_redesp = excluded.transp_redesp,
    pedido = excluded.pedido, valor_pedido = excluded.valor_pedido, grupo = excluded.grupo, qtd_fora_sla = excluded.qtd_fora_sla;
  return (select count(*) from public.reposicoes_tk);
end $$;
revoke all on function public.importar_reposicoes_tk(jsonb, boolean, text, integer) from public, anon;
grant execute on function public.importar_reposicoes_tk(jsonb, boolean, text, integer) to authenticated;

-- ============ PARTE 67: Troca de notas — PDF da nova NF no chat (Comentário Público) + anotação no portal do transportador (Reposições › Pré Entrega) ============
alter table public.troca_notas add column if not exists portal_anot_status text;   -- feito | ja_tinha | nao_achou | erro (vazio = falta anotar)
alter table public.troca_notas add column if not exists portal_anot_em timestamptz;
alter table public.troca_notas add column if not exists portal_anot_msg text;
alter table public.troca_notas add column if not exists chat_pdf_status text;      -- feito | ja_tinha | sem_pdf | erro: PDF da nova NF no Comentário Público do ticket
alter table public.troca_notas add column if not exists chat_pdf_em timestamptz;
alter table public.troca_notas add column if not exists chat_pdf_msg text;
-- robô anota no portal 3x por dia (09:00, 13:00 e 17:00 de Brasília), só as trocas feitas que ainda não têm a anotação
create or replace function public._robo_anota_portal()
returns void language plpgsql security definer set search_path = public as $$
declare tk text;
begin
  begin select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null; end;
  if tk is not null then
    perform net.http_post(
      url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-ssw.yml/dispatches',
      headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                    'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
      body := '{"ref":"main","inputs":{"modo":"anota-portal","auto":"1"}}'::jsonb);
  end if;
end $$;
revoke all on function public._robo_anota_portal() from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname = 'robo-anota-portal';
select cron.schedule('robo-anota-portal', '0 12,16,20 * * 1-5', 'select public._robo_anota_portal()');

-- parte 68: contatos das transportadoras (WhatsApp / e-mail) para a cobrança em Retornos
create table if not exists public.transp_contatos (
  transportadora text primary key,
  whatsapp text,
  emails text,
  cc text,
  atualizado_por text,
  atualizado_em timestamptz default now()
);
alter table public.transp_contatos enable row level security;
revoke all on public.transp_contatos from anon;
grant select, insert, update, delete on public.transp_contatos to authenticated;
drop policy if exists "logistica cuida" on public.transp_contatos;
create policy "logistica cuida" on public.transp_contatos for all to authenticated
  using ((select not public.e_sac())) with check ((select not public.e_sac()));

-- parte 69: Barrar entrega › quadrinhos de cobrança: botão "✓ OK, enviei" por transportadora
alter table public.barrar_entrega add column if not exists cobrado_em timestamptz;
alter table public.barrar_entrega add column if not exists cobrado_por text;

-- parte 70: Nota não localizada — robô olha o rastreio todo dia (8h de Brasília), além do botão "Rodar o robô"
create or replace function public._robo_naoloc()
returns void language plpgsql security definer set search_path = public as $$
declare tk text;
begin
  begin select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null; end;
  if tk is not null then
    perform net.http_post(
      url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-ssw.yml/dispatches',
      headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                    'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
      body := '{"ref":"main","inputs":{"modo":"naoloc","auto":"1"}}'::jsonb);
  end if;
end $$;
revoke all on function public._robo_naoloc() from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname = 'robo-naoloc';
select cron.schedule('robo-naoloc', '0 11 * * *', 'select public._robo_naoloc()');

-- parte 71: Aguardando entrega › reposição TOTAL entregue → robô põe o pedido como ENTREGUE na Intelipost
alter table public.aguardando_entrega add column if not exists ip_entregue_status text;   -- feito | ja_estava | conferir | erro
alter table public.aguardando_entrega add column if not exists ip_entregue_msg text;
alter table public.aguardando_entrega add column if not exists ip_entregue_em timestamptz;
-- parte 72: o robô grava o resultado da baixa ENTREGUE na Intelipost (fila Aguardando entrega)
set lock_timeout = '15s';
create or replace function public.gravar_ip_entregue(p_ticket text, p_status text, p_msg text)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  update public.aguardando_entrega
     set ip_entregue_status = p_status, ip_entregue_msg = p_msg, ip_entregue_em = case when p_status is null then null else now() end
   where ticket = p_ticket;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.gravar_ip_entregue(text, text, text) from public, anon;
grant execute on function public.gravar_ip_entregue(text, text, text) to authenticated;
-- parte 73: "Enviar Intelipost" atualiza a Conferência SSW em lotes e SEM apagar o que o robô já conferiu
--   (a função antiga apagava tudo e regravava ~13 mil linhas de uma vez: estourava o tempo e a lista ficava velha)
set lock_timeout = '15s';
create or replace function public.importar_conferencia_lote(linhas jsonb, p_inicio timestamptz)
returns integer language plpgsql security definer set search_path = public set statement_timeout = '120s' as $$
declare n integer;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  insert into public.conferencia_ssw as c (pedido, nf, transportadora, status_intelipost, prev_cliente, situacao, importado_em, importado_por)
  select distinct on (r.pedido) r.pedido, nullif(r.nf, ''), r.transportadora, r.status_intelipost, r.prev_cliente,
         case when coalesce(r.nf, '') = '' then 'sem nf' else 'pendente' end, p_inicio, auth.jwt() ->> 'email'
  from jsonb_to_recordset(linhas) as r(pedido text, nf text, transportadora text, status_intelipost text, prev_cliente date)
  where coalesce(r.pedido, '') <> ''
  on conflict (pedido) do update set
    transportadora = excluded.transportadora, status_intelipost = excluded.status_intelipost, prev_cliente = excluded.prev_cliente,
    importado_em = p_inicio, importado_por = excluded.importado_por,
    -- NF trocou: o resultado antigo não vale mais
    nf = excluded.nf,
    situacao = case when c.nf is distinct from excluded.nf then excluded.situacao else c.situacao end,
    ultimo_evento = case when c.nf is distinct from excluded.nf then null else c.ultimo_evento end,
    data_evento = case when c.nf is distinct from excluded.nf then null else c.data_evento end,
    data_entrega = case when c.nf is distinct from excluded.nf then null else c.data_entrega end,
    consultado_em = case when c.nf is distinct from excluded.nf then null else c.consultado_em end;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.importar_conferencia_lote(jsonb, timestamptz) from public, anon;
grant execute on function public.importar_conferencia_lote(jsonb, timestamptz) to authenticated;

-- no fim: tira o que não veio no arquivo novo (já entregue/cancelado ou fora da lista)
create or replace function public.fechar_conferencia_lote(p_inicio timestamptz)
returns integer language plpgsql security definer set search_path = public set statement_timeout = '120s' as $$
declare n integer;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  delete from public.conferencia_ssw where importado_em < p_inicio;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.fechar_conferencia_lote(timestamptz) from public, anon;
grant execute on function public.fechar_conferencia_lote(timestamptz) to authenticated;
-- parte 74: Fila Aguardando entrega › "Foi entregue": a Logística confere à mão e o robô dá a baixa (Nota entregue? → Sim)
set lock_timeout = '15s';
alter table public.aguardando_entrega add column if not exists manual_entregue date;
alter table public.aguardando_entrega add column if not exists manual_por text;
alter table public.aguardando_entrega add column if not exists manual_em timestamptz;
create or replace function public.marcar_entregue_aguardando(p_ticket text, p_data date)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  if p_data is not null and p_data > (now() at time zone 'America/Sao_Paulo')::date then raise exception 'A data da entrega não pode ser no futuro.'; end if;
  update public.aguardando_entrega
     set manual_entregue = p_data, manual_por = case when p_data is null then null else auth.jwt() ->> 'email' end,
         manual_em = case when p_data is null then null else now() end,
         baixa_status = case when baixa_status in ('erro', 'conferir') and p_data is not null then null else baixa_status end
   where ticket = p_ticket and coalesce(baixa_status, '') <> 'feita';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.marcar_entregue_aguardando(text, date) from public, anon;
grant execute on function public.marcar_entregue_aguardando(text, date) to authenticated;
-- parte 75: "Foi entregue" chama o robô só para os tickets marcados (não confere a fila inteira de novo)
set lock_timeout = '15s';
create or replace function public.rodar_robo_aguardando_marcados()
returns void language plpgsql security definer set search_path = public as $$
declare tk text;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  begin select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null; end;
  if tk is null then raise exception 'Falta o token do robô no Supabase (github_robo_token).'; end if;
  perform net.http_post(
    url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-ssw.yml/dispatches',
    headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                  'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
    body := '{"ref":"main","inputs":{"modo":"aguardando","transp":"marcados"}}'::jsonb);
end $$;
revoke all on function public.rodar_robo_aguardando_marcados() from public, anon;
grant execute on function public.rodar_robo_aguardando_marcados() to authenticated;

-- parte 76 (25/11/2026): data de saída (Promob) da NF nova por ticket, lida das abas Reposições e Assistência Técnica
-- do detalhamento de tickets. Usada na Fila Aguardando entrega / AT (quadro "Sem saída da expedição").
create table if not exists public.tk_saida (
  ticket text primary key,
  origem text,
  nf_nova text,
  data_emissao timestamptz,
  data_saida timestamptz,
  atualizado_em timestamptz default now()
);
alter table public.tk_saida enable row level security;
drop policy if exists tk_saida_ler on public.tk_saida;
create policy tk_saida_ler on public.tk_saida for select to authenticated using (true);
grant select on public.tk_saida to authenticated;

create or replace function public.gravar_tk_saida(linhas jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  insert into public.tk_saida as s (ticket, origem, nf_nova, data_emissao, data_saida, atualizado_em)
  select x ->> 'ticket', x ->> 'origem', nullif(x ->> 'nf_nova', ''),
         nullif(x ->> 'data_emissao', '')::timestamptz, nullif(x ->> 'data_saida', '')::timestamptz, now()
  from jsonb_array_elements(linhas) x where coalesce(x ->> 'ticket', '') <> ''
  on conflict (ticket) do update set
    origem = excluded.origem,
    nf_nova = coalesce(excluded.nf_nova, s.nf_nova),
    data_emissao = coalesce(excluded.data_emissao, s.data_emissao),
    -- NF nova diferente: vale a saída da NF nova; mesma NF: guarda a saída que já tinha se o arquivo vier sem
    data_saida = case when excluded.nf_nova is not null and excluded.nf_nova is distinct from s.nf_nova then excluded.data_saida
                      else coalesce(excluded.data_saida, s.data_saida) end,
    atualizado_em = now();
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.gravar_tk_saida(jsonb) from public;
grant execute on function public.gravar_tk_saida(jsonb) to authenticated;

-- parte 77 (25/11/2026): ao subir a planilha de UMA fila, o robô olha só essa fila (AE = Aguardando entrega, AT = Aguardando entrega (AT))
create or replace function public.rodar_robo_aguardando_fila(p_fila text)
returns void language plpgsql security definer set search_path = public as $$
declare tk text; f text := case when upper(coalesce(p_fila, '')) = 'AT' then 'AT' else 'AE' end;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  begin select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null; end;
  if tk is null then raise exception 'Falta o token do robô no Supabase (github_robo_token).'; end if;
  perform net.http_post(
    url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-ssw.yml/dispatches',
    headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                  'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
    body := jsonb_build_object('ref', 'main', 'inputs', jsonb_build_object('modo', 'aguardando', 'transp', f)));
end $$;
revoke all on function public.rodar_robo_aguardando_fila(text) from public, anon;
grant execute on function public.rodar_robo_aguardando_fila(text) to authenticated;

-- parte 78 (25/11/2026): Falta de volumes / Inversão — o robô confere se a NF do ticket tem tratativa no Chat do portal do transportador
alter table public.falta_volumes add column if not exists chat jsonb;
-- 80) Ajuste de transportadora (Severino › Transportadora divergente): a Logística aprova (✓ Alterar) ou exclui (✕) cada pedido
--     divergente; o robô sobe a planilha "Método de entrega" na Intelipost (pedido + ID do método) e depois a de
--     "Atualizar transportadora" no Multi360 (Hub › Pedidos). Só a Logística (não SAC) mexe.
create table if not exists public.ajuste_tp (
  pedido         text primary key,              -- Pedido Intelipost
  transp_h       text,                          -- transportadora que estava na Intelipost (coluna H)
  transp_promob  text,                          -- transportadora do Promob (redespacho, senão BD)
  para_h         text,                          -- nome da transportadora certa (tabela de apelidos)
  id_metodo      integer,                       -- ID do método na Intelipost
  status         text not null default 'aprovado',   -- aprovado | excluido | enviando | ip_ok | feito | erro
  msg            text,
  aprovado_por   text,
  aprovado_em    timestamptz default now(),
  ip_em          timestamptz,
  m360_em        timestamptz,
  atualizado_em  timestamptz default now()
);
alter table public.ajuste_tp enable row level security;
revoke all on public.ajuste_tp from anon;
grant select, insert, update, delete on public.ajuste_tp to authenticated;
drop policy if exists "logistica cuida" on public.ajuste_tp;
create policy "logistica cuida" on public.ajuste_tp for all to authenticated using ((select not public.e_sac())) with check ((select not public.e_sac()));

-- robô do ajuste: chama o "Robô da Intelipost" no modo ajuste-tp (mesmo token do cofre da parte 13)
create or replace function public.rodar_robo_ajuste_tp()
returns void language plpgsql security definer set search_path = public as $$
declare tk text;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  begin select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null; end;
  if tk is null then raise exception 'Falta o token do robô no Supabase (github_robo_token).'; end if;
  perform net.http_post(
    url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-intelipost.yml/dispatches',
    headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                  'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
    body := '{"ref":"main","inputs":{"modo":"ajuste-tp"}}'::jsonb);
end $$;
revoke all on function public.rodar_robo_ajuste_tp() from public, anon;
grant execute on function public.rodar_robo_ajuste_tp() to authenticated;
-- 79) Torre de Controle: recebimento de PREVISÕES LOGÍSTICAS (MVP, só administradores veem).
--     A previsão é uma ESTIMATIVA logística, não substitui a promessa original (base_pedidos.prev_original não é tocada).
--     Pedido é achado pelo Pedido Intelipost (chave do E-loggia); se não vier, pela NF "numero-serie".
--     Mesma revisão de novo = duplicada (não muda nada); revisão menor que a atual = antiga (ignorada).
--     Todo recebimento fica no histórico previsao_torre_hist (log básico).
create table if not exists public.previsao_torre (
  pedido             text primary key,            -- Pedido Intelipost (mesmo da base_pedidos)
  nf                 text,
  promessa_original  date,                        -- cópia da promessa original no momento do recebimento (só para comparar)
  previsao           date not null,               -- previsão logística da Torre (estimativa)
  confianca          text,                        -- alta | media | baixa
  situacao           text,                        -- texto curto da Torre (ex.: "em rota", "atraso na transferência")
  revisao            integer not null default 1,
  calculada_em       timestamptz,                 -- quando a Torre calculou
  recebida_em        timestamptz not null default now(),
  atualizacoes       integer not null default 1
);
create table if not exists public.previsao_torre_hist (
  id           bigint generated always as identity primary key,
  recebida_em  timestamptz not null default now(),
  pedido       text,
  nf           text,
  revisao      integer,
  previsao     date,
  confianca    text,
  situacao     text,
  calculada_em timestamptz,
  resultado    text not null                      -- nova | atualizada | duplicada | antiga | pedido_nao_encontrado | invalida
);
create index if not exists previsao_torre_hist_pedido on public.previsao_torre_hist (pedido, recebida_em desc);
create index if not exists base_pedidos_chave_nf on public.base_pedidos ((public.chave_nf(nf)));

alter table public.previsao_torre enable row level security;
alter table public.previsao_torre_hist enable row level security;
drop policy if exists "admins leem" on public.previsao_torre;
create policy "admins leem" on public.previsao_torre for select to authenticated using (public.e_admin());
drop policy if exists "admins leem" on public.previsao_torre_hist;
create policy "admins leem" on public.previsao_torre_hist for select to authenticated using (public.e_admin());
revoke all on public.previsao_torre, public.previsao_torre_hist from anon;
grant select on public.previsao_torre, public.previsao_torre_hist to authenticated;

create or replace function public.receber_torre(itens jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r record; ped text; nfk text; prom date; atual public.previsao_torre%rowtype; res text; conf text;
  saida jsonb := '[]'::jsonb;
begin
  for r in select * from jsonb_to_recordset(itens) as x(pedido text, nf text, previsao text, confianca text, situacao text, revisao text, calculada_em text) loop
    ped := nullif(trim(coalesce(r.pedido, '')), ''); nfk := nullif(public.chave_nf(r.nf), ''); res := null;
    conf := lower(translate(trim(coalesce(r.confianca, '')), 'áéíóúâêôãõç', 'aeiouaeoaoc'));
    begin   -- qualquer erro de formato (ex.: data 2026-02-31) vira 'invalida' sem derrubar o lote
    if coalesce(r.previsao, '') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(r.revisao, '') !~ '^\d{1,9}$'
       or (conf <> '' and conf not in ('alta', 'media', 'baixa')) or (ped is null and nfk is null) then
      res := 'invalida';
    else
      -- acha o pedido: primeiro pelo Pedido Intelipost; senão pela NF (só se houver UM pedido com essa NF)
      if ped is not null then
        select b.pedido, b.prev_original, b.nf into ped, prom, nfk from public.base_pedidos b where b.pedido = ped;
        if not found then ped := null; end if;
      elsif nfk is not null then
        select min(b.pedido), min(b.prev_original), min(b.nf) into ped, prom, nfk from public.base_pedidos b
          where public.chave_nf(b.nf) = nfk having count(*) = 1;
      end if;
      if ped is null then res := 'pedido_nao_encontrado'; end if;
    end if;
    if res is null then
      select * into atual from public.previsao_torre where pedido = ped;
      if not found then
        insert into public.previsao_torre (pedido, nf, promessa_original, previsao, confianca, situacao, revisao, calculada_em)
        values (ped, nfk, prom, r.previsao::date, nullif(conf, ''), left(nullif(trim(r.situacao), ''), 120), r.revisao::int, nullif(r.calculada_em, '')::timestamptz);
        res := 'nova';
      elsif r.revisao::int = atual.revisao then res := 'duplicada';
      elsif r.revisao::int < atual.revisao then res := 'antiga';
      else
        update public.previsao_torre set nf = nfk, promessa_original = coalesce(prom, promessa_original), previsao = r.previsao::date,
          confianca = nullif(conf, ''), situacao = left(nullif(trim(r.situacao), ''), 120), revisao = r.revisao::int,
          calculada_em = nullif(r.calculada_em, '')::timestamptz, recebida_em = now(), atualizacoes = atualizacoes + 1
        where pedido = ped;
        res := 'atualizada';
      end if;
    end if;
    exception when others then res := 'invalida';
    end;
    insert into public.previsao_torre_hist (pedido, nf, revisao, previsao, confianca, situacao, calculada_em, resultado)
    values (coalesce(ped, left(r.pedido, 40)), coalesce(nfk, left(r.nf, 30)),
            case when coalesce(r.revisao, '') ~ '^\d{1,9}$' then r.revisao::int end,
            case when res not in ('invalida', 'pedido_nao_encontrado') then r.previsao::date end,
            left(nullif(conf, ''), 10), left(nullif(trim(r.situacao), ''), 120),
            case when res not in ('invalida', 'pedido_nao_encontrado') then nullif(r.calculada_em, '')::timestamptz end, res);
    saida := saida || jsonb_build_object('pedido', coalesce(r.pedido, ''), 'nf', coalesce(r.nf, ''), 'resultado', res);
  end loop;
  return saida;
end $$;
revoke all on function public.receber_torre(jsonb) from public, anon, authenticated;
grant execute on function public.receber_torre(jsonb) to service_role;

-- 81) Torre de Controle liberada para todos os logados (Brenda 26/11): todos leem as previsões; o histórico (log) continua só para administradores.
drop policy if exists "admins leem" on public.previsao_torre;
drop policy if exists "logados leem" on public.previsao_torre;
create policy "logados leem" on public.previsao_torre for select to authenticated using (true);

-- 82) Link de retorno das transportadoras (Brenda 26/11): cada transportadora recebe um link fixo (sem login) que mostra
--     só os pedidos dela sem retorno (atrasados, vencendo hoje/amanhã ou com a nova data já vencida) e grava a nova data
--     + motivo direto nas tratativas (fonte 'link'). Sem dado de cliente. O token só existe no link: o banco guarda o hash.
create table if not exists public.transp_links (
  id              bigint generated always as identity primary key,
  nome            text not null,                         -- nome mostrado no link
  transportadoras text[] not null,                       -- nomes exatos da coluna Transportadora da base
  token_hash      text not null unique,                  -- sha256 do token (o token em si só fica no link)
  ativo           boolean not null default true,
  criado_por      text default (auth.jwt() ->> 'email'),
  criado_em       timestamptz not null default now(),
  ultimo_acesso   timestamptz,
  acessos         integer not null default 0,
  ultima_resposta timestamptz,
  respostas       integer not null default 0
);
alter table public.transp_links enable row level security;
revoke all on public.transp_links from anon;
grant select, insert, update, delete on public.transp_links to authenticated;
drop policy if exists "logistica cuida" on public.transp_links;
create policy "logistica cuida" on public.transp_links for all to authenticated using ((select not public.e_sac())) with check ((select not public.e_sac()));

-- carimbo das tratativas: resposta pelo link fica como "Transportadora (link): Nome" e fonte 'link'
create or replace function public._carimbo_tratativa()
returns trigger language plpgsql as $$
begin
  new.atualizado_por := coalesce(auth.jwt() ->> 'email', new.atualizado_por);
  new.atualizado_em := now();
  if coalesce(current_setting('painel.ssw', true), '') = '1' then new.atualizado_por := 'SSW (automático)';
  elsif coalesce(current_setting('painel.link', true), '') <> '' then
    new.atualizado_por := 'Transportadora (link): ' || current_setting('painel.link', true); new.nova_data_fonte := 'link';
  -- nova data mudada por uma pessoa: deixa de ser automática
  elsif tg_op = 'INSERT' then new.nova_data_fonte := null;
  elsif new.nova_data is distinct from old.nova_data then new.nova_data_fonte := null;
  end if;
  return new;
end $$;

create or replace function public._link_de(p_token text) returns public.transp_links
language plpgsql security definer set search_path = public, extensions as $$
declare l public.transp_links;
begin
  select * into l from public.transp_links
   where ativo and token_hash = encode(extensions.digest(convert_to(coalesce(p_token, ''), 'UTF8'), 'sha256'), 'hex');
  if not found then perform pg_sleep(0.5); raise exception 'Link inválido ou desativado. Peça um link novo para a Logística da Multimóveis.'; end if;
  return l;
end $$;
revoke all on function public._link_de(text) from public, anon, authenticated;

-- pedidos pendentes de retorno da transportadora do link (só o necessário para ela responder; nada do cliente)
create or replace function public.link_pendentes(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; hoje date := (now() at time zone 'America/Sao_Paulo')::date; r jsonb;
begin
  l := public._link_de(p_token);
  update public.transp_links set ultimo_acesso = now(), acessos = acessos + 1 where id = l.id;
  select coalesce(jsonb_agg(jsonb_build_object(
           'pedido', b.pedido, 'nf', b.nf, 'transportadora', b.transportadora, 'cidade', b.cidade, 'uf', b.uf,
           'prometido', coalesce(b.prev_original, b.prev_atual), 'micro', b.micro_status, 'expedicao', b.data_expedicao,
           'nova_antiga', t.nova_data) order by coalesce(b.prev_original, b.prev_atual), b.pedido), '[]'::jsonb)
    into r
    from public.base_pedidos b
    left join public.tratativas t on t.pedido = b.pedido
   where b.transportadora = any (l.transportadoras)
     and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%'
     and not exists (select 1 from public.intelipost_fechados f where f.pedido = b.pedido)
     and b.data_expedicao is not null                                           -- só o que já saiu daqui
     and (t.nova_data is null or t.nova_data < hoje)                            -- sem retorno válido (nova data futura já conta)
     and (coalesce(b.prev_original, b.prev_atual) <= hoje + 1 or coalesce(b.range_atrasos, '') ilike 'vencido%' or t.nova_data < hoje);
  return jsonb_build_object('nome', l.nome, 'hoje', hoje, 'itens', r);
end $$;
revoke all on function public.link_pendentes(text) from public;
grant execute on function public.link_pendentes(text) to anon, authenticated;

-- grava as respostas: [{pedido, nova_data 'AAAA-MM-DD', motivo, obs}]
create or replace function public.link_responder(p_token text, p_itens jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; hoje date := (now() at time zone 'America/Sao_Paulo')::date; x record; d date; ok int := 0; rec int := 0;
  motivos text[] := array['Em rota de entrega','Reagendado com o cliente','Cliente ausente','Endereço não localizado','Aguardando transferência','Atraso operacional','Avaria','Outro'];
begin
  l := public._link_de(p_token);
  if jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) > 500 then raise exception 'Envio inválido.'; end if;
  perform set_config('painel.link', left(l.nome, 60), true);
  for x in select * from jsonb_to_recordset(p_itens) as y(pedido text, nova_data text, motivo text, obs text) loop
    begin
      d := case when coalesce(x.nova_data, '') ~ '^\d{4}-\d{2}-\d{2}$' then x.nova_data::date end;
      if d is null or d < hoje or d > hoje + 90 or not (x.motivo = any (motivos))
         or not exists (select 1 from public.base_pedidos b where b.pedido = x.pedido and b.transportadora = any (l.transportadoras)
                          and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%') then
        rec := rec + 1; continue;
      end if;
      insert into public.tratativas (pedido, nova_data, observacao)
      values (x.pedido, d, left('Transportadora: ' || x.motivo || coalesce(' · ' || nullif(trim(x.obs), ''), ''), 1000))
      on conflict (pedido) do update set nova_data = excluded.nova_data, observacao = excluded.observacao;
      ok := ok + 1;
    exception when others then rec := rec + 1;
    end;
  end loop;
  if ok > 0 then update public.transp_links set ultima_resposta = now(), respostas = respostas + ok where id = l.id; end if;
  return jsonb_build_object('gravados', ok, 'recusados', rec);
end $$;
revoke all on function public.link_responder(text, jsonb) from public;
grant execute on function public.link_responder(text, jsonb) to anon, authenticated;

-- 83) Link das transportadoras mais rápido: índice por transportadora na base (a consulta do link lia a base inteira e
--     estourava o tempo de quem abre sem login) + tempo um pouco maior para chamadas sem login (padrão do Supabase: 3 s).
create index if not exists base_pedidos_transp on public.base_pedidos (transportadora);
analyze public.base_pedidos;
alter role anon set statement_timeout = '15s';
notify pgrst, 'reload config';

-- ===== parte 84 =====
-- 84) Link das transportadoras com avisos (Brenda 26/11): pedido em Barrar entrega (vermelho), ocorrência em andamento
--     cuja última mensagem é da Multimóveis (roxo, para agilizar a roteirização) e nota de reposição já emitida.
--     Motivos novos: Não chegou em nosso CD, Extravio, Aguardando retorno da Multimóveis.
create index if not exists troca_notas_pedido on public.troca_notas (pedido);

create or replace function public.link_pendentes(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; hoje date := (now() at time zone 'America/Sao_Paulo')::date; r jsonb;
begin
  l := public._link_de(p_token);
  update public.transp_links set ultimo_acesso = now(), acessos = acessos + 1 where id = l.id;
  select coalesce(jsonb_agg(jsonb_build_object(
           'pedido', b.pedido, 'nf', b.nf, 'transportadora', b.transportadora, 'cidade', b.cidade, 'uf', b.uf,
           'prometido', coalesce(b.prev_original, b.prev_atual), 'micro', b.micro_status, 'expedicao', b.data_expedicao,
           'nova_antiga', t.nova_data,
           'barrar', be.nf is not null,
           'oc_msg', case when o.nf is not null then left(o.mensagem, 500) end, 'oc_em', o.mensagem_em, 'oc_motivo', o.motivo,
           'nf_repo', tn.nf_repo) order by coalesce(b.prev_original, b.prev_atual), b.pedido), '[]'::jsonb)
    into r
    from public.base_pedidos b
    left join public.tratativas t on t.pedido = b.pedido
    left join lateral (select x.nf from public.barrar_entrega x where x.na_planilha and x.nf = public.chave_nf(b.nf) limit 1) be on true
    left join lateral (select x.nf, x.mensagem, x.mensagem_em, x.motivo from public.ocorrencias_tk x
                        where x.nf = public.chave_nf(b.nf) and coalesce(x.status, '') ilike '%andamento%' and coalesce(x.solicitante, '') ilike 'multi%'
                        order by x.mensagem_em desc nulls last limit 1) o on true
    left join lateral (select x.nf_nova || case when x.serie is not null and position('-' in x.nf_nova) = 0 then '-' || x.serie else '' end as nf_repo
                         from public.troca_notas x where x.pedido = b.pedido and coalesce(x.nf_nova, '') <> ''
                        order by x.data_emissao desc nulls last limit 1) tn on true
   where b.transportadora = any (l.transportadoras)
     and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%'
     and not exists (select 1 from public.intelipost_fechados f where f.pedido = b.pedido)
     and b.data_expedicao is not null
     and (t.nova_data is null or t.nova_data < hoje)
     and (coalesce(b.prev_original, b.prev_atual) <= hoje + 1 or coalesce(b.range_atrasos, '') ilike 'vencido%' or t.nova_data < hoje);
  return jsonb_build_object('nome', l.nome, 'hoje', hoje, 'itens', r);
end $$;
revoke all on function public.link_pendentes(text) from public;
grant execute on function public.link_pendentes(text) to anon, authenticated;

create or replace function public.link_responder(p_token text, p_itens jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; hoje date := (now() at time zone 'America/Sao_Paulo')::date; x record; d date; ok int := 0; rec int := 0;
  motivos text[] := array['Em rota de entrega','Reagendado com o cliente','Cliente ausente','Endereço não localizado','Aguardando transferência','Atraso operacional','Avaria',
                          'Não chegou em nosso CD','Extravio','Aguardando retorno da Multimóveis','Outro'];
begin
  l := public._link_de(p_token);
  if jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) > 500 then raise exception 'Envio inválido.'; end if;
  perform set_config('painel.link', left(l.nome, 60), true);
  for x in select * from jsonb_to_recordset(p_itens) as y(pedido text, nova_data text, motivo text, obs text) loop
    begin
      d := case when coalesce(x.nova_data, '') ~ '^\d{4}-\d{2}-\d{2}$' then x.nova_data::date end;
      if d is null or d < hoje or d > hoje + 90 or not (x.motivo = any (motivos))
         or not exists (select 1 from public.base_pedidos b where b.pedido = x.pedido and b.transportadora = any (l.transportadoras)
                          and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%') then
        rec := rec + 1; continue;
      end if;
      insert into public.tratativas (pedido, nova_data, observacao)
      values (x.pedido, d, left('Transportadora: ' || x.motivo || coalesce(' · ' || nullif(trim(x.obs), ''), ''), 1000))
      on conflict (pedido) do update set nova_data = excluded.nova_data, observacao = excluded.observacao;
      ok := ok + 1;
    exception when others then rec := rec + 1;
    end;
  end loop;
  if ok > 0 then update public.transp_links set ultima_resposta = now(), respostas = respostas + ok where id = l.id; end if;
  return jsonb_build_object('gravados', ok, 'recusados', rec);
end $$;
revoke all on function public.link_responder(text, jsonb) from public;
grant execute on function public.link_responder(text, jsonb) to anon, authenticated;

-- ===== parte 85 =====
-- 85) Link das transportadoras (Brenda 26/11): motivo novo 'Falta de volumes'; com ele a transportadora tem que
--     informar o SKU do item que falta, que vai junto na observação da tratativa ("Transportadora: Falta de volumes · SKU X · obs").
create or replace function public.link_responder(p_token text, p_itens jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; hoje date := (now() at time zone 'America/Sao_Paulo')::date; x record; d date; ok int := 0; rec int := 0;
  motivos text[] := array['Em rota de entrega','Reagendado com o cliente','Cliente ausente','Endereço não localizado','Aguardando transferência','Atraso operacional','Avaria',
                          'Não chegou em nosso CD','Extravio','Aguardando retorno da Multimóveis','Falta de volumes','Outro'];
begin
  l := public._link_de(p_token);
  if jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) > 500 then raise exception 'Envio inválido.'; end if;
  perform set_config('painel.link', left(l.nome, 60), true);
  for x in select * from jsonb_to_recordset(p_itens) as y(pedido text, nova_data text, motivo text, obs text, sku text) loop
    begin
      d := case when coalesce(x.nova_data, '') ~ '^\d{4}-\d{2}-\d{2}$' then x.nova_data::date end;
      if d is null or d < hoje or d > hoje + 90 or not (x.motivo = any (motivos))
         or (x.motivo = 'Falta de volumes' and nullif(trim(coalesce(x.sku, '')), '') is null)
         or not exists (select 1 from public.base_pedidos b where b.pedido = x.pedido and b.transportadora = any (l.transportadoras)
                          and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%') then
        rec := rec + 1; continue;
      end if;
      insert into public.tratativas (pedido, nova_data, observacao)
      values (x.pedido, d, left('Transportadora: ' || x.motivo
        || case when x.motivo = 'Falta de volumes' then ' · SKU ' || left(trim(x.sku), 200) else '' end
        || coalesce(' · ' || nullif(trim(x.obs), ''), ''), 1000))
      on conflict (pedido) do update set nova_data = excluded.nova_data, observacao = excluded.observacao;
      ok := ok + 1;
    exception when others then rec := rec + 1;
    end;
  end loop;
  if ok > 0 then update public.transp_links set ultima_resposta = now(), respostas = respostas + ok where id = l.id; end if;
  return jsonb_build_object('gravados', ok, 'recusados', rec);
end $$;
revoke all on function public.link_responder(text, jsonb) from public;
grant execute on function public.link_responder(text, jsonb) to anon, authenticated;

notify pgrst, 'reload schema';

-- ===== parte 86 =====
-- 86) KPIs dos links das transportadoras (Brenda 26/11): histórico de cada acesso (com os pedidos que apareceram)
--     e de cada resposta (data, motivo, SKU). Antes desta parte o banco só guardava os totais; as respostas já dadas
--     são recuperadas do histórico de retornos (retornos_hist, fonte 'link'). Leitura só para a Logística (não SAC).
create table if not exists public.link_acessos (
  id      bigserial primary key,
  link_id bigint references public.transp_links(id) on delete set null,
  nome    text not null,
  em      timestamptz not null default now(),
  qtd     int not null default 0,
  pedidos text[] not null default '{}'
);
create index if not exists link_acessos_em on public.link_acessos (em desc);
create table if not exists public.link_respostas (
  id             bigserial primary key,
  link_id        bigint references public.transp_links(id) on delete set null,
  nome           text not null,
  pedido         text not null,
  nf             text,
  transportadora text,
  prometido      date,
  nova_data      date,
  motivo         text,
  sku            text,
  obs            text,
  em             timestamptz not null default now()
);
create index if not exists link_respostas_em on public.link_respostas (em desc);
create index if not exists link_respostas_pedido on public.link_respostas (pedido, em desc);
alter table public.link_acessos enable row level security;
alter table public.link_respostas enable row level security;
revoke all on public.link_acessos, public.link_respostas from anon;
revoke insert, update, delete, truncate on public.link_acessos, public.link_respostas from authenticated;
grant select on public.link_acessos, public.link_respostas to authenticated;
drop policy if exists "logistica le" on public.link_acessos;
drop policy if exists "logistica le" on public.link_respostas;
create policy "logistica le" on public.link_acessos for select to authenticated using ((select not public.e_sac()));
create policy "logistica le" on public.link_respostas for select to authenticated using ((select not public.e_sac()));

-- respostas que já vieram pelo link antes desta parte (uma vez só)
insert into public.link_respostas (link_id, nome, pedido, nf, transportadora, prometido, nova_data, motivo, sku, em)
select tl.id, tl.nome, h.pedido, b.nf, b.transportadora, coalesce(b.prev_original, b.prev_atual), h.nova_data,
       split_part(regexp_replace(coalesce(h.observacao, ''), '^Transportadora: ', ''), ' · ', 1),
       nullif(trim(substring(h.observacao from ' · SKU ([^·]+)')), ''), h.feito_em
  from public.retornos_hist h
  join public.transp_links tl on h.feito_por = 'Transportadora (link): ' || left(tl.nome, 60)
  left join public.base_pedidos b on b.pedido = h.pedido
 where h.fonte = 'link'
   and not exists (select 1 from public.link_respostas r where r.pedido = h.pedido and r.em = h.feito_em);

create or replace function public.link_pendentes(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; hoje date := (now() at time zone 'America/Sao_Paulo')::date; r jsonb;
begin
  l := public._link_de(p_token);
  update public.transp_links set ultimo_acesso = now(), acessos = acessos + 1 where id = l.id;
  select coalesce(jsonb_agg(jsonb_build_object(
           'pedido', b.pedido, 'nf', b.nf, 'transportadora', b.transportadora, 'cidade', b.cidade, 'uf', b.uf,
           'prometido', coalesce(b.prev_original, b.prev_atual), 'micro', b.micro_status, 'expedicao', b.data_expedicao,
           'nova_antiga', t.nova_data,
           'barrar', be.nf is not null,
           'oc_msg', case when o.nf is not null then left(o.mensagem, 500) end, 'oc_em', o.mensagem_em, 'oc_motivo', o.motivo,
           'nf_repo', tn.nf_repo) order by coalesce(b.prev_original, b.prev_atual), b.pedido), '[]'::jsonb)
    into r
    from public.base_pedidos b
    left join public.tratativas t on t.pedido = b.pedido
    left join lateral (select x.nf from public.barrar_entrega x where x.na_planilha and x.nf = public.chave_nf(b.nf) limit 1) be on true
    left join lateral (select x.nf, x.mensagem, x.mensagem_em, x.motivo from public.ocorrencias_tk x
                        where x.nf = public.chave_nf(b.nf) and coalesce(x.status, '') ilike '%andamento%' and coalesce(x.solicitante, '') ilike 'multi%'
                        order by x.mensagem_em desc nulls last limit 1) o on true
    left join lateral (select x.nf_nova || case when x.serie is not null and position('-' in x.nf_nova) = 0 then '-' || x.serie else '' end as nf_repo
                         from public.troca_notas x where x.pedido = b.pedido and coalesce(x.nf_nova, '') <> ''
                        order by x.data_emissao desc nulls last limit 1) tn on true
   where b.transportadora = any (l.transportadoras)
     and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%'
     and not exists (select 1 from public.intelipost_fechados f where f.pedido = b.pedido)
     and b.data_expedicao is not null
     and (t.nova_data is null or t.nova_data < hoje)
     and (coalesce(b.prev_original, b.prev_atual) <= hoje + 1 or coalesce(b.range_atrasos, '') ilike 'vencido%' or t.nova_data < hoje);
  -- KPI (parte 86): guarda cada acesso com os pedidos que a transportadora viu
  insert into public.link_acessos (link_id, nome, qtd, pedidos)
  select l.id, l.nome, jsonb_array_length(r), coalesce(array(select e ->> 'pedido' from jsonb_array_elements(r) e), '{}');
  return jsonb_build_object('nome', l.nome, 'hoje', hoje, 'itens', r);
end $$;
revoke all on function public.link_pendentes(text) from public;
grant execute on function public.link_pendentes(text) to anon, authenticated;

create or replace function public.link_responder(p_token text, p_itens jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; hoje date := (now() at time zone 'America/Sao_Paulo')::date; x record; d date; ok int := 0; rec int := 0;
  motivos text[] := array['Em rota de entrega','Reagendado com o cliente','Cliente ausente','Endereço não localizado','Aguardando transferência','Atraso operacional','Avaria',
                          'Não chegou em nosso CD','Extravio','Aguardando retorno da Multimóveis','Falta de volumes','Outro'];
begin
  l := public._link_de(p_token);
  if jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) > 500 then raise exception 'Envio inválido.'; end if;
  perform set_config('painel.link', left(l.nome, 60), true);
  for x in select * from jsonb_to_recordset(p_itens) as y(pedido text, nova_data text, motivo text, obs text, sku text) loop
    begin
      d := case when coalesce(x.nova_data, '') ~ '^\d{4}-\d{2}-\d{2}$' then x.nova_data::date end;
      if d is null or d < hoje or d > hoje + 90 or not (x.motivo = any (motivos))
         or (x.motivo = 'Falta de volumes' and nullif(trim(coalesce(x.sku, '')), '') is null)
         or not exists (select 1 from public.base_pedidos b where b.pedido = x.pedido and b.transportadora = any (l.transportadoras)
                          and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%') then
        rec := rec + 1; continue;
      end if;
      insert into public.tratativas (pedido, nova_data, observacao)
      values (x.pedido, d, left('Transportadora: ' || x.motivo
        || case when x.motivo = 'Falta de volumes' then ' · SKU ' || left(trim(x.sku), 200) else '' end
        || coalesce(' · ' || nullif(trim(x.obs), ''), ''), 1000))
      on conflict (pedido) do update set nova_data = excluded.nova_data, observacao = excluded.observacao;
      insert into public.link_respostas (link_id, nome, pedido, nova_data, motivo, sku, obs, prometido, transportadora, nf)
      select l.id, l.nome, x.pedido, d, x.motivo, case when x.motivo = 'Falta de volumes' then left(trim(x.sku), 200) end, left(nullif(trim(x.obs), ''), 300),
             coalesce(b.prev_original, b.prev_atual), b.transportadora, b.nf
        from public.base_pedidos b where b.pedido = x.pedido;
      ok := ok + 1;
    exception when others then rec := rec + 1;
    end;
  end loop;
  if ok > 0 then update public.transp_links set ultima_resposta = now(), respostas = respostas + ok where id = l.id; end if;
  return jsonb_build_object('gravados', ok, 'recusados', rec);
end $$;
revoke all on function public.link_responder(text, jsonb) from public;
grant execute on function public.link_responder(text, jsonb) to anon, authenticated;

-- dados dos KPIs para o painel: acessos e respostas do período + situação atual de cada pedido respondido
create or replace function public.link_kpis(p_dias int default 30)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare de timestamptz := now() - make_interval(days => least(greatest(coalesce(p_dias, 30), 1), 400));
begin
  if public.e_sac() then raise exception 'Sem permissão.'; end if;
  return jsonb_build_object(
    'hoje', (now() at time zone 'America/Sao_Paulo')::date,
    'acessos', coalesce((select jsonb_agg(jsonb_build_object('nome', a.nome, 'em', a.em, 'qtd', a.qtd, 'pedidos', a.pedidos) order by a.em)
                           from public.link_acessos a where a.em >= de), '[]'::jsonb),
    'respostas', coalesce((select jsonb_agg(jsonb_build_object(
          'nome', r.nome, 'pedido', r.pedido, 'nf', coalesce(r.nf, b.nf), 'transportadora', coalesce(r.transportadora, b.transportadora),
          'prometido', r.prometido, 'nova_data', r.nova_data, 'motivo', r.motivo, 'sku', r.sku, 'obs', r.obs, 'em', r.em,
          'cidade', b.cidade, 'uf', b.uf, 'micro', b.micro_status, 'data_entrega', b.data_entrega,
          'entregue', (b.data_entrega is not null or coalesce(b.status_intelipost, '') ilike 'entregue%'
                       or exists (select 1 from public.intelipost_fechados f where f.pedido = r.pedido)),
          'cancelado', coalesce(b.status_intelipost, '') ilike 'cancelado%',
          'nova_atual', t.nova_data, 'na_base', b.pedido is not null) order by r.em)
          from public.link_respostas r
          left join public.base_pedidos b on b.pedido = r.pedido
          left join public.tratativas t on t.pedido = r.pedido
         where r.em >= de), '[]'::jsonb));
end $$;
revoke all on function public.link_kpis(int) from public, anon;
grant execute on function public.link_kpis(int) to authenticated;
notify pgrst, 'reload schema';

-- ===== parte 87 =====
-- 87) Link das transportadoras (Brenda 26/11): pedido com Barrar entrega concluído (decisão barrar e portal feito)
--     sai da lista do link na próxima atualização da página.
create or replace function public.link_pendentes(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; hoje date := (now() at time zone 'America/Sao_Paulo')::date; r jsonb;
begin
  l := public._link_de(p_token);
  update public.transp_links set ultimo_acesso = now(), acessos = acessos + 1 where id = l.id;
  select coalesce(jsonb_agg(jsonb_build_object(
           'pedido', b.pedido, 'nf', b.nf, 'transportadora', b.transportadora, 'cidade', b.cidade, 'uf', b.uf,
           'prometido', coalesce(b.prev_original, b.prev_atual), 'micro', b.micro_status, 'expedicao', b.data_expedicao,
           'nova_antiga', t.nova_data,
           'barrar', be.nf is not null,
           'oc_msg', case when o.nf is not null then left(o.mensagem, 500) end, 'oc_em', o.mensagem_em, 'oc_motivo', o.motivo,
           'nf_repo', tn.nf_repo) order by coalesce(b.prev_original, b.prev_atual), b.pedido), '[]'::jsonb)
    into r
    from public.base_pedidos b
    left join public.tratativas t on t.pedido = b.pedido
    left join lateral (select x.nf from public.barrar_entrega x where x.na_planilha and x.nf = public.chave_nf(b.nf) limit 1) be on true
    left join lateral (select x.nf, x.mensagem, x.mensagem_em, x.motivo from public.ocorrencias_tk x
                        where x.nf = public.chave_nf(b.nf) and coalesce(x.status, '') ilike '%andamento%' and coalesce(x.solicitante, '') ilike 'multi%'
                        order by x.mensagem_em desc nulls last limit 1) o on true
    left join lateral (select x.nf_nova || case when x.serie is not null and position('-' in x.nf_nova) = 0 then '-' || x.serie else '' end as nf_repo
                         from public.troca_notas x where x.pedido = b.pedido and coalesce(x.nf_nova, '') <> ''
                        order by x.data_emissao desc nulls last limit 1) tn on true
   where b.transportadora = any (l.transportadoras)
     and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%'
     and not exists (select 1 from public.intelipost_fechados f where f.pedido = b.pedido)
     and b.data_expedicao is not null
     -- parte 87: Barrar concluído (aprovado e confirmado no portal pelo robô) sai da lista
     and not exists (select 1 from public.barrar_entrega z where z.nf = public.chave_nf(b.nf) and z.decisao = 'barrar' and z.portal_status = 'feito')
     and (t.nova_data is null or t.nova_data < hoje)
     and (coalesce(b.prev_original, b.prev_atual) <= hoje + 1 or coalesce(b.range_atrasos, '') ilike 'vencido%' or t.nova_data < hoje);
  -- KPI (parte 86): guarda cada acesso com os pedidos que a transportadora viu
  insert into public.link_acessos (link_id, nome, qtd, pedidos)
  select l.id, l.nome, jsonb_array_length(r), coalesce(array(select e ->> 'pedido' from jsonb_array_elements(r) e), '{}');
  return jsonb_build_object('nome', l.nome, 'hoje', hoje, 'itens', r);
end $$;
revoke all on function public.link_pendentes(text) from public;
grant execute on function public.link_pendentes(text) to anon, authenticated;

notify pgrst, 'reload schema';

-- ===== parte 88 =====
-- 88) Link das transportadoras (Brenda 26/11): não cobrar data da transportadora quando quem deve retorno é a Multimóveis.
--     Saem da lista: pedido com ocorrência em status Novo, e pedido com reposição ainda sem nova NF
--     (filas Aguardando faturamento, Confirmar nova data, Digitar pedido de reposição, Upload de arquivo, ou ticket sem NF nova).
--     Voltam sozinhos quando a ocorrência fica Em andamento ou a nova NF de reposição é emitida (próximos envios das planilhas).
create or replace function public.link_pendentes(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; hoje date := (now() at time zone 'America/Sao_Paulo')::date; r jsonb; sem_nf text[];
begin
  l := public._link_de(p_token);
  update public.transp_links set ultimo_acesso = now(), acessos = acessos + 1 where id = l.id;
  -- parte 88: NFs com reposição ainda sem nova NF (filas de faturamento/digitação, mesma regra da Cobrança em massa),
  -- só tickets do último detalhamento enviado, em aberto e fora da Recuperação de crédito
  select coalesce(array_agg(distinct public.chave_nf(h.nota_ticket)), '{}') into sem_nf
    from public.repo_hist h
    left join public.reposicoes_tk rt on rt.ticket = h.ticket
   where h.envio_id = (select max(id) from public.repo_envios)
     and coalesce(h.nota_ticket, '') <> ''
     and coalesce(rt.status, '') !~* 'RESOLVID|ENCERRAD'
     and coalesce(h.fila_atual, '') !~* 'RECUPERA'
     and (coalesce(h.fila_atual, '') ~* 'AGUARDANDO FATURAMENTO|CONFIRMAR NOVA DATA|DIGITAR PEDIDO DE REPOSI|UPLOAD DE ARQUIVO'
          or not exists (select 1 from public.repo_hist y where y.ticket = h.ticket and y.nf_nova <> ''));
  select coalesce(jsonb_agg(jsonb_build_object(
           'pedido', b.pedido, 'nf', b.nf, 'transportadora', b.transportadora, 'cidade', b.cidade, 'uf', b.uf,
           'prometido', coalesce(b.prev_original, b.prev_atual), 'micro', b.micro_status, 'expedicao', b.data_expedicao,
           'nova_antiga', t.nova_data,
           'barrar', be.nf is not null,
           'oc_msg', case when o.nf is not null then left(o.mensagem, 500) end, 'oc_em', o.mensagem_em, 'oc_motivo', o.motivo,
           'nf_repo', tn.nf_repo) order by coalesce(b.prev_original, b.prev_atual), b.pedido), '[]'::jsonb)
    into r
    from public.base_pedidos b
    left join public.tratativas t on t.pedido = b.pedido
    left join lateral (select x.nf from public.barrar_entrega x where x.na_planilha and x.nf = public.chave_nf(b.nf) limit 1) be on true
    left join lateral (select x.nf, x.mensagem, x.mensagem_em, x.motivo from public.ocorrencias_tk x
                        where x.nf = public.chave_nf(b.nf) and coalesce(x.status, '') ilike '%andamento%' and coalesce(x.solicitante, '') ilike 'multi%'
                        order by x.mensagem_em desc nulls last limit 1) o on true
    left join lateral (select x.nf_nova || case when x.serie is not null and position('-' in x.nf_nova) = 0 then '-' || x.serie else '' end as nf_repo
                         from public.troca_notas x where x.pedido = b.pedido and coalesce(x.nf_nova, '') <> ''
                        order by x.data_emissao desc nulls last limit 1) tn on true
   where b.transportadora = any (l.transportadoras)
     and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%'
     and not exists (select 1 from public.intelipost_fechados f where f.pedido = b.pedido)
     and b.data_expedicao is not null
     -- parte 88: ocorrência com status Novo (a Multimóveis deve o retorno) e reposição sem nova NF saem da lista
     and not exists (select 1 from public.ocorrencias_tk z where z.nf = public.chave_nf(b.nf) and coalesce(z.status, '') ilike 'novo%')
     and not (public.chave_nf(b.nf) = any (sem_nf))
     -- parte 87: Barrar concluído (aprovado e confirmado no portal pelo robô) sai da lista
     and not exists (select 1 from public.barrar_entrega z where z.nf = public.chave_nf(b.nf) and z.decisao = 'barrar' and z.portal_status = 'feito')
     and (t.nova_data is null or t.nova_data < hoje)
     and (coalesce(b.prev_original, b.prev_atual) <= hoje + 1 or coalesce(b.range_atrasos, '') ilike 'vencido%' or t.nova_data < hoje);
  -- KPI (parte 86): guarda cada acesso com os pedidos que a transportadora viu
  insert into public.link_acessos (link_id, nome, qtd, pedidos)
  select l.id, l.nome, jsonb_array_length(r), coalesce(array(select e ->> 'pedido' from jsonb_array_elements(r) e), '{}');
  return jsonb_build_object('nome', l.nome, 'hoje', hoje, 'itens', r);
end $$;
revoke all on function public.link_pendentes(text) from public;
grant execute on function public.link_pendentes(text) to anon, authenticated;


notify pgrst, 'reload schema';

-- ===== parte 89 =====
-- 89) Link das transportadoras (Brenda 26/11): não mostrar pedidos com status Intelipost Despachado,
--     Falha ao criar pedido, Criado e Pré-lista de postagem.
create or replace function public.link_pendentes(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; hoje date := (now() at time zone 'America/Sao_Paulo')::date; r jsonb; sem_nf text[];
begin
  l := public._link_de(p_token);
  update public.transp_links set ultimo_acesso = now(), acessos = acessos + 1 where id = l.id;
  -- parte 88: NFs com reposição ainda sem nova NF (filas de faturamento/digitação, mesma regra da Cobrança em massa),
  -- só tickets do último detalhamento enviado, em aberto e fora da Recuperação de crédito
  select coalesce(array_agg(distinct public.chave_nf(h.nota_ticket)), '{}') into sem_nf
    from public.repo_hist h
    left join public.reposicoes_tk rt on rt.ticket = h.ticket
   where h.envio_id = (select max(id) from public.repo_envios)
     and coalesce(h.nota_ticket, '') <> ''
     and coalesce(rt.status, '') !~* 'RESOLVID|ENCERRAD'
     and coalesce(h.fila_atual, '') !~* 'RECUPERA'
     and (coalesce(h.fila_atual, '') ~* 'AGUARDANDO FATURAMENTO|CONFIRMAR NOVA DATA|DIGITAR PEDIDO DE REPOSI|UPLOAD DE ARQUIVO'
          or not exists (select 1 from public.repo_hist y where y.ticket = h.ticket and y.nf_nova <> ''));
  select coalesce(jsonb_agg(jsonb_build_object(
           'pedido', b.pedido, 'nf', b.nf, 'transportadora', b.transportadora, 'cidade', b.cidade, 'uf', b.uf,
           'prometido', coalesce(b.prev_original, b.prev_atual), 'micro', b.micro_status, 'expedicao', b.data_expedicao,
           'nova_antiga', t.nova_data,
           'barrar', be.nf is not null,
           'oc_msg', case when o.nf is not null then left(o.mensagem, 500) end, 'oc_em', o.mensagem_em, 'oc_motivo', o.motivo,
           'nf_repo', tn.nf_repo) order by coalesce(b.prev_original, b.prev_atual), b.pedido), '[]'::jsonb)
    into r
    from public.base_pedidos b
    left join public.tratativas t on t.pedido = b.pedido
    left join lateral (select x.nf from public.barrar_entrega x where x.na_planilha and x.nf = public.chave_nf(b.nf) limit 1) be on true
    left join lateral (select x.nf, x.mensagem, x.mensagem_em, x.motivo from public.ocorrencias_tk x
                        where x.nf = public.chave_nf(b.nf) and coalesce(x.status, '') ilike '%andamento%' and coalesce(x.solicitante, '') ilike 'multi%'
                        order by x.mensagem_em desc nulls last limit 1) o on true
    left join lateral (select x.nf_nova || case when x.serie is not null and position('-' in x.nf_nova) = 0 then '-' || x.serie else '' end as nf_repo
                         from public.troca_notas x where x.pedido = b.pedido and coalesce(x.nf_nova, '') <> ''
                        order by x.data_emissao desc nulls last limit 1) tn on true
   where b.transportadora = any (l.transportadoras)
     and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%'
     and not exists (select 1 from public.intelipost_fechados f where f.pedido = b.pedido)
     and b.data_expedicao is not null
     -- parte 89: status Intelipost Despachado, Falha ao criar pedido, Criado e Pré-lista de postagem não entram
     and trim(coalesce(b.status_intelipost, '')) !~* '^(despachado|falha ao criar|criado|pr[eé][- ]?lista)'
     -- parte 88: ocorrência com status Novo (a Multimóveis deve o retorno) e reposição sem nova NF saem da lista
     and not exists (select 1 from public.ocorrencias_tk z where z.nf = public.chave_nf(b.nf) and coalesce(z.status, '') ilike 'novo%')
     and not (public.chave_nf(b.nf) = any (sem_nf))
     -- parte 87: Barrar concluído (aprovado e confirmado no portal pelo robô) sai da lista
     and not exists (select 1 from public.barrar_entrega z where z.nf = public.chave_nf(b.nf) and z.decisao = 'barrar' and z.portal_status = 'feito')
     and (t.nova_data is null or t.nova_data < hoje)
     and (coalesce(b.prev_original, b.prev_atual) <= hoje + 1 or coalesce(b.range_atrasos, '') ilike 'vencido%' or t.nova_data < hoje);
  -- KPI (parte 86): guarda cada acesso com os pedidos que a transportadora viu
  insert into public.link_acessos (link_id, nome, qtd, pedidos)
  select l.id, l.nome, jsonb_array_length(r), coalesce(array(select e ->> 'pedido' from jsonb_array_elements(r) e), '{}');
  return jsonb_build_object('nome', l.nome, 'hoje', hoje, 'itens', r);
end $$;
revoke all on function public.link_pendentes(text) from public;
grant execute on function public.link_pendentes(text) to anon, authenticated;



notify pgrst, 'reload schema';

-- ===== parte 90 =====
-- 90) Link das transportadoras (Brenda 26/11): mostrar se a reposição é PARCIAL ou TOTAL junto da nota de reposição.
create or replace function public.link_pendentes(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; hoje date := (now() at time zone 'America/Sao_Paulo')::date; r jsonb; sem_nf text[];
begin
  l := public._link_de(p_token);
  update public.transp_links set ultimo_acesso = now(), acessos = acessos + 1 where id = l.id;
  -- parte 88: NFs com reposição ainda sem nova NF (filas de faturamento/digitação, mesma regra da Cobrança em massa),
  -- só tickets do último detalhamento enviado, em aberto e fora da Recuperação de crédito
  select coalesce(array_agg(distinct public.chave_nf(h.nota_ticket)), '{}') into sem_nf
    from public.repo_hist h
    left join public.reposicoes_tk rt on rt.ticket = h.ticket
   where h.envio_id = (select max(id) from public.repo_envios)
     and coalesce(h.nota_ticket, '') <> ''
     and coalesce(rt.status, '') !~* 'RESOLVID|ENCERRAD'
     and coalesce(h.fila_atual, '') !~* 'RECUPERA'
     and (coalesce(h.fila_atual, '') ~* 'AGUARDANDO FATURAMENTO|CONFIRMAR NOVA DATA|DIGITAR PEDIDO DE REPOSI|UPLOAD DE ARQUIVO'
          or not exists (select 1 from public.repo_hist y where y.ticket = h.ticket and y.nf_nova <> ''));
  select coalesce(jsonb_agg(jsonb_build_object(
           'pedido', b.pedido, 'nf', b.nf, 'transportadora', b.transportadora, 'cidade', b.cidade, 'uf', b.uf,
           'prometido', coalesce(b.prev_original, b.prev_atual), 'micro', b.micro_status, 'expedicao', b.data_expedicao,
           'nova_antiga', t.nova_data,
           'barrar', be.nf is not null,
           'oc_msg', case when o.nf is not null then left(o.mensagem, 500) end, 'oc_em', o.mensagem_em, 'oc_motivo', o.motivo,
           'nf_repo', tn.nf_repo, 'repo_tipo', tn.tipo) order by coalesce(b.prev_original, b.prev_atual), b.pedido), '[]'::jsonb)
    into r
    from public.base_pedidos b
    left join public.tratativas t on t.pedido = b.pedido
    left join lateral (select x.nf from public.barrar_entrega x where x.na_planilha and x.nf = public.chave_nf(b.nf) limit 1) be on true
    left join lateral (select x.nf, x.mensagem, x.mensagem_em, x.motivo from public.ocorrencias_tk x
                        where x.nf = public.chave_nf(b.nf) and coalesce(x.status, '') ilike '%andamento%' and coalesce(x.solicitante, '') ilike 'multi%'
                        order by x.mensagem_em desc nulls last limit 1) o on true
    left join lateral (select x.nf_nova || case when x.serie is not null and position('-' in x.nf_nova) = 0 then '-' || x.serie else '' end as nf_repo, x.tipo
                         from public.troca_notas x where x.pedido = b.pedido and coalesce(x.nf_nova, '') <> ''
                        order by x.data_emissao desc nulls last limit 1) tn on true
   where b.transportadora = any (l.transportadoras)
     and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%'
     and not exists (select 1 from public.intelipost_fechados f where f.pedido = b.pedido)
     and b.data_expedicao is not null
     -- parte 89: status Intelipost Despachado, Falha ao criar pedido, Criado e Pré-lista de postagem não entram
     and trim(coalesce(b.status_intelipost, '')) !~* '^(despachado|falha ao criar|criado|pr[eé][- ]?lista)'
     -- parte 88: ocorrência com status Novo (a Multimóveis deve o retorno) e reposição sem nova NF saem da lista
     and not exists (select 1 from public.ocorrencias_tk z where z.nf = public.chave_nf(b.nf) and coalesce(z.status, '') ilike 'novo%')
     and not (public.chave_nf(b.nf) = any (sem_nf))
     -- parte 87: Barrar concluído (aprovado e confirmado no portal pelo robô) sai da lista
     and not exists (select 1 from public.barrar_entrega z where z.nf = public.chave_nf(b.nf) and z.decisao = 'barrar' and z.portal_status = 'feito')
     and (t.nova_data is null or t.nova_data < hoje)
     and (coalesce(b.prev_original, b.prev_atual) <= hoje + 1 or coalesce(b.range_atrasos, '') ilike 'vencido%' or t.nova_data < hoje);
  -- KPI (parte 86): guarda cada acesso com os pedidos que a transportadora viu
  insert into public.link_acessos (link_id, nome, qtd, pedidos)
  select l.id, l.nome, jsonb_array_length(r), coalesce(array(select e ->> 'pedido' from jsonb_array_elements(r) e), '{}');
  return jsonb_build_object('nome', l.nome, 'hoje', hoje, 'itens', r);
end $$;
revoke all on function public.link_pendentes(text) from public;
grant execute on function public.link_pendentes(text) to anon, authenticated;




notify pgrst, 'reload schema';

-- ===== parte 91 =====
-- 91) Link das transportadoras (Brenda 26/11): mostrar o CEP embaixo da cidade/UF.
create or replace function public.link_pendentes(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; hoje date := (now() at time zone 'America/Sao_Paulo')::date; r jsonb; sem_nf text[];
begin
  l := public._link_de(p_token);
  update public.transp_links set ultimo_acesso = now(), acessos = acessos + 1 where id = l.id;
  -- parte 88: NFs com reposição ainda sem nova NF (filas de faturamento/digitação, mesma regra da Cobrança em massa),
  -- só tickets do último detalhamento enviado, em aberto e fora da Recuperação de crédito
  select coalesce(array_agg(distinct public.chave_nf(h.nota_ticket)), '{}') into sem_nf
    from public.repo_hist h
    left join public.reposicoes_tk rt on rt.ticket = h.ticket
   where h.envio_id = (select max(id) from public.repo_envios)
     and coalesce(h.nota_ticket, '') <> ''
     and coalesce(rt.status, '') !~* 'RESOLVID|ENCERRAD'
     and coalesce(h.fila_atual, '') !~* 'RECUPERA'
     and (coalesce(h.fila_atual, '') ~* 'AGUARDANDO FATURAMENTO|CONFIRMAR NOVA DATA|DIGITAR PEDIDO DE REPOSI|UPLOAD DE ARQUIVO'
          or not exists (select 1 from public.repo_hist y where y.ticket = h.ticket and y.nf_nova <> ''));
  select coalesce(jsonb_agg(jsonb_build_object(
           'pedido', b.pedido, 'nf', b.nf, 'transportadora', b.transportadora, 'cidade', b.cidade, 'uf', b.uf, 'cep', nullif(regexp_replace(coalesce(b.extra ->> 'cep', ''), '\D', '', 'g'), ''),
           'prometido', coalesce(b.prev_original, b.prev_atual), 'micro', b.micro_status, 'expedicao', b.data_expedicao,
           'nova_antiga', t.nova_data,
           'barrar', be.nf is not null,
           'oc_msg', case when o.nf is not null then left(o.mensagem, 500) end, 'oc_em', o.mensagem_em, 'oc_motivo', o.motivo,
           'nf_repo', tn.nf_repo, 'repo_tipo', tn.tipo) order by coalesce(b.prev_original, b.prev_atual), b.pedido), '[]'::jsonb)
    into r
    from public.base_pedidos b
    left join public.tratativas t on t.pedido = b.pedido
    left join lateral (select x.nf from public.barrar_entrega x where x.na_planilha and x.nf = public.chave_nf(b.nf) limit 1) be on true
    left join lateral (select x.nf, x.mensagem, x.mensagem_em, x.motivo from public.ocorrencias_tk x
                        where x.nf = public.chave_nf(b.nf) and coalesce(x.status, '') ilike '%andamento%' and coalesce(x.solicitante, '') ilike 'multi%'
                        order by x.mensagem_em desc nulls last limit 1) o on true
    left join lateral (select x.nf_nova || case when x.serie is not null and position('-' in x.nf_nova) = 0 then '-' || x.serie else '' end as nf_repo, x.tipo
                         from public.troca_notas x where x.pedido = b.pedido and coalesce(x.nf_nova, '') <> ''
                        order by x.data_emissao desc nulls last limit 1) tn on true
   where b.transportadora = any (l.transportadoras)
     and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%'
     and not exists (select 1 from public.intelipost_fechados f where f.pedido = b.pedido)
     and b.data_expedicao is not null
     -- parte 89: status Intelipost Despachado, Falha ao criar pedido, Criado e Pré-lista de postagem não entram
     and trim(coalesce(b.status_intelipost, '')) !~* '^(despachado|falha ao criar|criado|pr[eé][- ]?lista)'
     -- parte 88: ocorrência com status Novo (a Multimóveis deve o retorno) e reposição sem nova NF saem da lista
     and not exists (select 1 from public.ocorrencias_tk z where z.nf = public.chave_nf(b.nf) and coalesce(z.status, '') ilike 'novo%')
     and not (public.chave_nf(b.nf) = any (sem_nf))
     -- parte 87: Barrar concluído (aprovado e confirmado no portal pelo robô) sai da lista
     and not exists (select 1 from public.barrar_entrega z where z.nf = public.chave_nf(b.nf) and z.decisao = 'barrar' and z.portal_status = 'feito')
     and (t.nova_data is null or t.nova_data < hoje)
     and (coalesce(b.prev_original, b.prev_atual) <= hoje + 1 or coalesce(b.range_atrasos, '') ilike 'vencido%' or t.nova_data < hoje);
  -- KPI (parte 86): guarda cada acesso com os pedidos que a transportadora viu
  insert into public.link_acessos (link_id, nome, qtd, pedidos)
  select l.id, l.nome, jsonb_array_length(r), coalesce(array(select e ->> 'pedido' from jsonb_array_elements(r) e), '{}');
  return jsonb_build_object('nome', l.nome, 'hoje', hoje, 'itens', r);
end $$;
revoke all on function public.link_pendentes(text) from public;
grant execute on function public.link_pendentes(text) to anon, authenticated;





notify pgrst, 'reload schema';

-- ===== parte 92 =====
-- 92) Tickets abertos (Brenda 26/11): quando a nota tem mais de um ticket, guardar a fila de cada um
--     (coluna filas: uma linha por ticket, "número<TAB>fila"). Depois de rodar, suba de novo a planilha de tickets.
alter table public.tickets_abertos add column if not exists filas text;
create or replace function public.importar_tickets(linhas jsonb, limpar boolean, arquivo text, total integer)
returns integer
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Faça login.'; end if;
  if public.e_sac() then raise exception 'O login do SAC só consulta.'; end if;
  if limpar then
    delete from public.tickets_abertos where true;
    insert into public.tickets_info (id, arquivo, linhas, enviado_por, enviado_em)
    values (1, arquivo, total, auth.jwt() ->> 'email', now())
    on conflict (id) do update set arquivo = excluded.arquivo, linhas = excluded.linhas,
      enviado_por = excluded.enviado_por, enviado_em = excluded.enviado_em;
  end if;
  insert into public.tickets_abertos (nf, fila, tipo, motivo, id_ticket, criado_em, qtd, filas)
  select r.nf, r.fila, r.tipo, r.motivo, r.id_ticket, r.criado_em, coalesce(r.qtd, 1), left(r.filas, 4000)
  from jsonb_to_recordset(linhas) as r(nf text, fila text, tipo text, motivo text, id_ticket text, criado_em timestamptz, qtd integer, filas text)
  where r.nf is not null and r.nf <> ''
  on conflict (nf) do update set fila = excluded.fila, tipo = excluded.tipo, motivo = excluded.motivo,
    id_ticket = excluded.id_ticket, criado_em = excluded.criado_em, qtd = excluded.qtd, filas = excluded.filas;
  return (select count(*) from public.tickets_abertos);
end $$;
revoke all on function public.importar_tickets(jsonb, boolean, text, integer) from public, anon;
grant execute on function public.importar_tickets(jsonb, boolean, text, integer) to authenticated;

notify pgrst, 'reload schema';

-- ===== parte 93 =====
-- 93) Link das transportadoras (Brenda 26/11): a transportadora vê a performance do mês dela (mesma conta da Visão Gerencial:
--     (entregues no prazo + em aberto sem atraso) ÷ (entregues + em aberto), sem cancelados, mês = criação do pedido)
--     e o gráfico de Produtividade (entregues por dia nos últimos 14 dias, atrasados hoje e o que vence nos próximos 14).
--     Só números agregados dos pedidos dela; nenhum dado de cliente.
create or replace function public.link_desempenho(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; hoje date := (now() at time zone 'America/Sao_Paulo')::date; r jsonb;
begin
  l := public._link_de(p_token);
  with b as (
    select coalesce(x.prev_original, x.prev_atual) as prom, x.data_criacao, x.data_entrega,
           coalesce(x.status_intelipost, '') ilike 'entregue%' as ent, coalesce(x.status_intelipost, '') ilike 'cancelado%' as canc,
           coalesce(x.status_prazo, '') ilike '%fora do prazo%' as fora, coalesce(x.range_atrasos, '') as rg
      from public.base_pedidos x where x.transportadora = any (l.transportadoras)),
  c as (
    select *, case when ent then case when fora or (data_entrega is not null and prom is not null and data_entrega > prom) then 'ent_atraso' else 'ent_prazo' end
                   when canc then 'cancelado'
                   when (rg <> '' and rg ilike 'vencido%') or (rg = '' and prom < hoje) then 'ab_atraso' else 'ab_prazo' end as sit
      from b)
  select jsonb_build_object(
    'hoje', hoje,
    'meses', coalesce((select jsonb_agg(jsonb_build_object('mes', m, 'volume', v, 'ent_prazo', ep, 'ent_atraso', ea, 'ab_prazo', ap, 'ab_atraso', aa) order by m)
       from (select to_char(data_criacao, 'YYYY-MM') m, count(*) filter (where sit <> 'cancelado') v,
                    count(*) filter (where sit = 'ent_prazo') ep, count(*) filter (where sit = 'ent_atraso') ea,
                    count(*) filter (where sit = 'ab_prazo') ap, count(*) filter (where sit = 'ab_atraso') aa
               from c where data_criacao >= date_trunc('month', hoje) - interval '2 months' group by 1) z), '[]'::jsonb),
    'entregues', coalesce((select jsonb_object_agg(d, jsonb_build_array(n, na)) from
       (select data_entrega::text d, count(*) n, count(*) filter (where sit = 'ent_atraso') na from c
         where ent and data_entrega between hoje - 14 and hoje group by 1) z), '{}'::jsonb),
    'vencem', coalesce((select jsonb_object_agg(d, n) from
       (select prom::text d, count(*) n from c where sit = 'ab_prazo' and prom between hoje and hoje + 14 group by 1) z), '{}'::jsonb),
    'atrasados', (select count(*) from c where sit = 'ab_atraso'))
  into r;
  return r;
end $$;
revoke all on function public.link_desempenho(text) from public;
grant execute on function public.link_desempenho(text) to anon, authenticated;
notify pgrst, 'reload schema';
-- 94) Link das transportadoras (Brenda 27/11): o link deu "statement timeout".
-- Mesma regra da parte 91, só mais rápida: primeiro separa os pedidos candidatos com os filtros baratos
-- (transportadora, em aberto, expedido, prometido até amanhã / vencido), calcula a chave da NF uma vez
-- e só depois olha ocorrências, reposição, barrar e troca de notas.
create or replace function public.link_pendentes(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; hoje date := (now() at time zone 'America/Sao_Paulo')::date; r jsonb; sem_nf text[];
begin
  l := public._link_de(p_token);
  update public.transp_links set ultimo_acesso = now(), acessos = acessos + 1 where id = l.id;
  select coalesce(array_agg(distinct public.chave_nf(h.nota_ticket)), '{}') into sem_nf
    from public.repo_hist h
    left join public.reposicoes_tk rt on rt.ticket = h.ticket
   where h.envio_id = (select max(id) from public.repo_envios)
     and coalesce(h.nota_ticket, '') <> ''
     and coalesce(rt.status, '') !~* 'RESOLVID|ENCERRAD'
     and coalesce(h.fila_atual, '') !~* 'RECUPERA'
     and (coalesce(h.fila_atual, '') ~* 'AGUARDANDO FATURAMENTO|CONFIRMAR NOVA DATA|DIGITAR PEDIDO DE REPOSI|UPLOAD DE ARQUIVO'
          or not exists (select 1 from public.repo_hist y where y.ticket = h.ticket and y.nf_nova <> ''));
  with cand as materialized (
    select b.pedido, b.nf, public.chave_nf(b.nf) as k, b.transportadora, b.cidade, b.uf, b.extra ->> 'cep' as cep,
           coalesce(b.prev_original, b.prev_atual) as prometido, b.micro_status, b.data_expedicao, t.nova_data
      from public.base_pedidos b
      left join public.tratativas t on t.pedido = b.pedido
     where b.transportadora = any (l.transportadoras)
       and b.data_expedicao is not null
       and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%'
       and trim(coalesce(b.status_intelipost, '')) !~* '^(despachado|falha ao criar|criado|pr[eé][- ]?lista)'
       and (t.nova_data is null or t.nova_data < hoje)
       and (coalesce(b.prev_original, b.prev_atual) <= hoje + 1 or coalesce(b.range_atrasos, '') ilike 'vencido%' or t.nova_data < hoje)
  ), ok as materialized (
    select c.* from cand c
     where not exists (select 1 from public.intelipost_fechados f where f.pedido = c.pedido)
       and not exists (select 1 from public.ocorrencias_tk z where z.nf = c.k and coalesce(z.status, '') ilike 'novo%')
       and not (c.k = any (sem_nf))
       and not exists (select 1 from public.barrar_entrega z where z.nf = c.k and z.decisao = 'barrar' and z.portal_status = 'feito')
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'pedido', c.pedido, 'nf', c.nf, 'transportadora', c.transportadora, 'cidade', c.cidade, 'uf', c.uf, 'cep', nullif(regexp_replace(coalesce(c.cep, ''), '\D', '', 'g'), ''),
           'prometido', c.prometido, 'micro', c.micro_status, 'expedicao', c.data_expedicao,
           'nova_antiga', c.nova_data,
           'barrar', be.nf is not null,
           'oc_msg', case when o.nf is not null then left(o.mensagem, 500) end, 'oc_em', o.mensagem_em, 'oc_motivo', o.motivo,
           'nf_repo', tn.nf_repo, 'repo_tipo', tn.tipo) order by c.prometido, c.pedido), '[]'::jsonb)
    into r
    from ok c
    left join lateral (select x.nf from public.barrar_entrega x where x.na_planilha and x.nf = c.k limit 1) be on true
    left join lateral (select x.nf, x.mensagem, x.mensagem_em, x.motivo from public.ocorrencias_tk x
                        where x.nf = c.k and coalesce(x.status, '') ilike '%andamento%' and coalesce(x.solicitante, '') ilike 'multi%'
                        order by x.mensagem_em desc nulls last limit 1) o on true
    left join lateral (select x.nf_nova || case when x.serie is not null and position('-' in x.nf_nova) = 0 then '-' || x.serie else '' end as nf_repo, x.tipo
                         from public.troca_notas x where x.pedido = c.pedido and coalesce(x.nf_nova, '') <> ''
                        order by x.data_emissao desc nulls last limit 1) tn on true;
  insert into public.link_acessos (link_id, nome, qtd, pedidos)
  select l.id, l.nome, jsonb_array_length(r), coalesce(array(select e ->> 'pedido' from jsonb_array_elements(r) e), '{}');
  return jsonb_build_object('nome', l.nome, 'hoje', hoje, 'itens', r);
end $$;
revoke all on function public.link_pendentes(text) from public;
grant execute on function public.link_pendentes(text) to anon, authenticated;
create index if not exists repo_hist_envio on public.repo_hist (envio_id);

notify pgrst, 'reload schema';
-- 95) Link das transportadoras (Brenda 27/11): a transportadora pode salvar só o MOTIVO + observação, sem nova data
--     (ex.: Extravio, ainda sem data). O pedido continua na lista (ainda falta a data) e mostra o retorno salvo.
--     Precisa ter rodado a parte 94 antes.
create or replace function public.link_responder(p_token text, p_itens jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; hoje date := (now() at time zone 'America/Sao_Paulo')::date; x record; d date; ok int := 0; rec int := 0;
  motivos text[] := array['Em rota de entrega','Reagendado com o cliente','Cliente ausente','Endereço não localizado','Aguardando transferência','Atraso operacional','Avaria',
                          'Não chegou em nosso CD','Extravio','Aguardando retorno da Multimóveis','Falta de volumes','Outro'];
begin
  l := public._link_de(p_token);
  if jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) > 500 then raise exception 'Envio inválido.'; end if;
  perform set_config('painel.link', left(l.nome, 60), true);
  for x in select * from jsonb_to_recordset(p_itens) as y(pedido text, nova_data text, motivo text, obs text, sku text) loop
    begin
      d := case when coalesce(x.nova_data, '') ~ '^\d{4}-\d{2}-\d{2}$' then x.nova_data::date end;
      -- parte 95: a data é opcional (ex.: Extravio sem nova data ainda); se vier, tem que ser de hoje a 90 dias
      if (coalesce(x.nova_data, '') <> '' and (d is null or d < hoje or d > hoje + 90)) or not (x.motivo = any (motivos))
         or (x.motivo = 'Falta de volumes' and nullif(trim(coalesce(x.sku, '')), '') is null)
         or not exists (select 1 from public.base_pedidos b where b.pedido = x.pedido and b.transportadora = any (l.transportadoras)
                          and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%') then
        rec := rec + 1; continue;
      end if;
      insert into public.tratativas (pedido, nova_data, observacao)
      values (x.pedido, d, left('Transportadora: ' || x.motivo || case when d is null then ' (sem nova data)' else '' end
        || case when x.motivo = 'Falta de volumes' then ' · SKU ' || left(trim(x.sku), 200) else '' end
        || coalesce(' · ' || nullif(trim(x.obs), ''), ''), 1000))
      on conflict (pedido) do update set nova_data = coalesce(excluded.nova_data, public.tratativas.nova_data), observacao = excluded.observacao;
      insert into public.link_respostas (link_id, nome, pedido, nova_data, motivo, sku, obs, prometido, transportadora, nf)
      select l.id, l.nome, x.pedido, d, x.motivo, case when x.motivo = 'Falta de volumes' then left(trim(x.sku), 200) end, left(nullif(trim(x.obs), ''), 300),
             coalesce(b.prev_original, b.prev_atual), b.transportadora, b.nf
        from public.base_pedidos b where b.pedido = x.pedido;
      ok := ok + 1;
    exception when others then rec := rec + 1;
    end;
  end loop;
  if ok > 0 then update public.transp_links set ultima_resposta = now(), respostas = respostas + ok where id = l.id; end if;
  return jsonb_build_object('gravados', ok, 'recusados', rec);
end $$;
revoke all on function public.link_responder(text, jsonb) from public;
grant execute on function public.link_responder(text, jsonb) to anon, authenticated;

create or replace function public.link_pendentes(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; hoje date := (now() at time zone 'America/Sao_Paulo')::date; r jsonb; sem_nf text[];
begin
  l := public._link_de(p_token);
  update public.transp_links set ultimo_acesso = now(), acessos = acessos + 1 where id = l.id;
  select coalesce(array_agg(distinct public.chave_nf(h.nota_ticket)), '{}') into sem_nf
    from public.repo_hist h
    left join public.reposicoes_tk rt on rt.ticket = h.ticket
   where h.envio_id = (select max(id) from public.repo_envios)
     and coalesce(h.nota_ticket, '') <> ''
     and coalesce(rt.status, '') !~* 'RESOLVID|ENCERRAD'
     and coalesce(h.fila_atual, '') !~* 'RECUPERA'
     and (coalesce(h.fila_atual, '') ~* 'AGUARDANDO FATURAMENTO|CONFIRMAR NOVA DATA|DIGITAR PEDIDO DE REPOSI|UPLOAD DE ARQUIVO'
          or not exists (select 1 from public.repo_hist y where y.ticket = h.ticket and y.nf_nova <> ''));
  with cand as materialized (
    select b.pedido, b.nf, public.chave_nf(b.nf) as k, b.transportadora, b.cidade, b.uf, b.extra ->> 'cep' as cep,
           coalesce(b.prev_original, b.prev_atual) as prometido, b.micro_status, b.data_expedicao, t.nova_data
      from public.base_pedidos b
      left join public.tratativas t on t.pedido = b.pedido
     where b.transportadora = any (l.transportadoras)
       and b.data_expedicao is not null
       and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%'
       and trim(coalesce(b.status_intelipost, '')) !~* '^(despachado|falha ao criar|criado|pr[eé][- ]?lista)'
       and (t.nova_data is null or t.nova_data < hoje)
       and (coalesce(b.prev_original, b.prev_atual) <= hoje + 1 or coalesce(b.range_atrasos, '') ilike 'vencido%' or t.nova_data < hoje)
  ), ok as materialized (
    select c.* from cand c
     where not exists (select 1 from public.intelipost_fechados f where f.pedido = c.pedido)
       and not exists (select 1 from public.ocorrencias_tk z where z.nf = c.k and coalesce(z.status, '') ilike 'novo%')
       and not (c.k = any (sem_nf))
       and not exists (select 1 from public.barrar_entrega z where z.nf = c.k and z.decisao = 'barrar' and z.portal_status = 'feito')
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'pedido', c.pedido, 'nf', c.nf, 'transportadora', c.transportadora, 'cidade', c.cidade, 'uf', c.uf, 'cep', nullif(regexp_replace(coalesce(c.cep, ''), '\D', '', 'g'), ''),
           'prometido', c.prometido, 'micro', c.micro_status, 'expedicao', c.data_expedicao,
           'nova_antiga', c.nova_data,
           'barrar', be.nf is not null,
           'oc_msg', case when o.nf is not null then left(o.mensagem, 500) end, 'oc_em', o.mensagem_em, 'oc_motivo', o.motivo,
           'nf_repo', tn.nf_repo, 'repo_tipo', tn.tipo,
           'sd_motivo', sd.motivo, 'sd_obs', sd.obs, 'sd_sku', sd.sku, 'sd_em', sd.em) order by c.prometido, c.pedido), '[]'::jsonb)
    into r
    from ok c
    left join lateral (select x.nf from public.barrar_entrega x where x.na_planilha and x.nf = c.k limit 1) be on true
    left join lateral (select x.nf, x.mensagem, x.mensagem_em, x.motivo from public.ocorrencias_tk x
                        where x.nf = c.k and coalesce(x.status, '') ilike '%andamento%' and coalesce(x.solicitante, '') ilike 'multi%'
                        order by x.mensagem_em desc nulls last limit 1) o on true
    left join lateral (select x.nf_nova || case when x.serie is not null and position('-' in x.nf_nova) = 0 then '-' || x.serie else '' end as nf_repo, x.tipo
                         from public.troca_notas x where x.pedido = c.pedido and coalesce(x.nf_nova, '') <> ''
                        order by x.data_emissao desc nulls last limit 1) tn on true
    -- parte 95: último retorno SEM data que a transportadora deu (motivo + observação), para mostrar e preencher de novo
    left join lateral (select x.motivo, x.obs, x.sku, x.em from public.link_respostas x
                        where x.pedido = c.pedido and x.nova_data is null order by x.em desc limit 1) sd on true;
  insert into public.link_acessos (link_id, nome, qtd, pedidos)
  select l.id, l.nome, jsonb_array_length(r), coalesce(array(select e ->> 'pedido' from jsonb_array_elements(r) e), '{}');
  return jsonb_build_object('nome', l.nome, 'hoje', hoje, 'itens', r);
end $$;
revoke all on function public.link_pendentes(text) from public;
grant execute on function public.link_pendentes(text) to anon, authenticated;

notify pgrst, 'reload schema';
-- 96) Link das transportadoras (Brenda 27/11): card "Pedidos retornados" — tudo o que a transportadora já respondeu
--     pelo link nos últimos 30 dias (último retorno de cada pedido), para ela conferir que o retorno ficou salvo.
--     Precisa ter rodado a parte 95 antes.
create index if not exists link_respostas_em on public.link_respostas (em);
create or replace function public.link_pendentes(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; hoje date := (now() at time zone 'America/Sao_Paulo')::date; r jsonb; sem_nf text[]; ret jsonb;
begin
  l := public._link_de(p_token);
  update public.transp_links set ultimo_acesso = now(), acessos = acessos + 1 where id = l.id;
  select coalesce(array_agg(distinct public.chave_nf(h.nota_ticket)), '{}') into sem_nf
    from public.repo_hist h
    left join public.reposicoes_tk rt on rt.ticket = h.ticket
   where h.envio_id = (select max(id) from public.repo_envios)
     and coalesce(h.nota_ticket, '') <> ''
     and coalesce(rt.status, '') !~* 'RESOLVID|ENCERRAD'
     and coalesce(h.fila_atual, '') !~* 'RECUPERA'
     and (coalesce(h.fila_atual, '') ~* 'AGUARDANDO FATURAMENTO|CONFIRMAR NOVA DATA|DIGITAR PEDIDO DE REPOSI|UPLOAD DE ARQUIVO'
          or not exists (select 1 from public.repo_hist y where y.ticket = h.ticket and y.nf_nova <> ''));
  with cand as materialized (
    select b.pedido, b.nf, public.chave_nf(b.nf) as k, b.transportadora, b.cidade, b.uf, b.extra ->> 'cep' as cep,
           coalesce(b.prev_original, b.prev_atual) as prometido, b.micro_status, b.data_expedicao, t.nova_data
      from public.base_pedidos b
      left join public.tratativas t on t.pedido = b.pedido
     where b.transportadora = any (l.transportadoras)
       and b.data_expedicao is not null
       and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%'
       and trim(coalesce(b.status_intelipost, '')) !~* '^(despachado|falha ao criar|criado|pr[eé][- ]?lista)'
       and (t.nova_data is null or t.nova_data < hoje)
       and (coalesce(b.prev_original, b.prev_atual) <= hoje + 1 or coalesce(b.range_atrasos, '') ilike 'vencido%' or t.nova_data < hoje)
  ), ok as materialized (
    select c.* from cand c
     where not exists (select 1 from public.intelipost_fechados f where f.pedido = c.pedido)
       and not exists (select 1 from public.ocorrencias_tk z where z.nf = c.k and coalesce(z.status, '') ilike 'novo%')
       and not (c.k = any (sem_nf))
       and not exists (select 1 from public.barrar_entrega z where z.nf = c.k and z.decisao = 'barrar' and z.portal_status = 'feito')
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'pedido', c.pedido, 'nf', c.nf, 'transportadora', c.transportadora, 'cidade', c.cidade, 'uf', c.uf, 'cep', nullif(regexp_replace(coalesce(c.cep, ''), '\D', '', 'g'), ''),
           'prometido', c.prometido, 'micro', c.micro_status, 'expedicao', c.data_expedicao,
           'nova_antiga', c.nova_data,
           'barrar', be.nf is not null,
           'oc_msg', case when o.nf is not null then left(o.mensagem, 500) end, 'oc_em', o.mensagem_em, 'oc_motivo', o.motivo,
           'nf_repo', tn.nf_repo, 'repo_tipo', tn.tipo,
           'sd_motivo', sd.motivo, 'sd_obs', sd.obs, 'sd_sku', sd.sku, 'sd_em', sd.em) order by c.prometido, c.pedido), '[]'::jsonb)
    into r
    from ok c
    left join lateral (select x.nf from public.barrar_entrega x where x.na_planilha and x.nf = c.k limit 1) be on true
    left join lateral (select x.nf, x.mensagem, x.mensagem_em, x.motivo from public.ocorrencias_tk x
                        where x.nf = c.k and coalesce(x.status, '') ilike '%andamento%' and coalesce(x.solicitante, '') ilike 'multi%'
                        order by x.mensagem_em desc nulls last limit 1) o on true
    left join lateral (select x.nf_nova || case when x.serie is not null and position('-' in x.nf_nova) = 0 then '-' || x.serie else '' end as nf_repo, x.tipo
                         from public.troca_notas x where x.pedido = c.pedido and coalesce(x.nf_nova, '') <> ''
                        order by x.data_emissao desc nulls last limit 1) tn on true
    -- parte 95: último retorno SEM data que a transportadora deu (motivo + observação), para mostrar e preencher de novo
    left join lateral (select x.motivo, x.obs, x.sku, x.em from public.link_respostas x
                        where x.pedido = c.pedido and x.nova_data is null order by x.em desc limit 1) sd on true;
  insert into public.link_acessos (link_id, nome, qtd, pedidos)
  select l.id, l.nome, jsonb_array_length(r), coalesce(array(select e ->> 'pedido' from jsonb_array_elements(r) e), '{}');
  -- parte 96: pedidos que a transportadora já retornou pelo link (últimos 30 dias), com o último retorno de cada um
  select coalesce(jsonb_agg(jsonb_build_object(
           'pedido', x.pedido, 'nf', coalesce(b.nf, x.nf), 'cidade', b.cidade, 'uf', b.uf,
           'cep', nullif(regexp_replace(coalesce(b.extra ->> 'cep', ''), '\D', '', 'g'), ''),
           'prometido', coalesce(b.prev_original, b.prev_atual, x.prometido), 'micro', b.micro_status,
           'situacao', case when b.pedido is null then 'fora' when coalesce(b.status_intelipost, '') ilike 'entregue%' then 'entregue'
                            when coalesce(b.status_intelipost, '') ilike 'cancelado%' then 'cancelado' else 'aberto' end,
           'r_nova', x.nova_data, 'r_motivo', x.motivo, 'r_obs', x.obs, 'r_sku', x.sku, 'r_em', x.em, 'r_qtd', x.qtd) order by x.em desc), '[]'::jsonb)
    into ret
    from (select distinct on (y.pedido) y.*, count(*) over (partition by y.pedido) as qtd
            from public.link_respostas y
           where y.em >= now() - interval '30 days' and (y.link_id = l.id or y.transportadora = any (l.transportadoras))
           order by y.pedido, y.em desc) x
    left join public.base_pedidos b on b.pedido = x.pedido;
  return jsonb_build_object('nome', l.nome, 'hoje', hoje, 'itens', r, 'retornados', ret);
end $$;
revoke all on function public.link_pendentes(text) from public;
grant execute on function public.link_pendentes(text) to anon, authenticated;

notify pgrst, 'reload schema';

-- PARTE 97) Reposição pré-entrega › Falta de volumes (Brenda 27/11)
-- O robô lê no portal do transportador as reposições Novo + Falta de volumes (matriz: séries 7, 4 e 31),
-- os volumes da NF (janela "Criar Ticket", sem adicionar nada), a foto anexada e o pedido no 360 (venda, SKU, tickets).
-- No E-loggia a equipe marca qual volume está com a transportadora (pela foto) e o painel mostra qual repor.
-- Nada é solicitado automaticamente.
create table if not exists public.repo_pre (
  nf            text primary key,          -- como no portal: 658695-7
  motivo        text,
  status_portal text,
  transp        text,
  solicitado    text,                      -- data da solicitação (texto do portal)
  qtd_volumes   text,
  serie         text,
  volumes       text[],                    -- códigos de volume da NF (janela Criar Ticket)
  fotos         text[],                    -- endereços das fotos anexadas pela transportadora
  venda         boolean,                   -- achou a NF em 360 › Hub › Pedidos
  status_360    text,
  data_360      text,
  sku           text[],
  tickets       jsonb,                     -- [{fila, tipo, situacao}]
  tem_devolucao boolean,
  na_lista      boolean not null default true,
  robo_msg      text,
  analisado_em  timestamptz,
  vol_posse     text[],                    -- marcado pela equipe: volume(s) que estão com a transportadora (foto)
  marcado_por   text,
  marcado_em    timestamptz,
  obs           text,
  criado_em     timestamptz not null default now()
);
alter table public.repo_pre enable row level security;
revoke all on public.repo_pre from anon;
grant select, insert, update, delete on public.repo_pre to authenticated;
drop policy if exists "logistica cuida" on public.repo_pre;
create policy "logistica cuida" on public.repo_pre for all to authenticated using ((select not public.e_sac())) with check ((select not public.e_sac()));

create or replace function public.rodar_robo_repopre()
returns void language plpgsql security definer set search_path = public as $$
declare tk text;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  begin select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null; end;
  if tk is null then raise exception 'Falta o token do robô no Supabase (github_robo_token).'; end if;
  perform net.http_post(
    url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-ssw.yml/dispatches',
    headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                  'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
    body := jsonb_build_object('ref', 'main', 'inputs', jsonb_build_object('modo', 'repo-pre')));
end $$;
revoke all on function public.rodar_robo_repopre() from public, anon;
grant execute on function public.rodar_robo_repopre() to authenticated;

-- 98) Link das transportadoras (Brenda 27/11): a "Nota de reposição" também vem do último detalhamento de tickets
--     (aba Reposições, NF emitida Promob), não só da lista do Ajuste Intelipost (troca_notas). Ex.: NF 12965-34.
--     Igual à parte 96 nas outras regras. Precisa ter rodado as partes 95 e 96 antes.
create index if not exists link_respostas_em on public.link_respostas (em);
create or replace function public.link_pendentes(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; hoje date := (now() at time zone 'America/Sao_Paulo')::date; r jsonb; sem_nf text[]; ret jsonb;
begin
  l := public._link_de(p_token);
  update public.transp_links set ultimo_acesso = now(), acessos = acessos + 1 where id = l.id;
  select coalesce(array_agg(distinct public.chave_nf(h.nota_ticket)), '{}') into sem_nf
    from public.repo_hist h
    left join public.reposicoes_tk rt on rt.ticket = h.ticket
   where h.envio_id = (select max(id) from public.repo_envios)
     and coalesce(h.nota_ticket, '') <> ''
     and coalesce(rt.status, '') !~* 'RESOLVID|ENCERRAD'
     and coalesce(h.fila_atual, '') !~* 'RECUPERA'
     and (coalesce(h.fila_atual, '') ~* 'AGUARDANDO FATURAMENTO|CONFIRMAR NOVA DATA|DIGITAR PEDIDO DE REPOSI|UPLOAD DE ARQUIVO'
          or not exists (select 1 from public.repo_hist y where y.ticket = h.ticket and y.nf_nova <> ''));
  with cand as materialized (
    select b.pedido, b.nf, public.chave_nf(b.nf) as k, b.transportadora, b.cidade, b.uf, b.extra ->> 'cep' as cep,
           coalesce(b.prev_original, b.prev_atual) as prometido, b.micro_status, b.data_expedicao, t.nova_data
      from public.base_pedidos b
      left join public.tratativas t on t.pedido = b.pedido
     where b.transportadora = any (l.transportadoras)
       and b.data_expedicao is not null
       and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%'
       and trim(coalesce(b.status_intelipost, '')) !~* '^(despachado|falha ao criar|criado|pr[eé][- ]?lista)'
       and (t.nova_data is null or t.nova_data < hoje)
       and (coalesce(b.prev_original, b.prev_atual) <= hoje + 1 or coalesce(b.range_atrasos, '') ilike 'vencido%' or t.nova_data < hoje)
  ), rh as materialized (   -- parte 98: NF de reposição do último detalhamento (série pela chave de acesso: posições 23-25)
    select distinct on (k) k, nf_repo, tipo, em from (
      select public.chave_nf(h.nota_ticket) as k,
             h.nf_nova || case when position('-' in h.nf_nova) = 0 and coalesce(h.chave_nf_nova, '') ~ '^\d{44}$'
                               then '-' || (substr(h.chave_nf_nova, 23, 3)::int)::text else '' end as nf_repo,
             h.tipo_reposicao as tipo, h.data_emissao_nf as em
        from public.repo_hist h
       where h.envio_id = (select max(id) from public.repo_envios) and h.nf_nova <> '' and coalesce(h.nota_ticket, '') <> '') z
     order by k, em desc nulls last
  ), ok as materialized (
    select c.* from cand c
     where not exists (select 1 from public.intelipost_fechados f where f.pedido = c.pedido)
       and not exists (select 1 from public.ocorrencias_tk z where z.nf = c.k and coalesce(z.status, '') ilike 'novo%')
       and not (c.k = any (sem_nf))
       and not exists (select 1 from public.barrar_entrega z where z.nf = c.k and z.decisao = 'barrar' and z.portal_status = 'feito')
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'pedido', c.pedido, 'nf', c.nf, 'transportadora', c.transportadora, 'cidade', c.cidade, 'uf', c.uf, 'cep', nullif(regexp_replace(coalesce(c.cep, ''), '\D', '', 'g'), ''),
           'prometido', c.prometido, 'micro', c.micro_status, 'expedicao', c.data_expedicao,
           'nova_antiga', c.nova_data,
           'barrar', be.nf is not null,
           'oc_msg', case when o.nf is not null then left(o.mensagem, 500) end, 'oc_em', o.mensagem_em, 'oc_motivo', o.motivo,
           'nf_repo', coalesce(tn.nf_repo, rh.nf_repo), 'repo_tipo', coalesce(tn.tipo, rh.tipo),
           'sd_motivo', sd.motivo, 'sd_obs', sd.obs, 'sd_sku', sd.sku, 'sd_em', sd.em) order by c.prometido, c.pedido), '[]'::jsonb)
    into r
    from ok c
    left join lateral (select x.nf from public.barrar_entrega x where x.na_planilha and x.nf = c.k limit 1) be on true
    left join lateral (select x.nf, x.mensagem, x.mensagem_em, x.motivo from public.ocorrencias_tk x
                        where x.nf = c.k and coalesce(x.status, '') ilike '%andamento%' and coalesce(x.solicitante, '') ilike 'multi%'
                        order by x.mensagem_em desc nulls last limit 1) o on true
    left join lateral (select x.nf_nova || case when x.serie is not null and position('-' in x.nf_nova) = 0 then '-' || x.serie else '' end as nf_repo, x.tipo
                         from public.troca_notas x where x.pedido = c.pedido and coalesce(x.nf_nova, '') <> ''
                        order by x.data_emissao desc nulls last limit 1) tn on true
    left join rh on rh.k = c.k
    -- parte 95: último retorno SEM data que a transportadora deu (motivo + observação), para mostrar e preencher de novo
    left join lateral (select x.motivo, x.obs, x.sku, x.em from public.link_respostas x
                        where x.pedido = c.pedido and x.nova_data is null order by x.em desc limit 1) sd on true;
  insert into public.link_acessos (link_id, nome, qtd, pedidos)
  select l.id, l.nome, jsonb_array_length(r), coalesce(array(select e ->> 'pedido' from jsonb_array_elements(r) e), '{}');
  -- parte 96: pedidos que a transportadora já retornou pelo link (últimos 30 dias), com o último retorno de cada um
  select coalesce(jsonb_agg(jsonb_build_object(
           'pedido', x.pedido, 'nf', coalesce(b.nf, x.nf), 'cidade', b.cidade, 'uf', b.uf,
           'cep', nullif(regexp_replace(coalesce(b.extra ->> 'cep', ''), '\D', '', 'g'), ''),
           'prometido', coalesce(b.prev_original, b.prev_atual, x.prometido), 'micro', b.micro_status,
           'situacao', case when b.pedido is null then 'fora' when coalesce(b.status_intelipost, '') ilike 'entregue%' then 'entregue'
                            when coalesce(b.status_intelipost, '') ilike 'cancelado%' then 'cancelado' else 'aberto' end,
           'r_nova', x.nova_data, 'r_motivo', x.motivo, 'r_obs', x.obs, 'r_sku', x.sku, 'r_em', x.em, 'r_qtd', x.qtd) order by x.em desc), '[]'::jsonb)
    into ret
    from (select distinct on (y.pedido) y.*, count(*) over (partition by y.pedido) as qtd
            from public.link_respostas y
           where y.em >= now() - interval '30 days' and (y.link_id = l.id or y.transportadora = any (l.transportadoras))
           order by y.pedido, y.em desc) x
    left join public.base_pedidos b on b.pedido = x.pedido;
  return jsonb_build_object('nome', l.nome, 'hoje', hoje, 'itens', r, 'retornados', ret);
end $$;
revoke all on function public.link_pendentes(text) from public;
grant execute on function public.link_pendentes(text) to anon, authenticated;

notify pgrst, 'reload schema';

-- PARTE 99) Reposição pré › Falta de volumes: botão "Solicitar reposição" (Brenda 27/11)
-- A equipe clica no E-loggia; o robô cria o ticket no portal (volume faltante) e comenta no ticket de Reposição do 360
-- (login do Eduardo) com o print do rastreio SSW e da solicitação. Precisa ter rodado a parte 97.
alter table public.repo_pre add column if not exists solicitar_status text;      -- pendente | feito | erro
alter table public.repo_pre add column if not exists solicitar_por text;
alter table public.repo_pre add column if not exists solicitar_em timestamptz;
alter table public.repo_pre add column if not exists solicitar_msg text;
alter table public.repo_pre add column if not exists ticket_portal_ok boolean;   -- ticket já criado no portal (não cria de novo)
alter table public.repo_pre add column if not exists ticket_360 text;
alter table public.repo_pre add column if not exists feito_em timestamptz;

create or replace function public.rodar_robo_repopre_solicitar()
returns void language plpgsql security definer set search_path = public as $$
declare tk text;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  begin select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null; end;
  if tk is null then raise exception 'Falta o token do robô no Supabase (github_robo_token).'; end if;
  perform net.http_post(
    url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-ssw.yml/dispatches',
    headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                  'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
    body := jsonb_build_object('ref', 'main', 'inputs', jsonb_build_object('modo', 'repo-pre-solicitar')));
end $$;
revoke all on function public.rodar_robo_repopre_solicitar() from public, anon;
grant execute on function public.rodar_robo_repopre_solicitar() to authenticated;
notify pgrst, 'reload schema';

-- PARTE 100) Link das transportadoras (Brenda 27/11): motivos novos (causas de atraso da malha, resumidas).
--     Os motivos antigos continuam valendo. Igual à parte 95 no resto.
create or replace function public.link_responder(p_token text, p_itens jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; hoje date := (now() at time zone 'America/Sao_Paulo')::date; x record; d date; ok int := 0; rec int := 0;
  motivos text[] := array['Em rota de entrega','Aguardando transferência','Não chegou em nosso CD','Atraso operacional','CT-e emitido com atraso','Aguardando completar carga/rota','Falta de veículo ou motorista','Atraso no redespacho/transbordo','Região atendida só em alguns dias','Alto volume (Black Friday/datas)',
                          'Avaria','Extravio','Falta de volumes','Inversão de volumes','Chuva/estrada interditada','Greve ou manifestação','Retenção fiscal (SEFAZ)','Feriado','Restrição de circulação (rodízio/ZMRC)',
                          'Cliente ausente','Estabelecimento fechado','Endereço não localizado','Cliente mudou-se','Área de risco/difícil acesso','Recusa do cliente','Reagendado com o cliente','Entrega precisa ser agendada','Várias tentativas sem sucesso','Aguardando retorno da Multimóveis',
                          'Prazo prometido menor que o da região','Outro'];
begin
  l := public._link_de(p_token);
  if jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) > 500 then raise exception 'Envio inválido.'; end if;
  perform set_config('painel.link', left(l.nome, 60), true);
  for x in select * from jsonb_to_recordset(p_itens) as y(pedido text, nova_data text, motivo text, obs text, sku text) loop
    begin
      d := case when coalesce(x.nova_data, '') ~ '^\d{4}-\d{2}-\d{2}$' then x.nova_data::date end;
      -- parte 95: a data é opcional (ex.: Extravio sem nova data ainda); se vier, tem que ser de hoje a 90 dias
      if (coalesce(x.nova_data, '') <> '' and (d is null or d < hoje or d > hoje + 90)) or not (x.motivo = any (motivos))
         or (x.motivo = 'Falta de volumes' and nullif(trim(coalesce(x.sku, '')), '') is null)
         or not exists (select 1 from public.base_pedidos b where b.pedido = x.pedido and b.transportadora = any (l.transportadoras)
                          and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%') then
        rec := rec + 1; continue;
      end if;
      insert into public.tratativas (pedido, nova_data, observacao)
      values (x.pedido, d, left('Transportadora: ' || x.motivo || case when d is null then ' (sem nova data)' else '' end
        || case when x.motivo = 'Falta de volumes' then ' · SKU ' || left(trim(x.sku), 200) else '' end
        || coalesce(' · ' || nullif(trim(x.obs), ''), ''), 1000))
      on conflict (pedido) do update set nova_data = coalesce(excluded.nova_data, public.tratativas.nova_data), observacao = excluded.observacao;
      insert into public.link_respostas (link_id, nome, pedido, nova_data, motivo, sku, obs, prometido, transportadora, nf)
      select l.id, l.nome, x.pedido, d, x.motivo, case when x.motivo = 'Falta de volumes' then left(trim(x.sku), 200) end, left(nullif(trim(x.obs), ''), 300),
             coalesce(b.prev_original, b.prev_atual), b.transportadora, b.nf
        from public.base_pedidos b where b.pedido = x.pedido;
      ok := ok + 1;
    exception when others then rec := rec + 1;
    end;
  end loop;
  if ok > 0 then update public.transp_links set ultima_resposta = now(), respostas = respostas + ok where id = l.id; end if;
  return jsonb_build_object('gravados', ok, 'recusados', rec);
end $$;
revoke all on function public.link_responder(text, jsonb) from public;
grant execute on function public.link_responder(text, jsonb) to anon, authenticated;
notify pgrst, 'reload schema';

-- PARTE 101) Reposição pré › Falta de volumes: cadastro de volumes por produto (Brenda 27/11)
-- Planilha "Planilha de estoque Filiais", aba "Base Cadastros": Produto, Código Modelo (= SKU do 360), Qtde Embalagem,
-- Nro Volume, Volume (código), Descrição. Serve para mostrar qual é o volume 1, 2, 3... da NF.
create table if not exists public.vol_cadastro (
  modelo    text not null,      -- Código Modelo (SKU), ex. MP6040.678
  volume    text not null,      -- código do volume, ex. 76280.0002
  nro       integer,            -- Nro Volume (1, 2, 3...)
  qtde      text,
  produto   text,
  descricao text,
  primary key (modelo, volume)
);
create index if not exists vol_cadastro_volume on public.vol_cadastro (volume);
alter table public.vol_cadastro enable row level security;
revoke all on public.vol_cadastro from anon;
grant select, insert, update, delete on public.vol_cadastro to authenticated;
drop policy if exists "logistica cuida" on public.vol_cadastro;
create policy "logistica cuida" on public.vol_cadastro for all to authenticated using ((select not public.e_sac())) with check ((select not public.e_sac()));
notify pgrst, 'reload schema';

-- parte 102: Reposição pré — anotações do portal e rastreio por caso (sugestão por motivo)
alter table public.repo_pre add column if not exists anotacoes jsonb;
alter table public.repo_pre add column if not exists rastreio jsonb;
notify pgrst, 'reload schema';

-- parte 103: link da transportadora › "Retorno inválido" na ocorrência → alerta urgente na Consulta SAC
create table if not exists public.oc_invalida (
  id bigserial primary key,
  pedido text not null,
  nf text,
  transportadora text,
  link_nome text,
  obs text,
  criado_em timestamptz not null default now(),
  verificado_em timestamptz,
  verificado_por text
);
create unique index if not exists oc_invalida_aberta on public.oc_invalida (pedido) where verificado_em is null;
alter table public.oc_invalida enable row level security;
drop policy if exists oc_invalida_ler on public.oc_invalida;
create policy oc_invalida_ler on public.oc_invalida for select to authenticated using (true);
grant select on public.oc_invalida to authenticated;

-- transportadora avisa (pelo link, sem login)
create or replace function public.link_oc_invalida(p_token text, p_pedido text, p_obs text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; b record;
begin
  l := public._link_de(p_token);
  select pedido, nf, transportadora into b from public.base_pedidos where pedido = p_pedido and transportadora = any (l.transportadoras) limit 1;
  if b.pedido is null then raise exception 'Pedido não encontrado para esta transportadora.'; end if;
  insert into public.oc_invalida (pedido, nf, transportadora, link_nome, obs)
  values (b.pedido, b.nf, b.transportadora, left(l.nome, 60), left(nullif(trim(coalesce(p_obs, '')), ''), 500))
  on conflict (pedido) where verificado_em is null do update set obs = coalesce(excluded.obs, public.oc_invalida.obs), criado_em = now();
  return jsonb_build_object('ok', true, 'em', now());
end $$;
revoke all on function public.link_oc_invalida(text, text, text) from public;
grant execute on function public.link_oc_invalida(text, text, text) to anon, authenticated;

-- o link mostra quais pedidos já foram avisados (e ainda não verificados pelo SAC)
create or replace function public.link_oc_invalidas(p_token text)
returns table (pedido text, criado_em timestamptz) language plpgsql security definer set search_path = public as $$
declare l public.transp_links;
begin
  l := public._link_de(p_token);
  return query select o.pedido, o.criado_em from public.oc_invalida o where o.verificado_em is null and o.transportadora = any (l.transportadoras);
end $$;
revoke all on function public.link_oc_invalidas(text) from public;
grant execute on function public.link_oc_invalidas(text) to anon, authenticated;

-- SAC / Logística marca como verificado
create or replace function public.oc_invalida_verificar(p_id bigint)
returns void language sql security definer set search_path = public as $$
  update public.oc_invalida set verificado_em = now(), verificado_por = lower(auth.jwt() ->> 'email') where id = p_id and verificado_em is null;
$$;
revoke all on function public.oc_invalida_verificar(bigint) from public, anon;
grant execute on function public.oc_invalida_verificar(bigint) to authenticated;
notify pgrst, 'reload schema';

-- parte 104: link da transportadora › Pedidos retornados também mostram barrar, retorno da ocorrência (com o botão 'não é válido') e nota de reposição
create or replace function public.link_pendentes(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; hoje date := (now() at time zone 'America/Sao_Paulo')::date; r jsonb; sem_nf text[]; ret jsonb;
begin
  l := public._link_de(p_token);
  update public.transp_links set ultimo_acesso = now(), acessos = acessos + 1 where id = l.id;
  select coalesce(array_agg(distinct public.chave_nf(h.nota_ticket)), '{}') into sem_nf
    from public.repo_hist h
    left join public.reposicoes_tk rt on rt.ticket = h.ticket
   where h.envio_id = (select max(id) from public.repo_envios)
     and coalesce(h.nota_ticket, '') <> ''
     and coalesce(rt.status, '') !~* 'RESOLVID|ENCERRAD'
     and coalesce(h.fila_atual, '') !~* 'RECUPERA'
     and (coalesce(h.fila_atual, '') ~* 'AGUARDANDO FATURAMENTO|CONFIRMAR NOVA DATA|DIGITAR PEDIDO DE REPOSI|UPLOAD DE ARQUIVO'
          or not exists (select 1 from public.repo_hist y where y.ticket = h.ticket and y.nf_nova <> ''));
  with cand as materialized (
    select b.pedido, b.nf, public.chave_nf(b.nf) as k, b.transportadora, b.cidade, b.uf, b.extra ->> 'cep' as cep,
           coalesce(b.prev_original, b.prev_atual) as prometido, b.micro_status, b.data_expedicao, t.nova_data
      from public.base_pedidos b
      left join public.tratativas t on t.pedido = b.pedido
     where b.transportadora = any (l.transportadoras)
       and b.data_expedicao is not null
       and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%'
       and trim(coalesce(b.status_intelipost, '')) !~* '^(despachado|falha ao criar|criado|pr[eé][- ]?lista)'
       and (t.nova_data is null or t.nova_data < hoje)
       and (coalesce(b.prev_original, b.prev_atual) <= hoje + 1 or coalesce(b.range_atrasos, '') ilike 'vencido%' or t.nova_data < hoje)
  ), rh as materialized (   -- parte 98: NF de reposição do último detalhamento (série pela chave de acesso: posições 23-25)
    select distinct on (k) k, nf_repo, tipo, em from (
      select public.chave_nf(h.nota_ticket) as k,
             h.nf_nova || case when position('-' in h.nf_nova) = 0 and coalesce(h.chave_nf_nova, '') ~ '^\d{44}$'
                               then '-' || (substr(h.chave_nf_nova, 23, 3)::int)::text else '' end as nf_repo,
             h.tipo_reposicao as tipo, h.data_emissao_nf as em
        from public.repo_hist h
       where h.envio_id = (select max(id) from public.repo_envios) and h.nf_nova <> '' and coalesce(h.nota_ticket, '') <> '') z
     order by k, em desc nulls last
  ), ok as materialized (
    select c.* from cand c
     where not exists (select 1 from public.intelipost_fechados f where f.pedido = c.pedido)
       and not exists (select 1 from public.ocorrencias_tk z where z.nf = c.k and coalesce(z.status, '') ilike 'novo%')
       and not (c.k = any (sem_nf))
       and not exists (select 1 from public.barrar_entrega z where z.nf = c.k and z.decisao = 'barrar' and z.portal_status = 'feito')
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'pedido', c.pedido, 'nf', c.nf, 'transportadora', c.transportadora, 'cidade', c.cidade, 'uf', c.uf, 'cep', nullif(regexp_replace(coalesce(c.cep, ''), '\D', '', 'g'), ''),
           'prometido', c.prometido, 'micro', c.micro_status, 'expedicao', c.data_expedicao,
           'nova_antiga', c.nova_data,
           'barrar', be.nf is not null,
           'oc_msg', case when o.nf is not null then left(o.mensagem, 500) end, 'oc_em', o.mensagem_em, 'oc_motivo', o.motivo,
           'nf_repo', coalesce(tn.nf_repo, rh.nf_repo), 'repo_tipo', coalesce(tn.tipo, rh.tipo),
           'sd_motivo', sd.motivo, 'sd_obs', sd.obs, 'sd_sku', sd.sku, 'sd_em', sd.em) order by c.prometido, c.pedido), '[]'::jsonb)
    into r
    from ok c
    left join lateral (select x.nf from public.barrar_entrega x where x.na_planilha and x.nf = c.k limit 1) be on true
    left join lateral (select x.nf, x.mensagem, x.mensagem_em, x.motivo from public.ocorrencias_tk x
                        where x.nf = c.k and coalesce(x.status, '') ilike '%andamento%' and coalesce(x.solicitante, '') ilike 'multi%'
                        order by x.mensagem_em desc nulls last limit 1) o on true
    left join lateral (select x.nf_nova || case when x.serie is not null and position('-' in x.nf_nova) = 0 then '-' || x.serie else '' end as nf_repo, x.tipo
                         from public.troca_notas x where x.pedido = c.pedido and coalesce(x.nf_nova, '') <> ''
                        order by x.data_emissao desc nulls last limit 1) tn on true
    left join rh on rh.k = c.k
    -- parte 95: último retorno SEM data que a transportadora deu (motivo + observação), para mostrar e preencher de novo
    left join lateral (select x.motivo, x.obs, x.sku, x.em from public.link_respostas x
                        where x.pedido = c.pedido and x.nova_data is null order by x.em desc limit 1) sd on true;
  insert into public.link_acessos (link_id, nome, qtd, pedidos)
  select l.id, l.nome, jsonb_array_length(r), coalesce(array(select e ->> 'pedido' from jsonb_array_elements(r) e), '{}');
  -- parte 96: pedidos que a transportadora já retornou pelo link (últimos 30 dias), com o último retorno de cada um
  select coalesce(jsonb_agg(jsonb_build_object(
           'pedido', x.pedido, 'nf', coalesce(b.nf, x.nf), 'cidade', b.cidade, 'uf', b.uf,
           'cep', nullif(regexp_replace(coalesce(b.extra ->> 'cep', ''), '\D', '', 'g'), ''),
           'prometido', coalesce(b.prev_original, b.prev_atual, x.prometido), 'micro', b.micro_status,
           'situacao', case when b.pedido is null then 'fora' when coalesce(b.status_intelipost, '') ilike 'entregue%' then 'entregue'
                            when coalesce(b.status_intelipost, '') ilike 'cancelado%' then 'cancelado' else 'aberto' end,
           'r_nova', x.nova_data, 'r_motivo', x.motivo, 'r_obs', x.obs, 'r_sku', x.sku, 'r_em', x.em, 'r_qtd', x.qtd,
           -- parte 104 (Brenda 27/11): alertas também nos retornados (barrar, retorno da ocorrência, nota de reposição)
           'barrar', be.nf is not null,
           'oc_msg', case when o.nf is not null then left(o.mensagem, 500) end, 'oc_em', o.mensagem_em, 'oc_motivo', o.motivo,
           'nf_repo', coalesce(tn.nf_repo, rh2.nf_repo), 'repo_tipo', coalesce(tn.tipo, rh2.tipo)) order by x.em desc), '[]'::jsonb)
    into ret
    from (select distinct on (y.pedido) y.*, count(*) over (partition by y.pedido) as qtd
            from public.link_respostas y
           where y.em >= now() - interval '30 days' and (y.link_id = l.id or y.transportadora = any (l.transportadoras))
           order by y.pedido, y.em desc) x
    left join public.base_pedidos b on b.pedido = x.pedido
    left join lateral (select public.chave_nf(coalesce(b.nf, x.nf)) as k) kk on true
    left join lateral (select z.nf from public.barrar_entrega z where z.na_planilha and z.nf = kk.k
                          and not (z.decisao = 'barrar' and z.portal_status = 'feito') limit 1) be on true
    left join lateral (select z.nf, z.mensagem, z.mensagem_em, z.motivo from public.ocorrencias_tk z
                        where z.nf = kk.k and coalesce(z.status, '') ilike '%andamento%' and coalesce(z.solicitante, '') ilike 'multi%'
                        order by z.mensagem_em desc nulls last limit 1) o on true
    left join lateral (select z.nf_nova || case when z.serie is not null and position('-' in z.nf_nova) = 0 then '-' || z.serie else '' end as nf_repo, z.tipo
                         from public.troca_notas z where z.pedido = x.pedido and coalesce(z.nf_nova, '') <> ''
                        order by z.data_emissao desc nulls last limit 1) tn on true
    left join lateral (select h.nf_nova || case when position('-' in h.nf_nova) = 0 and coalesce(h.chave_nf_nova, '') ~ '^\d{44}$'
                               then '-' || (substr(h.chave_nf_nova, 23, 3)::int)::text else '' end as nf_repo, h.tipo_reposicao as tipo
                         from public.repo_hist h
                        where h.envio_id = (select max(id) from public.repo_envios) and h.nf_nova <> '' and public.chave_nf(h.nota_ticket) = kk.k
                        order by h.data_emissao_nf desc nulls last limit 1) rh2 on true;
  return jsonb_build_object('nome', l.nome, 'hoje', hoje, 'itens', r, 'retornados', ret);
end $$;
notify pgrst, 'reload schema';

-- parte 105 (Brenda 27/11): link mostra também a ocorrência Em andamento cujo último solicitante é a TRANSPORTADORA (oc_lado = 'transp', outra cor, com o botão 'não é válido')
create or replace function public.link_pendentes(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; hoje date := (now() at time zone 'America/Sao_Paulo')::date; r jsonb; sem_nf text[]; ret jsonb;
begin
  l := public._link_de(p_token);
  update public.transp_links set ultimo_acesso = now(), acessos = acessos + 1 where id = l.id;
  select coalesce(array_agg(distinct public.chave_nf(h.nota_ticket)), '{}') into sem_nf
    from public.repo_hist h
    left join public.reposicoes_tk rt on rt.ticket = h.ticket
   where h.envio_id = (select max(id) from public.repo_envios)
     and coalesce(h.nota_ticket, '') <> ''
     and coalesce(rt.status, '') !~* 'RESOLVID|ENCERRAD'
     and coalesce(h.fila_atual, '') !~* 'RECUPERA'
     and (coalesce(h.fila_atual, '') ~* 'AGUARDANDO FATURAMENTO|CONFIRMAR NOVA DATA|DIGITAR PEDIDO DE REPOSI|UPLOAD DE ARQUIVO'
          or not exists (select 1 from public.repo_hist y where y.ticket = h.ticket and y.nf_nova <> ''));
  with cand as materialized (
    select b.pedido, b.nf, public.chave_nf(b.nf) as k, b.transportadora, b.cidade, b.uf, b.extra ->> 'cep' as cep,
           coalesce(b.prev_original, b.prev_atual) as prometido, b.micro_status, b.data_expedicao, t.nova_data
      from public.base_pedidos b
      left join public.tratativas t on t.pedido = b.pedido
     where b.transportadora = any (l.transportadoras)
       and b.data_expedicao is not null
       and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%'
       and trim(coalesce(b.status_intelipost, '')) !~* '^(despachado|falha ao criar|criado|pr[eé][- ]?lista)'
       and (t.nova_data is null or t.nova_data < hoje)
       and (coalesce(b.prev_original, b.prev_atual) <= hoje + 1 or coalesce(b.range_atrasos, '') ilike 'vencido%' or t.nova_data < hoje)
  ), rh as materialized (   -- parte 98: NF de reposição do último detalhamento (série pela chave de acesso: posições 23-25)
    select distinct on (k) k, nf_repo, tipo, em from (
      select public.chave_nf(h.nota_ticket) as k,
             h.nf_nova || case when position('-' in h.nf_nova) = 0 and coalesce(h.chave_nf_nova, '') ~ '^\d{44}$'
                               then '-' || (substr(h.chave_nf_nova, 23, 3)::int)::text else '' end as nf_repo,
             h.tipo_reposicao as tipo, h.data_emissao_nf as em
        from public.repo_hist h
       where h.envio_id = (select max(id) from public.repo_envios) and h.nf_nova <> '' and coalesce(h.nota_ticket, '') <> '') z
     order by k, em desc nulls last
  ), ok as materialized (
    select c.* from cand c
     where not exists (select 1 from public.intelipost_fechados f where f.pedido = c.pedido)
       and not exists (select 1 from public.ocorrencias_tk z where z.nf = c.k and coalesce(z.status, '') ilike 'novo%')
       and not (c.k = any (sem_nf))
       and not exists (select 1 from public.barrar_entrega z where z.nf = c.k and z.decisao = 'barrar' and z.portal_status = 'feito')
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'pedido', c.pedido, 'nf', c.nf, 'transportadora', c.transportadora, 'cidade', c.cidade, 'uf', c.uf, 'cep', nullif(regexp_replace(coalesce(c.cep, ''), '\D', '', 'g'), ''),
           'prometido', c.prometido, 'micro', c.micro_status, 'expedicao', c.data_expedicao,
           'nova_antiga', c.nova_data,
           'barrar', be.nf is not null,
           'oc_msg', case when o.nf is not null then left(o.mensagem, 500) end, 'oc_em', o.mensagem_em, 'oc_motivo', o.motivo, 'oc_lado', o.lado,
           'nf_repo', coalesce(tn.nf_repo, rh.nf_repo), 'repo_tipo', coalesce(tn.tipo, rh.tipo),
           'sd_motivo', sd.motivo, 'sd_obs', sd.obs, 'sd_sku', sd.sku, 'sd_em', sd.em) order by c.prometido, c.pedido), '[]'::jsonb)
    into r
    from ok c
    left join lateral (select x.nf from public.barrar_entrega x where x.na_planilha and x.nf = c.k limit 1) be on true
    left join lateral (select x.nf, x.mensagem, x.mensagem_em, x.motivo, case when coalesce(x.solicitante, '') ilike 'multi%' then 'multi' else 'transp' end as lado
                         from public.ocorrencias_tk x
                        where x.nf = c.k and coalesce(x.status, '') ilike '%andamento%'
                        order by (coalesce(x.solicitante, '') ilike 'multi%') desc, x.mensagem_em desc nulls last limit 1) o on true
    left join lateral (select x.nf_nova || case when x.serie is not null and position('-' in x.nf_nova) = 0 then '-' || x.serie else '' end as nf_repo, x.tipo
                         from public.troca_notas x where x.pedido = c.pedido and coalesce(x.nf_nova, '') <> ''
                        order by x.data_emissao desc nulls last limit 1) tn on true
    left join rh on rh.k = c.k
    -- parte 95: último retorno SEM data que a transportadora deu (motivo + observação), para mostrar e preencher de novo
    left join lateral (select x.motivo, x.obs, x.sku, x.em from public.link_respostas x
                        where x.pedido = c.pedido and x.nova_data is null order by x.em desc limit 1) sd on true;
  insert into public.link_acessos (link_id, nome, qtd, pedidos)
  select l.id, l.nome, jsonb_array_length(r), coalesce(array(select e ->> 'pedido' from jsonb_array_elements(r) e), '{}');
  -- parte 96: pedidos que a transportadora já retornou pelo link (últimos 30 dias), com o último retorno de cada um
  select coalesce(jsonb_agg(jsonb_build_object(
           'pedido', x.pedido, 'nf', coalesce(b.nf, x.nf), 'cidade', b.cidade, 'uf', b.uf,
           'cep', nullif(regexp_replace(coalesce(b.extra ->> 'cep', ''), '\D', '', 'g'), ''),
           'prometido', coalesce(b.prev_original, b.prev_atual, x.prometido), 'micro', b.micro_status,
           'situacao', case when b.pedido is null then 'fora' when coalesce(b.status_intelipost, '') ilike 'entregue%' then 'entregue'
                            when coalesce(b.status_intelipost, '') ilike 'cancelado%' then 'cancelado' else 'aberto' end,
           'r_nova', x.nova_data, 'r_motivo', x.motivo, 'r_obs', x.obs, 'r_sku', x.sku, 'r_em', x.em, 'r_qtd', x.qtd,
           -- parte 104 (Brenda 27/11): alertas também nos retornados (barrar, retorno da ocorrência, nota de reposição)
           'barrar', be.nf is not null,
           'oc_msg', case when o.nf is not null then left(o.mensagem, 500) end, 'oc_em', o.mensagem_em, 'oc_motivo', o.motivo, 'oc_lado', o.lado,
           'nf_repo', coalesce(tn.nf_repo, rh2.nf_repo), 'repo_tipo', coalesce(tn.tipo, rh2.tipo)) order by x.em desc), '[]'::jsonb)
    into ret
    from (select distinct on (y.pedido) y.*, count(*) over (partition by y.pedido) as qtd
            from public.link_respostas y
           where y.em >= now() - interval '30 days' and (y.link_id = l.id or y.transportadora = any (l.transportadoras))
           order by y.pedido, y.em desc) x
    left join public.base_pedidos b on b.pedido = x.pedido
    left join lateral (select public.chave_nf(coalesce(b.nf, x.nf)) as k) kk on true
    left join lateral (select z.nf from public.barrar_entrega z where z.na_planilha and z.nf = kk.k
                          and not (z.decisao = 'barrar' and z.portal_status = 'feito') limit 1) be on true
    left join lateral (select z.nf, z.mensagem, z.mensagem_em, z.motivo, case when coalesce(z.solicitante, '') ilike 'multi%' then 'multi' else 'transp' end as lado
                         from public.ocorrencias_tk z
                        where z.nf = kk.k and coalesce(z.status, '') ilike '%andamento%'
                        order by (coalesce(z.solicitante, '') ilike 'multi%') desc, z.mensagem_em desc nulls last limit 1) o on true
    left join lateral (select z.nf_nova || case when z.serie is not null and position('-' in z.nf_nova) = 0 then '-' || z.serie else '' end as nf_repo, z.tipo
                         from public.troca_notas z where z.pedido = x.pedido and coalesce(z.nf_nova, '') <> ''
                        order by z.data_emissao desc nulls last limit 1) tn on true
    left join lateral (select h.nf_nova || case when position('-' in h.nf_nova) = 0 and coalesce(h.chave_nf_nova, '') ~ '^\d{44}$'
                               then '-' || (substr(h.chave_nf_nova, 23, 3)::int)::text else '' end as nf_repo, h.tipo_reposicao as tipo
                         from public.repo_hist h
                        where h.envio_id = (select max(id) from public.repo_envios) and h.nf_nova <> '' and public.chave_nf(h.nota_ticket) = kk.k
                        order by h.data_emissao_nf desc nulls last limit 1) rh2 on true;
  return jsonb_build_object('nome', l.nome, 'hoje', hoje, 'itens', r, 'retornados', ret);
end $$;
notify pgrst, 'reload schema';

-- parte 106 (Brenda 27/11): Assistência Técnica › visão gerencial
-- fonte: detalhamento de tickets, aba "Assistência Técnica" (cada upload vira uma foto em at_hist)
-- robô: peças de cada ticket no 360 (Eventos › Peças de Assistência) e rastreio da Nota AT na transportadora
create table if not exists public.at_tk (
  ticket text primary key,
  criado_em timestamptz,
  fila text,
  grupo text,
  nota_ticket text,
  pedido text,
  transp_envio text,
  nota_at text,
  data_saida date,
  transp_promob text,
  redesp_promob text,
  na_planilha boolean not null default true,
  visto_em timestamptz,
  saiu_em timestamptz,
  pecas jsonb,
  pecas_em timestamptz,
  pecas_msg text,
  rastreio jsonb,
  rastreio_em timestamptz
);
create table if not exists public.at_hist (
  envio_em timestamptz not null,
  ticket text not null,
  fila text,
  grupo text,
  nota_at text,
  data_saida date,
  primary key (envio_em, ticket)
);
alter table public.at_tk enable row level security;
alter table public.at_hist enable row level security;
drop policy if exists at_tk_ler on public.at_tk;
create policy at_tk_ler on public.at_tk for select to authenticated using ((select not public.e_sac()));
drop policy if exists at_hist_ler on public.at_hist;
create policy at_hist_ler on public.at_hist for select to authenticated using ((select not public.e_sac()));
grant select on public.at_tk, public.at_hist to authenticated;

-- upload da aba (em lotes): o 1º lote (limpar=true) marca todos como fora da planilha; quem vier volta para dentro
create or replace function public.importar_at(linhas jsonb, envio_em timestamptz, limpar boolean default false)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  perform set_config('statement_timeout', '120s', true);
  if limpar then update public.at_tk set na_planilha = false where na_planilha; end if;
  insert into public.at_tk as a (ticket, criado_em, fila, grupo, nota_ticket, pedido, transp_envio, nota_at, data_saida, transp_promob, redesp_promob, na_planilha, visto_em, saiu_em)
  select x.ticket, x.criado_em, x.fila, x.grupo, x.nota_ticket, x.pedido, x.transp_envio, nullif(x.nota_at, ''), x.data_saida, x.transp_promob, x.redesp_promob, true, envio_em, null
    from jsonb_to_recordset(linhas) as x(ticket text, criado_em timestamptz, fila text, grupo text, nota_ticket text, pedido text, transp_envio text, nota_at text, data_saida date, transp_promob text, redesp_promob text)
   where coalesce(x.ticket, '') <> ''
  on conflict (ticket) do update set criado_em = excluded.criado_em, fila = excluded.fila, grupo = excluded.grupo, nota_ticket = excluded.nota_ticket,
    pedido = excluded.pedido, transp_envio = excluded.transp_envio, nota_at = excluded.nota_at, data_saida = excluded.data_saida,
    transp_promob = excluded.transp_promob, redesp_promob = excluded.redesp_promob, na_planilha = true, visto_em = excluded.visto_em, saiu_em = null,
    -- Nota AT mudou: rastreio antigo não vale mais
    rastreio = case when a.nota_at is distinct from excluded.nota_at then null else a.rastreio end,
    rastreio_em = case when a.nota_at is distinct from excluded.nota_at then null else a.rastreio_em end;
  get diagnostics n = row_count;
  insert into public.at_hist (envio_em, ticket, fila, grupo, nota_at, data_saida)
  select envio_em, x.ticket, x.fila, x.grupo, nullif(x.nota_at, ''), x.data_saida
    from jsonb_to_recordset(linhas) as x(ticket text, fila text, grupo text, nota_at text, data_saida date)
   where coalesce(x.ticket, '') <> ''
  on conflict do nothing;
  return n;
end $$;
revoke all on function public.importar_at(jsonb, timestamptz, boolean) from public, anon;
grant execute on function public.importar_at(jsonb, timestamptz, boolean) to authenticated;

-- fim do upload: quem não veio na planilha saiu da AT (fechado)
create or replace function public.fechar_at(envio_em timestamptz)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  update public.at_tk set saiu_em = coalesce(saiu_em, envio_em) where not na_planilha and saiu_em is null;
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.fechar_at(timestamptz) from public, anon;
grant execute on function public.fechar_at(timestamptz) to authenticated;

-- botão "Ler peças e rastreio agora" (robô modo at)
create or replace function public.rodar_robo_at()
returns void language plpgsql security definer set search_path = public as $$
declare tk text;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  begin select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null; end;
  if tk is null then raise exception 'Falta o token do robô no Supabase (github_robo_token).'; end if;
  perform net.http_post(
    url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-ssw.yml/dispatches',
    headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                  'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
    body := jsonb_build_object('ref', 'main', 'inputs', jsonb_build_object('modo', 'at')));
end $$;
revoke all on function public.rodar_robo_at() from public, anon;
grant execute on function public.rodar_robo_at() to authenticated;
notify pgrst, 'reload schema';

-- parte 107 (Brenda 27/11): Reposição pré › teste da leitura da foto com o Claude (resposta do robô, só para comparar)
alter table public.repo_pre add column if not exists foto_ia jsonb;
notify pgrst, 'reload schema';

-- parte 108: o robô (login do robô) precisa GRAVAR as peças e o rastreio da AT em at_tk (a parte 106 só liberou leitura)
grant update on public.at_tk to authenticated;
drop policy if exists at_tk_robo on public.at_tk;
create policy at_tk_robo on public.at_tk for update to authenticated using ((select not public.e_sac())) with check ((select not public.e_sac()));
notify pgrst, 'reload schema';

-- parte 109 (27/11): frete das ATs. Planilha de CT-e de AT (Chave de acesso, Valor CTe, Nota, Série, Data...).
-- Liga ao ticket pela Nota AT (nota-série) e, se não achar, pela Ordem de Compra (NF do pedido).
create table if not exists public.at_frete (
  chave_cte text primary key,
  numero_cte text, serie_cte text, emissao_cte date, emitente text, tomador text, uf text,
  valor_cte numeric, valor_icms numeric, valor_produtos numeric, peso numeric,
  nota text, data_nota date, ordem_compra text, redespacho text,
  enviado_em timestamptz default now()
);
alter table public.at_frete enable row level security;
drop policy if exists at_frete_ler on public.at_frete;
create policy at_frete_ler on public.at_frete for select to authenticated using ((select not public.e_sac()));
grant select on public.at_frete to authenticated;

create or replace function public.importar_at_frete(linhas jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  insert into public.at_frete (chave_cte, numero_cte, serie_cte, emissao_cte, emitente, tomador, uf, valor_cte, valor_icms, valor_produtos, peso, nota, data_nota, ordem_compra, redespacho, enviado_em)
  select l->>'chave_cte', l->>'numero_cte', l->>'serie_cte', nullif(l->>'emissao_cte','')::date, l->>'emitente', l->>'tomador', l->>'uf',
         nullif(l->>'valor_cte','')::numeric, nullif(l->>'valor_icms','')::numeric, nullif(l->>'valor_produtos','')::numeric, nullif(l->>'peso','')::numeric,
         l->>'nota', nullif(l->>'data_nota','')::date, l->>'ordem_compra', l->>'redespacho', now()
  from jsonb_array_elements(linhas) l where coalesce(l->>'chave_cte','') <> ''
  on conflict (chave_cte) do update set numero_cte = excluded.numero_cte, serie_cte = excluded.serie_cte, emissao_cte = excluded.emissao_cte, emitente = excluded.emitente,
    tomador = excluded.tomador, uf = excluded.uf, valor_cte = excluded.valor_cte, valor_icms = excluded.valor_icms, valor_produtos = excluded.valor_produtos, peso = excluded.peso,
    nota = excluded.nota, data_nota = excluded.data_nota, ordem_compra = excluded.ordem_compra, redespacho = excluded.redespacho, enviado_em = now();
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.importar_at_frete(jsonb) from public, anon;
grant execute on function public.importar_at_frete(jsonb) to authenticated;

-- parte 110 (28/11): tickets do 360 puxados direto pela API (robô "tk360"), EM PARALELO ao upload do detalhamento.
-- Não substitui nada ainda: só guarda, para comparar com o detalhamento. Sem dados de cliente (nome, telefone, CPF, endereço).
create table if not exists public.tk360 (
  ticket_id bigint primary key,
  tipo text, motivo text, grupo text, grupo_id int, fila text, fila_id int, status text, responsavel text, prioridade text,
  transp text, redespacho text, carga text, canal text, sub_canal text, nf text, pedido_mkt text,
  criado text, atualizado text, sla text, valor numeric, reposicao text, estornado text,
  datas jsonb, pedido jsonb, tags jsonb,
  at jsonb,                 -- só Assistência Técnica: nota_at, nota_at_em, pecas[], transp, frete, previsao, pedido_erp
  na_lista boolean not null default true, visto_em timestamptz, saiu_em timestamptz,
  detalhe_em timestamptz, detalhe_msg text
);
create index if not exists tk360_nf on public.tk360 (nf);
create index if not exists tk360_tipo on public.tk360 (tipo) where na_lista;
alter table public.tk360 enable row level security;
revoke all on public.tk360 from anon;
grant select, insert, update on public.tk360 to authenticated;
drop policy if exists tk360_logistica on public.tk360;
create policy tk360_logistica on public.tk360 for all to authenticated using ((select not public.e_sac())) with check ((select not public.e_sac()));

-- robô a cada 2 horas, das 7h às 19h de Brasília (seg a sáb)
create or replace function public._robo_tk360()
returns void language plpgsql security definer set search_path = public as $$
declare tk text;
begin
  begin select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null; end;
  if tk is not null then
    perform net.http_post(
      url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-ssw.yml/dispatches',
      headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                    'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
      body := '{"ref":"main","inputs":{"modo":"tk360"}}'::jsonb);
  end if;
end $$;
revoke all on function public._robo_tk360() from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname = 'robo-tk360';
select cron.schedule('robo-tk360', '0 10,12,14,16,18,20,22 * * 1-6', 'select public._robo_tk360()');
notify pgrst, 'reload schema';

-- Parte 111 (28/11): Reposição pré › débito da reposição
alter table public.repo_pre add column if not exists debito jsonb;   -- {status: ok|aguardando|faltando, ticket, desde, visto_em}

-- Parte 117 (01/12): aba Reclame Aqui. Só dados do caso (sem nome, CPF, telefone ou e-mail do cliente).
create table if not exists public.reclame_aqui (
  id_ra          text primary key,
  data_start     date,
  ticket         text,          -- só o número do ticket do 360
  nfo            text,          -- NF original (ex.: 635128-7)
  motivo         text,
  pedido         text,
  verificar      text,          -- quem está cuidando do caso
  nova_nf        text,          -- nova NF digitada (o painel também acha sozinho pelo ticket)
  prev_entrega   date,          -- previsão digitada (o painel também calcula sozinho)
  observacao     text,
  nota           text,
  voltaria       text,
  transportadora text,
  canal          text,
  finalizado     boolean not null default false,
  atualizado_por text,
  atualizado_em  timestamptz not null default now()
);
create or replace function public._reclame_quem() returns trigger language plpgsql as $$
begin new.atualizado_por := coalesce(auth.jwt() ->> 'email', new.atualizado_por); new.atualizado_em := now(); return new; end $$;
drop trigger if exists reclame_quem on public.reclame_aqui;
create trigger reclame_quem before insert or update on public.reclame_aqui for each row execute function public._reclame_quem();
alter table public.reclame_aqui enable row level security;
revoke all on public.reclame_aqui from anon;
grant select, insert, update, delete on public.reclame_aqui to authenticated;
drop policy if exists reclame_logados on public.reclame_aqui;
create policy reclame_logados on public.reclame_aqui for all to authenticated using (true) with check (true);
notify pgrst, 'reload schema';

-- parte 118 (Brenda 02/12): link da transportadora › "Deseja inserir uma ocorrência no portal?"
--   A transportadora escolhe o motivo; o pedido entra em link_oc_pedidos. A cada 5 min o Supabase junta os pendentes
--   (até 10 notas por motivo × transportadora) num pedido para o robô do portal (fila_portal), que insere no portal.
create table if not exists public.link_oc_pedidos (
  pedido         text primary key,
  nf             text not null,
  serie          text not null default '',
  transportadora text,
  motivo         text not null,
  link_nome      text,
  criado_em      timestamptz not null default now(),
  status         text not null default 'pendente',   -- pendente | na_fila | erro (inserida = fila feita + nota em ocorrencias_cadastradas)
  fila_id        bigint,
  atualizado_em  timestamptz
);
alter table public.link_oc_pedidos enable row level security;
revoke all on public.link_oc_pedidos from anon;
grant select on public.link_oc_pedidos to authenticated;
drop policy if exists "logistica le" on public.link_oc_pedidos;
create policy "logistica le" on public.link_oc_pedidos for select to authenticated using ((select not public.e_sac()));

create or replace function public.link_oc_inserir(p_token text, p_pedido text, p_motivo text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; b record; v_nf text; v_se text; n int;
begin
  l := public._link_de(p_token);
  if not (p_motivo = any (array['Destinatário ausente','Endereço não localizado','Mudança de endereço','Recusa','Confirmação de dados'])) then
    raise exception 'Escolha um motivo da lista.'; end if;
  select pedido, nf, transportadora into b from public.base_pedidos
   where pedido = p_pedido and transportadora = any (l.transportadoras)
     and coalesce(status_intelipost, '') not ilike 'entregue%' and coalesce(status_intelipost, '') not ilike 'cancelado%' limit 1;
  if b.pedido is null then raise exception 'Pedido não encontrado para esta transportadora (pode já ter sido entregue).'; end if;
  v_nf := regexp_replace(trim(split_part(coalesce(b.nf, ''), '-', 1)), '^0+(?=\d)', '');
  v_se := regexp_replace(trim(split_part(coalesce(b.nf, ''), '-', 2)), '^0+(?=\d)', '');
  if v_nf = '' then raise exception 'Este pedido ainda não tem NF.'; end if;
  if exists (select 1 from public.ocorrencias_cadastradas o where o.nf = v_nf and o.serie = v_se) then
    raise exception 'Esta NF já tem ocorrência no portal. Acompanhe o retorno do SAC no portal do transportador.'; end if;
  select count(*) into n from public.link_oc_pedidos where link_nome = left(l.nome, 60) and status = 'pendente';
  if n >= 200 then raise exception 'Muitas ocorrências aguardando. Tente de novo em alguns minutos.'; end if;
  insert into public.link_oc_pedidos (pedido, nf, serie, transportadora, motivo, link_nome)
  values (b.pedido, v_nf, v_se, b.transportadora, p_motivo, left(l.nome, 60))
  on conflict (pedido) do update set motivo = excluded.motivo, status = 'pendente', fila_id = null, criado_em = now(), atualizado_em = now()
   where public.link_oc_pedidos.status = 'erro'   -- deu erro no robô: pode pedir de novo
      or exists (select 1 from public.fila_portal f where f.id = public.link_oc_pedidos.fila_id and f.status in ('feito', 'erro'));
  if not found then raise exception 'A ocorrência deste pedido já foi pedida.'; end if;
  return jsonb_build_object('ok', true, 'em', now());
end $$;
revoke all on function public.link_oc_inserir(text, text, text) from public;
grant execute on function public.link_oc_inserir(text, text, text) to anon, authenticated;

-- situação das ocorrências pedidas pelo link (o link mostra em cada pedido)
create or replace function public.link_oc_status(p_token text)
returns table (pedido text, motivo text, criado_em timestamptz, situacao text, msg text)
language plpgsql security definer set search_path = public as $$
declare l public.transp_links;
begin
  l := public._link_de(p_token);
  return query
  select o.pedido, o.motivo, o.criado_em,
    case when o.status = 'erro' then 'erro'
         when exists (select 1 from public.ocorrencias_cadastradas c where c.nf = o.nf and c.serie = o.serie) then 'inserida'
         when f.status = 'erro' or (f.status = 'feito') then 'erro'
         else 'aguardando' end,
    case when f.status in ('erro', 'feito') then (select r ->> 'msg' from jsonb_array_elements(coalesce(f.resultado, '[]'::jsonb)) r
                                                   where coalesce(r ->> 'status', '') <> 'ok' limit 1) end
  from public.link_oc_pedidos o left join public.fila_portal f on f.id = o.fila_id
  where o.link_nome = left(l.nome, 60) and o.criado_em > now() - interval '30 days';
end $$;
revoke all on function public.link_oc_status(text) from public;
grant execute on function public.link_oc_status(text) to anon, authenticated;

-- junta os pendentes num pedido para o robô (o trigger chamar_robo da fila_portal chama o GitHub na hora)
create or replace function public._link_oc_agrupar() returns void
language plpgsql security definer set search_path = public as $$
declare g jsonb; fid bigint;
begin
  with x as (select o.pedido, o.nf, o.serie, o.motivo, o.transportadora,
                    (row_number() over (partition by o.motivo, o.transportadora order by o.criado_em) - 1) / 10 as k
               from public.link_oc_pedidos o where o.status = 'pendente'
                and not exists (select 1 from public.ocorrencias_cadastradas c where c.nf = o.nf and c.serie = o.serie)),
       z as (select x.motivo, x.transportadora, x.k, jsonb_agg(jsonb_build_object('nf', x.nf, 'serie', x.serie, 'pedido', x.pedido)) notas from x group by 1, 2, 3)
  select jsonb_agg(jsonb_build_object('ms', 'Link da transportadora', 'motivo', z.motivo, 'transportadora', z.transportadora,
                                      'posicao', 0, 'origem', 'link', 'notas', z.notas)) into g from z;
  if g is null then return; end if;
  insert into public.fila_portal (criado_por, grupos) values ('Link das transportadoras', g) returning id into fid;
  update public.link_oc_pedidos set status = 'na_fila', fila_id = fid, atualizado_em = now()
   where status = 'pendente' and pedido in (select n ->> 'pedido' from jsonb_array_elements(g) e, jsonb_array_elements(e -> 'notas') n);
end $$;
revoke all on function public._link_oc_agrupar() from public, anon, authenticated;
do $$ begin perform cron.unschedule('link-oc-agrupar'); exception when others then null; end $$;
select cron.schedule('link-oc-agrupar', '*/5 * * * *', 'select public._link_oc_agrupar()');
notify pgrst, 'reload schema';

-- parte 119 (Brenda 02/12): link da transportadora › "XML e PDF das notas": devolve a chave só das notas DESTA transportadora (até 50 por vez)
create or replace function public.link_chaves(p_token text, p_nfs text[])
returns table (nf text, chave text) language plpgsql security definer set search_path = public as $$
declare l public.transp_links;
begin
  l := public._link_de(p_token);
  if coalesce(array_length(p_nfs, 1), 0) > 50 then raise exception 'No máximo 50 notas por vez.'; end if;
  return query select distinct on (b.nf) b.nf, b.extra ->> 'chave'
    from public.base_pedidos b
   where b.transportadora = any (l.transportadoras) and b.nf = any (p_nfs)
   order by b.nf, (b.extra ->> 'chave') is null;
end $$;
revoke all on function public.link_chaves(text, text[]) from public;
grant execute on function public.link_chaves(text, text[]) to anon, authenticated;
notify pgrst, 'reload schema';

-- parte 120 (Brenda 02/12): aba Débitos — reposições do 360 (lidas pela API pelo robô "debitos-lista") e o ticket de débito vinculado
create table if not exists public.debitos (
  ticket_rep      bigint primary key,           -- ticket de Reposição
  nf              text,
  transportadora  text,
  fila_rep        text,
  status_rep      text,
  criado          timestamptz,
  via             text,                         -- 'ccp' = Portal do Transportador
  tipo_rep        text,                         -- Parcial / Total (evento da reposição)
  motivo_rep      text,
  solicitante     text,                         -- quem fez a reposição no portal (usuário do evento)
  criado_por      text,                         -- "Criado por" da linha do tempo
  ticket_deb      bigint,                       -- ticket de débito (ticket paralelo)
  fila_deb        text,
  status_deb      text,
  acao_status     text,                         -- null | pendente | teste_ok | feito | erro
  acao_msg        text,
  acao_em         timestamptz,
  acao_por        text,
  visto_em        timestamptz default now(),
  na_lista        boolean default true
);
alter table public.debitos enable row level security;
revoke all on public.debitos from anon;
grant select, insert, update on public.debitos to authenticated;
drop policy if exists "logistica cuida" on public.debitos;
create policy "logistica cuida" on public.debitos for all to authenticated using ((select not public.e_sac())) with check ((select not public.e_sac()));

-- botão "Atualizar lista" na aba Débitos
create or replace function public.rodar_robo_debitos(p_modo text default 'debitos-lista')
returns void language plpgsql security definer set search_path = public as $$
declare tk text;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  if p_modo not in ('debitos-lista') then raise exception 'Modo inválido.'; end if;
  begin select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null; end;
  if tk is null then raise exception 'Falta o token do robô no Supabase (github_robo_token).'; end if;
  perform net.http_post(
    url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-ssw.yml/dispatches',
    headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                  'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
    body := jsonb_build_object('ref', 'main', 'inputs', jsonb_build_object('modo', p_modo)));
end $$;
revoke all on function public.rodar_robo_debitos(text) from public, anon;
grant execute on function public.rodar_robo_debitos(text) to authenticated;
notify pgrst, 'reload schema';

-- parte 121 (Brenda 02/12): botão "▶ Executar débitos" na aba Débitos (robô atualiza a lista e age: SIM + PDF; Valor + Transportadora)
create or replace function public.rodar_robo_debitos(p_modo text default 'debitos-lista')
returns void language plpgsql security definer set search_path = public as $$
declare tk text;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  if p_modo not in ('debitos-lista', 'debitos-acao') then raise exception 'Modo inválido.'; end if;
  begin select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null; end;
  if tk is null then raise exception 'Falta o token do robô no Supabase (github_robo_token).'; end if;
  perform net.http_post(
    url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-ssw.yml/dispatches',
    headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                  'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
    body := jsonb_build_object('ref', 'main', 'inputs', case when p_modo = 'debitos-acao'
              then jsonb_build_object('modo', p_modo, 'transp', 'real') else jsonb_build_object('modo', p_modo) end));
end $$;
revoke all on function public.rodar_robo_debitos(text) from public, anon;
grant execute on function public.rodar_robo_debitos(text) to authenticated;
notify pgrst, 'reload schema';

-- parte 122 (Brenda 02/12): aba Débitos — NF de cobrança já anexada no ticket de reposição (série 4 em nome da TP), lida pelo robô
alter table public.debitos add column if not exists nf_cob text;
notify pgrst, 'reload schema';

-- parte 123 (Brenda 02/12): aba Débitos — card "Reposição parcial em nome do cliente" (NF de reposição anexada com destinatário que não é transportadora)
alter table public.debitos add column if not exists nf_cli text;
notify pgrst, 'reload schema';

-- parte 124 (Brenda 03/12): link da transportadora › pedido em Barrar entrega → botão "Barrar no portal"
-- A transportadora confirma que segurou a mercadoria; a nota vira decisão BARRAR (decisao_por "Transportadora pelo link (…)")
-- e o robô "barrar-portal" (só as do link) marca ✓ no portal e comenta no ticket do 360. Disparo no máximo a cada 3 min.
create table if not exists public.link_barrar_pedidos (
  pedido text primary key, nf text not null, link_nome text, em timestamptz not null default now()
);
alter table public.link_barrar_pedidos enable row level security;
revoke all on public.link_barrar_pedidos from anon;
grant select on public.link_barrar_pedidos to authenticated;
drop policy if exists "logado le" on public.link_barrar_pedidos;
create policy "logado le" on public.link_barrar_pedidos for select to authenticated using (true);

create or replace function public.link_barrar_confirmar(p_token text, p_pedido text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; b record; v_k text; ult timestamptz; tk text;
begin
  l := public._link_de(p_token);
  select pedido, nf, transportadora into b from public.base_pedidos
   where pedido = p_pedido and transportadora = any (l.transportadoras) limit 1;
  if b.pedido is null then raise exception 'Pedido não encontrado para esta transportadora.'; end if;
  v_k := public.chave_nf(b.nf);
  update public.barrar_entrega set decisao = 'barrar', decisao_opcao = null,
         decisao_motivo = 'Transportadora confirmou pelo link que segurou a mercadoria',
         decisao_por = 'Transportadora pelo link (' || left(l.nome, 40) || ')', decisao_em = now(),
         portal_status = null, portal_msg = null, portal_em = null
   where nf = v_k and na_planilha
     and coalesce(portal_status, '') <> 'feito' and coalesce(decisao, '') <> 'nao_barrar';
  if not found then raise exception 'Este pedido não está mais em Barrar entrega (ou já foi registrado).'; end if;
  insert into public.link_barrar_pedidos (pedido, nf, link_nome) values (b.pedido, v_k, left(l.nome, 60))
    on conflict (pedido) do update set nf = excluded.nf, link_nome = excluded.link_nome, em = now();
  -- chama o robô (só as notas do link), no máximo a cada 3 minutos; as que chegarem nesse meio vão na próxima rodada
  select atualizado_em into ult from public.robo_estado where nome = 'link:barrar_disparo';
  if ult is null or ult < now() - interval '3 minutes' then
    insert into public.robo_estado (nome, valor, atualizado_em) values ('link:barrar_disparo', '{}'::jsonb, now())
      on conflict (nome) do update set atualizado_em = now();
    begin select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
    exception when others then tk := null; end;
    if tk is not null then
      perform net.http_post(
        url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-ssw.yml/dispatches',
        headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                      'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
        body := jsonb_build_object('ref', 'main', 'inputs', jsonb_build_object('modo', 'barrar-portal', 'transp', 'link')));
    end if;
  end if;
  return jsonb_build_object('ok', true, 'em', now());
end $$;
revoke all on function public.link_barrar_confirmar(text, text) from public;
grant execute on function public.link_barrar_confirmar(text, text) to anon, authenticated;

-- situação dos barrar confirmados pelo link (aguardando o robô / registrado no portal / erro)
create or replace function public.link_barrar_status(p_token text)
returns table (pedido text, em timestamptz, situacao text)
language plpgsql security definer set search_path = public as $$
declare l public.transp_links;
begin
  l := public._link_de(p_token);
  return query
  select p.pedido, p.em,
         case when z.portal_status = 'feito' then 'registrado' when z.portal_status = 'erro' then 'erro' else 'aguardando' end
    from public.link_barrar_pedidos p
    join public.barrar_entrega z on z.nf = p.nf and z.decisao_por like 'Transportadora pelo link%'
   where p.link_nome = left(l.nome, 60) and p.em > now() - interval '15 days';
end $$;
revoke all on function public.link_barrar_status(text) from public;
grant execute on function public.link_barrar_status(text) to anon, authenticated;

-- parte 125 (Brenda 03/12): no link da transportadora, por pedido em aberto: quantas vezes a nova data foi alterada
-- e quantas datas prometidas já passaram sem entrega (não cumpridas). Conta todas as fontes (link, painel, robô) do retornos_hist.
create or replace function public.link_alteracoes(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; hoje date := (now() at time zone 'America/Sao_Paulo')::date; r jsonb;
begin
  l := public._link_de(p_token);
  with b as (
    select x.pedido from public.base_pedidos x
     where x.transportadora = any (l.transportadoras) and x.data_expedicao is not null
       and coalesce(x.status_intelipost, '') not ilike 'entregue%' and coalesce(x.status_intelipost, '') not ilike 'cancelado%'
       and not exists (select 1 from public.intelipost_fechados f where f.pedido = x.pedido)),
  h as (select rh.pedido, count(*) filter (where rh.nova_data is distinct from rh.nova_data_antes) as alt,
               count(distinct rh.nova_data) filter (where rh.nova_data < hoje) as furos
          from public.retornos_hist rh where rh.nova_data is not null and rh.pedido in (select pedido from b)
         group by rh.pedido)
  select coalesce(jsonb_agg(jsonb_build_object('pedido', h.pedido, 'alt', h.alt, 'furos', h.furos)), '[]'::jsonb) into r
    from h where h.alt > 0 or h.furos > 0;
  return r;
end $$;
revoke all on function public.link_alteracoes(text) from public;
grant execute on function public.link_alteracoes(text) to anon, authenticated;
-- parte 126 (04/12): aba "Links de rastreio" — acessos das transportadoras (link, domínio, CNPJ, login, senha, observação).
-- Fica só no banco (nunca no código do GitHub). Todos os logins do painel leem, inclusive o SAC; só a Logística edita/importa.
create table if not exists public.transp_acessos (
  id             bigserial primary key,
  aba            text not null default 'entrega',   -- 'entrega' ou 'retirada'
  nome           text not null,
  dominio        text, cnpj text, login text, senha text, link text, obs text,
  ordem          int not null default 0,
  atualizado_por text,
  atualizado_em  timestamptz not null default now()
);
alter table public.transp_acessos enable row level security;
revoke all on public.transp_acessos from anon;
drop policy if exists transp_acessos_ler on public.transp_acessos;
create policy transp_acessos_ler on public.transp_acessos for select to authenticated using (true);
grant select on public.transp_acessos to authenticated;

create or replace function public.salvar_transp_acesso(p jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
declare v_id bigint := nullif(p->>'id','')::bigint;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'O login do SAC só consulta.'; end if;
  if coalesce(trim(p->>'nome'),'') = '' then raise exception 'Informe o nome da transportadora.'; end if;
  if v_id is null then
    insert into transp_acessos(aba,nome,dominio,cnpj,login,senha,link,obs,ordem,atualizado_por)
    values (coalesce(nullif(p->>'aba',''),'entrega'), trim(p->>'nome'), nullif(trim(p->>'dominio'),''), nullif(trim(p->>'cnpj'),''), nullif(trim(p->>'login'),''),
            nullif(p->>'senha',''), nullif(trim(p->>'link'),''), nullif(trim(p->>'obs'),''), coalesce((select max(ordem)+1 from transp_acessos),0), auth.jwt()->>'email')
    returning id into v_id;
  else
    update transp_acessos set aba=coalesce(nullif(p->>'aba',''),aba), nome=trim(p->>'nome'), dominio=nullif(trim(p->>'dominio'),''), cnpj=nullif(trim(p->>'cnpj'),''),
      login=nullif(trim(p->>'login'),''), senha=nullif(p->>'senha',''), link=nullif(trim(p->>'link'),''), obs=nullif(trim(p->>'obs'),''),
      atualizado_por=auth.jwt()->>'email', atualizado_em=now() where id=v_id;
  end if;
  return v_id;
end $$;

create or replace function public.excluir_transp_acesso(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.e_sac() then raise exception 'O login do SAC só consulta.'; end if;
  delete from transp_acessos where id = p_id;
end $$;

-- importa a planilha inteira (substitui tudo): p_linhas = [{aba,nome,dominio,cnpj,login,senha,link,obs}, ...]
create or replace function public.importar_transp_acessos(p_linhas jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'O login do SAC só consulta.'; end if;
  delete from transp_acessos where true;
  insert into transp_acessos(aba,nome,dominio,cnpj,login,senha,link,obs,ordem,atualizado_por)
  select coalesce(nullif(x->>'aba',''),'entrega'), trim(x->>'nome'), nullif(trim(x->>'dominio'),''), nullif(trim(x->>'cnpj'),''), nullif(trim(x->>'login'),''),
         nullif(x->>'senha',''), nullif(trim(x->>'link'),''), nullif(trim(x->>'obs'),''), (o - 1)::int, auth.jwt()->>'email'
  from jsonb_array_elements(p_linhas) with ordinality as t(x, o)
  where coalesce(trim(x->>'nome'),'') <> '';
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.salvar_transp_acesso(jsonb), public.excluir_transp_acesso(bigint), public.importar_transp_acessos(jsonb) from public, anon;
grant execute on function public.salvar_transp_acesso(jsonb), public.excluir_transp_acesso(bigint), public.importar_transp_acessos(jsonb) to authenticated;
-- parte 127 (04/12): Integrações — acesso de leitura para sistemas parceiros (Scallia) aos pedidos do E-loggia.
-- O parceiro recebe um TOKEN (gerado na página Integrações, só administradores). No banco fica só o sha256 do token.
-- O que sai: pedido, NF, canal, origem, transportadora, status, datas, rastreio, reposição, ocorrência e barrar entrega.
-- NUNCA sai: nome, CPF/CNPJ, endereço, telefone ou e-mail do cliente, nem observações/mensagens em texto livre.
create table if not exists public.api_tokens (
  id            bigserial primary key,
  nome          text not null,
  token_hash    text not null unique,
  criado_por    text,
  criado_em     timestamptz not null default now(),
  revogado_em   timestamptz,
  ultimo_uso    timestamptz,
  usos          bigint not null default 0
);
alter table public.api_tokens enable row level security;
revoke all on public.api_tokens from anon, authenticated;

-- índices para juntar pela NF normalizada (NF-série)
create index if not exists reposicoes_tk_chave_nf on public.reposicoes_tk (public.chave_nf(nf));
create index if not exists ocorrencias_tk_chave_nf on public.ocorrencias_tk (public.chave_nf(nf));
create index if not exists troca_notas_chave_nf on public.troca_notas (public.chave_nf(nf_ticket));
create index if not exists barrar_entrega_chave_nf on public.barrar_entrega (public.chave_nf(nf));

-- administradores: gerar (devolve o token UMA vez), listar e revogar
create or replace function public.api_token_gerar(p_nome text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare t text := 'elg_' || encode(extensions.gen_random_bytes(24), 'hex');
begin
  if not public.e_admin() then raise exception 'Só administradores do painel geram tokens.'; end if;
  if coalesce(trim(p_nome), '') = '' then raise exception 'Dê um nome ao acesso (ex.: Scallia).'; end if;
  insert into api_tokens(nome, token_hash, criado_por) values (trim(p_nome), encode(extensions.digest(convert_to(t, 'UTF8'), 'sha256'), 'hex'), auth.jwt()->>'email');
  return t;
end $$;
create or replace function public.api_token_listar()
returns table(id bigint, nome text, criado_por text, criado_em timestamptz, revogado_em timestamptz, ultimo_uso timestamptz, usos bigint)
language plpgsql security definer set search_path = public as $$
begin
  if not public.e_admin() then raise exception 'Só administradores.'; end if;
  return query select a.id, a.nome, a.criado_por, a.criado_em, a.revogado_em, a.ultimo_uso, a.usos from api_tokens a order by a.criado_em desc;
end $$;
create or replace function public.api_token_revogar(p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.e_admin() then raise exception 'Só administradores.'; end if;
  update api_tokens set revogado_em = now() where id = p_id and revogado_em is null;
end $$;
revoke all on function public.api_token_gerar(text), public.api_token_listar(), public.api_token_revogar(bigint) from public, anon;
grant execute on function public.api_token_gerar(text), public.api_token_listar(), public.api_token_revogar(bigint) to authenticated;

-- leitura pelo parceiro: POST /rest/v1/rpc/api_pedidos  {"p_token":"elg_...","p_depois":"","p_limite":500}
-- ou um pedido/NF: {"p_token":"elg_...","p_busca":"1977-35"}. Página em ordem de pedido; próxima página = p_depois com o "proximo" devolvido.
create or replace function public.api_pedidos(p_token text, p_depois text default '', p_limite int default 500, p_busca text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_id bigint; v_lim int := least(greatest(coalesce(p_limite, 500), 1), 1000); r jsonb; v_ult text;
begin
  select id into v_id from api_tokens where revogado_em is null and token_hash = encode(extensions.digest(convert_to(coalesce(p_token, ''), 'UTF8'), 'sha256'), 'hex');
  if v_id is null then perform pg_sleep(0.5); raise exception 'Token inválido ou revogado.'; end if;
  update api_tokens set ultimo_uso = now(), usos = usos + 1 where id = v_id;
  with pg as (
    select b.* from base_pedidos b
     where (p_busca is null and b.pedido > coalesce(p_depois, ''))
        or (p_busca is not null and (b.pedido = trim(p_busca) or public.chave_nf(b.nf) = public.chave_nf(p_busca)))
     order by b.pedido limit case when p_busca is null then v_lim else 20 end
  ),
  -- reposições: detalhamento_tickets360, aba Reposições (repo_hist), a linha mais recente de cada ticket + NF nova (Brenda 16/12)
  rp0 as (
    select h.*, e.extraido_em, public.chave_nf(h.nota_ticket) as chave, max(e.extraido_em) over (partition by h.ticket) as ult
      from repo_hist h join repo_envios e on e.id = h.envio_id
     where public.chave_nf(h.nota_ticket) in (select public.chave_nf(nf) from pg)
  ),
  rp as (select * from rp0 where extraido_em = ult)
  select coalesce(jsonb_agg(jsonb_build_object(
      'pedido', b.pedido, 'nf', b.nf, 'canal', b.canal, 'origem', b.origem, 'uf', b.uf, 'cidade', b.cidade,
      'transportadora', b.transportadora, 'redespacho', nullif(b.extra->>'redespacho', ''),
      'status_intelipost', b.status_intelipost, 'micro_status', b.micro_status,
      'data_criacao', b.data_criacao, 'data_expedicao', b.data_expedicao, 'prometido', b.prev_original, 'previsao_atual', b.prev_atual,
      'data_entrega', b.data_entrega, 'range_atrasos', b.range_atrasos,
      'nova_data', t.nova_data,
      'rastreio', (select jsonb_build_object('situacao', c.situacao, 'ultimo_evento', c.ultimo_evento, 'data_evento', c.data_evento, 'data_entrega', c.data_entrega,
                    'previsao', c.detalhe->>'previsao', 'fonte', coalesce(c.detalhe->>'fonte', 'SSW'), 'consultado_em', c.consultado_em)
                   from conferencia_ssw c where c.pedido = b.pedido),
      'reposicoes', (select coalesce(jsonb_agg(jsonb_build_object('ticket', rp.ticket, 'tipo', rp.tipo_ticket, 'tipo_reposicao', rp.tipo_reposicao,
                       'motivo', r3.motivo, 'fila', coalesce(rp.fila_atual, r3.fila), 'status', r3.status, 'criado_em', rp.data_criacao_ticket,
                       'nf_nova', nullif(rp.nf_nova, ''), 'nf_nova_chave', rp.chave_nf_nova, 'nf_nova_emissao', rp.data_emissao_nf, 'nf_nova_saida', rp.data_saida_nf,
                       'transportadora_promob', rp.transp_promob, 'redespacho_promob', rp.transp_redesp_promob, 'detalhamento_de', rp.extraido_em) order by rp.data_criacao_ticket), '[]'::jsonb)
                     from rp left join lateral (select x.motivo, x.fila, x.status from repo360 x where x.ticket = rp.ticket limit 1) r3 on true
                     where rp.chave = public.chave_nf(b.nf)),
      'ocorrencias', (select coalesce(jsonb_agg(jsonb_build_object('motivo', o.motivo, 'status', o.status, 'status_macro', o.status_macro, 'status_micro', o.status_micro,
                       'criado_em', o.criado_em, 'ultima_mensagem_de', o.solicitante, 'ultima_mensagem_em', o.mensagem_em) order by o.criado_em), '[]'::jsonb)
                      from ocorrencias_tk o where public.chave_nf(o.nf) = public.chave_nf(b.nf)),
      'barrar_entrega', (select jsonb_build_object('ticket', be.ticket, 'ticket_criado', be.ticket_criado, 'sugestao', be.sugestao, 'decisao', be.decisao, 'decisao_em', be.decisao_em,
                          'portal_status', be.portal_status, 'portal_em', be.portal_em, 'rastreio_situacao', be.rastreio->>'situacao')
                         from barrar_entrega be where public.chave_nf(be.nf) = public.chave_nf(b.nf) limit 1)
    ) order by b.pedido), '[]'::jsonb), max(b.pedido)
    into r, v_ult
    from pg b left join tratativas t on t.pedido = b.pedido;
  return jsonb_build_object('pedidos', r, 'quantidade', jsonb_array_length(r),
    'proximo', case when p_busca is null and jsonb_array_length(r) = v_lim then v_ult end,
    'base_atualizada_em', (select max(enviado_em) from base_info), 'gerado_em', now());
end $$;
revoke all on function public.api_pedidos(text, text, int, text) from public;
grant execute on function public.api_pedidos(text, text, int, text) to anon, authenticated;

-- parte 128 (11/12): Reposição nova — planilha detalhamento_reposicoes360 (aba Reposições, uma linha por ticket/NF de reposição).
-- Também apaga os dados do BI de Reposições antigo (tabela de acompanhamento, SLA e itens lidos pelo robô), pedido da Brenda 11/12.
-- Fica: Filas atualizadas e ocorrências (filas_tk, fila_responsavel, ocorrencias_tk) e o histórico do detalhamento de tickets (repo_hist, usado pelos links).
create table if not exists public.repo360 (
  id             bigserial primary key,
  ticket         text,
  id_any         text,
  pedido         text,
  data_solic     date,
  motivo         text,
  nf_ticket      text,
  status         text,
  transp_ticket  text,
  tipo           text,
  volumes        text,
  fila           text,
  tipo_repo      text,
  analisado_por  text,
  transp_envio   text,
  pedido_promob  text,
  nf_promob      text,
  valor          numeric,
  transp_repo    text,
  transp_redesp  text
);
create index if not exists repo360_ticket on public.repo360 (ticket);
create table if not exists public.repo360_info (
  id integer primary key default 1 check (id = 1), arquivo text, linhas integer, enviado_por text, enviado_em timestamptz default now()
);
alter table public.repo360 enable row level security;
alter table public.repo360_info enable row level security;
revoke all on public.repo360, public.repo360_info from anon;
grant select on public.repo360, public.repo360_info to authenticated;
drop policy if exists "logistica le" on public.repo360;
drop policy if exists "logistica le" on public.repo360_info;
create policy "logistica le" on public.repo360 for select to authenticated using ((select not public.e_sac()));
create policy "logistica le" on public.repo360_info for select to authenticated using ((select not public.e_sac()));

create or replace function public.importar_repo360(linhas jsonb, limpar boolean, arquivo text, total integer)
returns integer language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  if limpar then
    delete from public.repo360 where true;
    insert into public.repo360_info (id, arquivo, linhas, enviado_por, enviado_em) values (1, arquivo, total, auth.jwt() ->> 'email', now())
    on conflict (id) do update set arquivo = excluded.arquivo, linhas = excluded.linhas, enviado_por = excluded.enviado_por, enviado_em = now();
  end if;
  insert into public.repo360 (ticket, id_any, pedido, data_solic, motivo, nf_ticket, status, transp_ticket, tipo, volumes, fila, tipo_repo, analisado_por,
                              transp_envio, pedido_promob, nf_promob, valor, transp_repo, transp_redesp)
  select r.ticket, r.id_any, r.pedido, r.data_solic, r.motivo, r.nf_ticket, r.status, r.transp_ticket, r.tipo, r.volumes, r.fila, r.tipo_repo, r.analisado_por,
         r.transp_envio, r.pedido_promob, r.nf_promob, r.valor, r.transp_repo, r.transp_redesp
  from jsonb_to_recordset(linhas) as r(ticket text, id_any text, pedido text, data_solic date, motivo text, nf_ticket text, status text, transp_ticket text,
       tipo text, volumes text, fila text, tipo_repo text, analisado_por text, transp_envio text, pedido_promob text, nf_promob text, valor numeric,
       transp_repo text, transp_redesp text)
  where coalesce(r.ticket, '') <> '';
  return (select count(*) from public.repo360);
end $$;
revoke all on function public.importar_repo360(jsonb, boolean, text, integer) from public, anon;
grant execute on function public.importar_repo360(jsonb, boolean, text, integer) to authenticated;

-- apaga o BI de Reposições antigo (as tabelas continuam, vazias)
delete from public.reposicoes_tk where true;
delete from public.reposicoes_tk_info where true;
delete from public.repo_sla where true;
delete from public.repo_sla_hist where true;
delete from public.repo_itens where true;
delete from public.repo_itens_tk where true;
-- ============================================================
-- PARTE 129) Severino › Comprovante de entrega (Brenda 15/12): planilha de tickets "Solicitação de comprovante de entrega"
--   o robô olha no rastreio se há comprovante (canhoto) e guarda a imagem; sem comprovante → mensagem de cobrança por transportadora
create table if not exists public.comprovante_entrega (
  nf              text primary key,      -- "1070-25"
  ticket          text,
  transp_pedido   text,                  -- redespacho Promob, senão transportador Promob
  status_intelipost text,
  data_entrega    text,
  ticket_criado   timestamp,
  na_planilha     boolean not null default true,
  rastreio        jsonb,                 -- {situacao, fonte, evento, data_evento, transp, alvo}
  tem_comprovante boolean,               -- null = robô ainda não olhou
  comprovante_path text,                 -- imagem no bucket "barrar" (pasta comprovantes/)
  comprovante_msg text,
  conferido_em    timestamptz,
  status          text,                  -- cobrar / feito / nao_cobrar
  status_msg      text,
  status_em       timestamptz,
  cobrado_em      timestamptz            -- "✓ OK, enviei" no quadrinho do WhatsApp
);
create table if not exists public.comprovante_info (
  id integer primary key default 1 check (id = 1), arquivo text, linhas integer, enviado_por text, enviado_em timestamptz default now()
);
alter table public.comprovante_entrega enable row level security;
alter table public.comprovante_info enable row level security;
revoke all on public.comprovante_entrega, public.comprovante_info from anon;
grant select, insert, update, delete on public.comprovante_entrega, public.comprovante_info to authenticated;
drop policy if exists "logistica cuida" on public.comprovante_entrega;
drop policy if exists "logistica cuida" on public.comprovante_info;
create policy "logistica cuida" on public.comprovante_entrega for all to authenticated using ((select not public.e_sac())) with check ((select not public.e_sac()));
create policy "logistica cuida" on public.comprovante_info for all to authenticated using ((select not public.e_sac())) with check ((select not public.e_sac()));

create or replace function public.importar_comprovantes(linhas jsonb, arquivo text)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  update public.comprovante_entrega set na_planilha = false where na_planilha is true;
  insert into public.comprovante_entrega (nf, ticket, transp_pedido, status_intelipost, data_entrega, ticket_criado, na_planilha)
  select x->>'nf', x->>'ticket', x->>'transp_pedido', x->>'status_intelipost', x->>'data_entrega', nullif(x->>'ticket_criado','')::timestamp, true
  from jsonb_array_elements(linhas) x where coalesce(x->>'nf','') <> ''
  on conflict (nf) do update set ticket = excluded.ticket, transp_pedido = excluded.transp_pedido, status_intelipost = excluded.status_intelipost,
    data_entrega = excluded.data_entrega, ticket_criado = excluded.ticket_criado, na_planilha = true;
  get diagnostics n = row_count;
  insert into public.comprovante_info (id, arquivo, linhas, enviado_por, enviado_em) values (1, arquivo, n, auth.jwt() ->> 'email', now())
  on conflict (id) do update set arquivo = excluded.arquivo, linhas = excluded.linhas, enviado_por = excluded.enviado_por, enviado_em = now();
  return n;
end $$;
revoke all on function public.importar_comprovantes(jsonb, text) from public, anon;
grant execute on function public.importar_comprovantes(jsonb, text) to authenticated;

-- botão "Conferir agora" e envio da planilha: chama o robô (só lê o rastreio)
create or replace function public.rodar_robo_comprovante()
returns void language plpgsql security definer set search_path = public as $$
declare tk text;
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  begin select decrypted_secret into tk from vault.decrypted_secrets where name = 'github_robo_token' limit 1;
  exception when others then tk := null; end;
  if tk is null then raise exception 'Falta o token do robô no Supabase (github_robo_token).'; end if;
  perform net.http_post(
    url := 'https://api.github.com/repos/moraisbrendao/painel-consulta-datas/actions/workflows/robo-ssw.yml/dispatches',
    headers := jsonb_build_object('Authorization', 'Bearer ' || tk, 'Accept', 'application/vnd.github+json',
                                  'User-Agent', 'painel-preventivo', 'Content-Type', 'application/json'),
    body := jsonb_build_object('ref', 'main', 'inputs', jsonb_build_object('modo', 'comprovante')));
end $$;
revoke all on function public.rodar_robo_comprovante() from public, anon;
grant execute on function public.rodar_robo_comprovante() to authenticated;

-- =================================================================
-- 130) Limpeza automática do banco toda madrugada (Brenda 16/12)
-- A base é enviada todo dia e a tabela "incha" com linhas antigas → o E-loggia trava.
-- 03:00, 03:10 e 03:20 de Brasília (06:00–06:20 UTC). Cada limpeza é um job separado (o VACUUM não roda junto com outro comando).
-- =================================================================
select cron.unschedule(jobname) from cron.job where jobname in ('limpeza-base', 'limpeza-fechados', 'limpeza-conferencia');
select cron.schedule('limpeza-base',        '0 6 * * *',  'vacuum full analyze public.base_pedidos');
select cron.schedule('limpeza-fechados',    '10 6 * * *', 'vacuum full analyze public.intelipost_fechados');
select cron.schedule('limpeza-conferencia', '20 6 * * *', 'vacuum full analyze public.conferencia_ssw');
select jobname, schedule, command from cron.job where jobname like 'limpeza-%';

-- =================================================================
-- 132) Reposições: coluna "Descrição volume" da planilha detalhamento_reposicoes360 (Brenda 17/12)
-- =================================================================
alter table public.repo360 add column if not exists desc_volume text;
create or replace function public.importar_repo360(linhas jsonb, limpar boolean, arquivo text, total integer)
returns integer language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  if limpar then
    delete from public.repo360 where true;
    insert into public.repo360_info (id, arquivo, linhas, enviado_por, enviado_em) values (1, arquivo, total, auth.jwt() ->> 'email', now())
    on conflict (id) do update set arquivo = excluded.arquivo, linhas = excluded.linhas, enviado_por = excluded.enviado_por, enviado_em = now();
  end if;
  insert into public.repo360 (ticket, id_any, pedido, data_solic, motivo, nf_ticket, status, transp_ticket, tipo, volumes, fila, tipo_repo, analisado_por,
                              transp_envio, pedido_promob, nf_promob, valor, transp_repo, transp_redesp, desc_volume)
  select r.ticket, r.id_any, r.pedido, r.data_solic, r.motivo, r.nf_ticket, r.status, r.transp_ticket, r.tipo, r.volumes, r.fila, r.tipo_repo, r.analisado_por,
         r.transp_envio, r.pedido_promob, r.nf_promob, r.valor, r.transp_repo, r.transp_redesp, r.desc_volume
  from jsonb_to_recordset(linhas) as r(ticket text, id_any text, pedido text, data_solic date, motivo text, nf_ticket text, status text, transp_ticket text,
       tipo text, volumes text, fila text, tipo_repo text, analisado_por text, transp_envio text, pedido_promob text, nf_promob text, valor numeric,
       transp_repo text, transp_redesp text, desc_volume text)
  where coalesce(r.ticket, '') <> '';
  return (select count(*) from public.repo360);
end $$;
revoke all on function public.importar_repo360(jsonb, boolean, text, integer) from public, anon;
grant execute on function public.importar_repo360(jsonb, boolean, text, integer) to authenticated;

-- =================================================================
-- 133) Chamados de rastreio: observação do caso + histórico (Brenda 17/12). Nada é apagado.
-- =================================================================
create table if not exists public.chamados_hist (
  id             bigserial primary key,
  caso           text not null,          -- id do chamado (resposta do link, rastreio ou Intelipost)
  pedido         text,
  nf             text,
  tipo           text,                   -- Extravio / Avaria / Falta de volumes
  transportadora text,
  fonte          text,                   -- Link / Rastreio / Intelipost
  acao           text not null,          -- obs / verificado / desfeito
  texto          text,
  por            text default (auth.jwt() ->> 'email'),
  em             timestamptz not null default now()
);
create index if not exists chamados_hist_caso on public.chamados_hist (caso, em desc);
alter table public.chamados_hist enable row level security;
revoke all on public.chamados_hist from anon;
grant select, insert on public.chamados_hist to authenticated;
grant usage, select on sequence public.chamados_hist_id_seq to authenticated;
drop policy if exists "logistica le" on public.chamados_hist;
drop policy if exists "logistica anota" on public.chamados_hist;
create policy "logistica le" on public.chamados_hist for select to authenticated using ((select not public.e_sac()));
create policy "logistica anota" on public.chamados_hist for insert to authenticated with check ((select not public.e_sac()));

-- =================================================================
-- 134) Reposições: razão social da NF nova + CT-e cobrado (Brenda 17/12)
--      (inclui a coluna da parte 132; pode rodar mesmo se a 132 já foi)
-- =================================================================
alter table public.repo360 add column if not exists desc_volume text;
alter table public.repo360 add column if not exists chave_nf   text;
alter table public.repo360 add column if not exists cliente_nf text;
alter table public.repo360 add column if not exists chave_cte  text;
alter table public.repo360 add column if not exists valor_cte  numeric;
create or replace function public.importar_repo360(linhas jsonb, limpar boolean, arquivo text, total integer)
returns integer language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.e_sac() then raise exception 'Sem permissão.'; end if;
  if limpar then
    delete from public.repo360 where true;
    insert into public.repo360_info (id, arquivo, linhas, enviado_por, enviado_em) values (1, arquivo, total, auth.jwt() ->> 'email', now())
    on conflict (id) do update set arquivo = excluded.arquivo, linhas = excluded.linhas, enviado_por = excluded.enviado_por, enviado_em = now();
  end if;
  insert into public.repo360 (ticket, id_any, pedido, data_solic, motivo, nf_ticket, status, transp_ticket, tipo, volumes, fila, tipo_repo, analisado_por,
                              transp_envio, pedido_promob, nf_promob, valor, transp_repo, transp_redesp, desc_volume, chave_nf, cliente_nf, chave_cte, valor_cte)
  select r.ticket, r.id_any, r.pedido, r.data_solic, r.motivo, r.nf_ticket, r.status, r.transp_ticket, r.tipo, r.volumes, r.fila, r.tipo_repo, r.analisado_por,
         r.transp_envio, r.pedido_promob, r.nf_promob, r.valor, r.transp_repo, r.transp_redesp, r.desc_volume, r.chave_nf, r.cliente_nf, r.chave_cte, r.valor_cte
  from jsonb_to_recordset(linhas) as r(ticket text, id_any text, pedido text, data_solic date, motivo text, nf_ticket text, status text, transp_ticket text,
       tipo text, volumes text, fila text, tipo_repo text, analisado_por text, transp_envio text, pedido_promob text, nf_promob text, valor numeric,
       transp_repo text, transp_redesp text, desc_volume text, chave_nf text, cliente_nf text, chave_cte text, valor_cte numeric)
  where coalesce(r.ticket, '') <> '';
  return (select count(*) from public.repo360);
end $$;
revoke all on function public.importar_repo360(jsonb, boolean, text, integer) from public, anon;
grant execute on function public.importar_repo360(jsonb, boolean, text, integer) to authenticated;
-- Parte 135 (18/12): planilha de Débitos (fila Análise de débitos) guardada para todos verem
create table if not exists public.debitos_plan (
  id          integer primary key default 1 check (id = 1),
  arquivo     text,
  linhas      jsonb not null default '[]'::jsonb,
  total       integer,
  enviado_por text default (auth.jwt() ->> 'email'),
  enviado_em  timestamptz not null default now()
);
alter table public.debitos_plan enable row level security;
drop policy if exists "logados leem" on public.debitos_plan;
create policy "logados leem" on public.debitos_plan for select to authenticated using (true);
drop policy if exists "logados gravam" on public.debitos_plan;
create policy "logados gravam" on public.debitos_plan for insert to authenticated with check (true);
drop policy if exists "logados atualizam" on public.debitos_plan;
create policy "logados atualizam" on public.debitos_plan for update to authenticated using (true) with check (true);
revoke all on public.debitos_plan from anon;
grant select, insert, update on public.debitos_plan to authenticated;

-- PARTE 138) Link das transportadoras (Brenda 28/12): tirar NFs do link à mão (ex.: já entregues, mas a base ainda mostra em trânsito)
create table if not exists public.link_ocultos (
  k       text primary key,          -- chave_nf da NF
  nf      text not null,
  motivo  text,
  por     text default (auth.jwt() ->> 'email'),
  em      timestamptz not null default now()
);
alter table public.link_ocultos enable row level security;
revoke all on public.link_ocultos from anon;
grant select, insert, update, delete on public.link_ocultos to authenticated;
drop policy if exists "logistica cuida" on public.link_ocultos;
create policy "logistica cuida" on public.link_ocultos for all to authenticated using ((select not public.e_sac())) with check ((select not public.e_sac()));
insert into public.link_ocultos (k, nf, motivo, por) values
  (public.chave_nf('15564-34'), '15564-34', 'Já entregue (Brenda 28/12)', 'Brenda'),
  (public.chave_nf('16688-34'), '16688-34', 'Já entregue (Brenda 28/12)', 'Brenda')
on conflict (k) do nothing;

create or replace function public.link_pendentes(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; hoje date := (now() at time zone 'America/Sao_Paulo')::date; r jsonb; sem_nf text[]; ret jsonb;
begin
  l := public._link_de(p_token);
  update public.transp_links set ultimo_acesso = now(), acessos = acessos + 1 where id = l.id;
  select coalesce(array_agg(distinct public.chave_nf(h.nota_ticket)), '{}') into sem_nf
    from public.repo_hist h
    left join public.reposicoes_tk rt on rt.ticket = h.ticket
   where h.envio_id = (select max(id) from public.repo_envios)
     and coalesce(h.nota_ticket, '') <> ''
     and coalesce(rt.status, '') !~* 'RESOLVID|ENCERRAD'
     and coalesce(h.fila_atual, '') !~* 'RECUPERA'
     and (coalesce(h.fila_atual, '') ~* 'AGUARDANDO FATURAMENTO|CONFIRMAR NOVA DATA|DIGITAR PEDIDO DE REPOSI|UPLOAD DE ARQUIVO'
          or not exists (select 1 from public.repo_hist y where y.ticket = h.ticket and y.nf_nova <> ''));
  with cand as materialized (
    select b.pedido, b.nf, public.chave_nf(b.nf) as k, b.transportadora, b.cidade, b.uf, b.extra ->> 'cep' as cep,
           coalesce(b.prev_original, b.prev_atual) as prometido, b.micro_status, b.data_expedicao, t.nova_data
      from public.base_pedidos b
      left join public.tratativas t on t.pedido = b.pedido
     where b.transportadora = any (l.transportadoras)
       and b.data_expedicao is not null
       and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%'
       and trim(coalesce(b.status_intelipost, '')) !~* '^(despachado|falha ao criar|criado|pr[eé][- ]?lista)'
       and (t.nova_data is null or t.nova_data < hoje)
       and (coalesce(b.prev_original, b.prev_atual) <= hoje + 1 or coalesce(b.range_atrasos, '') ilike 'vencido%' or t.nova_data < hoje)
  ), rh as materialized (   -- parte 98: NF de reposição do último detalhamento (série pela chave de acesso: posições 23-25)
    select distinct on (k) k, nf_repo, tipo, em from (
      select public.chave_nf(h.nota_ticket) as k,
             h.nf_nova || case when position('-' in h.nf_nova) = 0 and coalesce(h.chave_nf_nova, '') ~ '^\d{44}$'
                               then '-' || (substr(h.chave_nf_nova, 23, 3)::int)::text else '' end as nf_repo,
             h.tipo_reposicao as tipo, h.data_emissao_nf as em
        from public.repo_hist h
       where h.envio_id = (select max(id) from public.repo_envios) and h.nf_nova <> '' and coalesce(h.nota_ticket, '') <> '') z
     order by k, em desc nulls last
  ), ok as materialized (
    select c.* from cand c
     where not exists (select 1 from public.intelipost_fechados f where f.pedido = c.pedido)
       and not exists (select 1 from public.ocorrencias_tk z where z.nf = c.k and coalesce(z.status, '') ilike 'novo%')
       and not (c.k = any (sem_nf))
       and not exists (select 1 from public.barrar_entrega z where z.nf = c.k and z.decisao = 'barrar' and z.portal_status = 'feito')
       and not exists (select 1 from public.link_ocultos o where o.k = c.k)   -- parte 138: tiradas do link à mão (ex.: já entregues)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'pedido', c.pedido, 'nf', c.nf, 'transportadora', c.transportadora, 'cidade', c.cidade, 'uf', c.uf, 'cep', nullif(regexp_replace(coalesce(c.cep, ''), '\D', '', 'g'), ''),
           'prometido', c.prometido, 'micro', c.micro_status, 'expedicao', c.data_expedicao,
           'nova_antiga', c.nova_data,
           'barrar', be.nf is not null,
           'oc_msg', case when o.nf is not null then left(o.mensagem, 500) end, 'oc_em', o.mensagem_em, 'oc_motivo', o.motivo, 'oc_lado', o.lado,
           'nf_repo', coalesce(tn.nf_repo, rh.nf_repo), 'repo_tipo', coalesce(tn.tipo, rh.tipo),
           'sd_motivo', sd.motivo, 'sd_obs', sd.obs, 'sd_sku', sd.sku, 'sd_em', sd.em) order by c.prometido, c.pedido), '[]'::jsonb)
    into r
    from ok c
    left join lateral (select x.nf from public.barrar_entrega x where x.na_planilha and x.nf = c.k limit 1) be on true
    left join lateral (select x.nf, x.mensagem, x.mensagem_em, x.motivo, case when coalesce(x.solicitante, '') ilike 'multi%' then 'multi' else 'transp' end as lado
                         from public.ocorrencias_tk x
                        where x.nf = c.k and coalesce(x.status, '') ilike '%andamento%'
                        order by (coalesce(x.solicitante, '') ilike 'multi%') desc, x.mensagem_em desc nulls last limit 1) o on true
    left join lateral (select x.nf_nova || case when x.serie is not null and position('-' in x.nf_nova) = 0 then '-' || x.serie else '' end as nf_repo, x.tipo
                         from public.troca_notas x where x.pedido = c.pedido and coalesce(x.nf_nova, '') <> ''
                        order by x.data_emissao desc nulls last limit 1) tn on true
    left join rh on rh.k = c.k
    -- parte 95: último retorno SEM data que a transportadora deu (motivo + observação), para mostrar e preencher de novo
    left join lateral (select x.motivo, x.obs, x.sku, x.em from public.link_respostas x
                        where x.pedido = c.pedido and x.nova_data is null order by x.em desc limit 1) sd on true;
  insert into public.link_acessos (link_id, nome, qtd, pedidos)
  select l.id, l.nome, jsonb_array_length(r), coalesce(array(select e ->> 'pedido' from jsonb_array_elements(r) e), '{}');
  -- parte 96: pedidos que a transportadora já retornou pelo link (últimos 30 dias), com o último retorno de cada um
  select coalesce(jsonb_agg(jsonb_build_object(
           'pedido', x.pedido, 'nf', coalesce(b.nf, x.nf), 'cidade', b.cidade, 'uf', b.uf,
           'cep', nullif(regexp_replace(coalesce(b.extra ->> 'cep', ''), '\D', '', 'g'), ''),
           'prometido', coalesce(b.prev_original, b.prev_atual, x.prometido), 'micro', b.micro_status,
           'situacao', case when b.pedido is null then 'fora' when coalesce(b.status_intelipost, '') ilike 'entregue%' then 'entregue'
                            when coalesce(b.status_intelipost, '') ilike 'cancelado%' then 'cancelado' else 'aberto' end,
           'r_nova', x.nova_data, 'r_motivo', x.motivo, 'r_obs', x.obs, 'r_sku', x.sku, 'r_em', x.em, 'r_qtd', x.qtd,
           -- parte 104 (Brenda 27/11): alertas também nos retornados (barrar, retorno da ocorrência, nota de reposição)
           'barrar', be.nf is not null,
           'oc_msg', case when o.nf is not null then left(o.mensagem, 500) end, 'oc_em', o.mensagem_em, 'oc_motivo', o.motivo, 'oc_lado', o.lado,
           'nf_repo', coalesce(tn.nf_repo, rh2.nf_repo), 'repo_tipo', coalesce(tn.tipo, rh2.tipo)) order by x.em desc), '[]'::jsonb)
    into ret
    from (select distinct on (y.pedido) y.*, count(*) over (partition by y.pedido) as qtd
            from public.link_respostas y
           where y.em >= now() - interval '30 days' and (y.link_id = l.id or y.transportadora = any (l.transportadoras))
           order by y.pedido, y.em desc) x
    left join public.base_pedidos b on b.pedido = x.pedido
    left join lateral (select public.chave_nf(coalesce(b.nf, x.nf)) as k) kk on true
    left join lateral (select z.nf from public.barrar_entrega z where z.na_planilha and z.nf = kk.k
                          and not (z.decisao = 'barrar' and z.portal_status = 'feito') limit 1) be on true
    left join lateral (select z.nf, z.mensagem, z.mensagem_em, z.motivo, case when coalesce(z.solicitante, '') ilike 'multi%' then 'multi' else 'transp' end as lado
                         from public.ocorrencias_tk z
                        where z.nf = kk.k and coalesce(z.status, '') ilike '%andamento%'
                        order by (coalesce(z.solicitante, '') ilike 'multi%') desc, z.mensagem_em desc nulls last limit 1) o on true
    left join lateral (select z.nf_nova || case when z.serie is not null and position('-' in z.nf_nova) = 0 then '-' || z.serie else '' end as nf_repo, z.tipo
                         from public.troca_notas z where z.pedido = x.pedido and coalesce(z.nf_nova, '') <> ''
                        order by z.data_emissao desc nulls last limit 1) tn on true
    left join lateral (select h.nf_nova || case when position('-' in h.nf_nova) = 0 and coalesce(h.chave_nf_nova, '') ~ '^\d{44}$'
                               then '-' || (substr(h.chave_nf_nova, 23, 3)::int)::text else '' end as nf_repo, h.tipo_reposicao as tipo
                         from public.repo_hist h
                        where h.envio_id = (select max(id) from public.repo_envios) and h.nf_nova <> '' and public.chave_nf(h.nota_ticket) = kk.k
                        order by h.data_emissao_nf desc nulls last limit 1) rh2 on true
   where not exists (select 1 from public.link_ocultos o2 where o2.k = kk.k);   -- parte 138
  return jsonb_build_object('nome', l.nome, 'hoje', hoje, 'itens', r, 'retornados', ret);
end $$;
notify pgrst, 'reload schema';
-- PARTE 139) Link das transportadoras (Brenda 28/12): botão "Esta NF já foi entregue". Rode DEPOIS da parte 138.
-- Fica registrado quem da transportadora informou (nome digitado), a data da entrega, a hora do aviso e o link usado.
alter table public.link_ocultos add column if not exists pedido text;
alter table public.link_ocultos add column if not exists link_id bigint;
alter table public.link_ocultos add column if not exists transportadora text;
alter table public.link_ocultos add column if not exists informante text;
alter table public.link_ocultos add column if not exists data_entrega date;
alter table public.link_ocultos add column if not exists origem text not null default 'painel';

create or replace function public.link_informar_entregue(p_token text, p_pedido text, p_data date, p_nome text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; b public.base_pedidos; hoje date := (now() at time zone 'America/Sao_Paulo')::date; nm text := left(trim(coalesce(p_nome, '')), 80);
begin
  l := public._link_de(p_token);
  if length(nm) < 3 then raise exception 'Informe o seu nome.'; end if;
  if p_data is null or p_data > hoje or p_data < hoje - 180 then raise exception 'Data da entrega inválida.'; end if;
  select * into b from public.base_pedidos where pedido = p_pedido and transportadora = any (l.transportadoras) limit 1;
  if not found then raise exception 'Este pedido não está na lista desta transportadora.'; end if;
  insert into public.link_ocultos (k, nf, motivo, por, pedido, link_id, transportadora, informante, data_entrega, origem, em)
  values (public.chave_nf(b.nf), b.nf, 'Transportadora informou ENTREGUE em ' || to_char(p_data, 'DD/MM/YYYY'), nm || ' (' || l.nome || ')',
          b.pedido, l.id, b.transportadora, nm, p_data, 'transportadora', now())
  on conflict (k) do update set motivo = excluded.motivo, por = excluded.por, pedido = excluded.pedido, link_id = excluded.link_id, transportadora = excluded.transportadora,
    informante = excluded.informante, data_entrega = excluded.data_entrega, origem = excluded.origem, em = now();
  insert into public.link_respostas (link_id, nome, pedido, nf, transportadora, prometido, motivo, obs)
  values (l.id, l.nome, b.pedido, b.nf, b.transportadora, coalesce(b.prev_original, b.prev_atual), 'Entregue (informado pela transportadora)',
          'Entregue em ' || to_char(p_data, 'DD/MM/YYYY') || ' · informado por ' || nm);
  insert into public.tratativas (pedido, observacao, atualizado_por)
  values (b.pedido, 'Transportadora informou ENTREGUE em ' || to_char(p_data, 'DD/MM/YYYY') || ' (por ' || nm || ', pelo link, ' || to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') || ')', 'link: ' || l.nome)
  on conflict (pedido) do update set observacao = excluded.observacao, atualizado_por = excluded.atualizado_por, atualizado_em = now();
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.link_informar_entregue(text, text, date, text) from public;
grant execute on function public.link_informar_entregue(text, text, date, text) to anon, authenticated;
notify pgrst, 'reload schema';

-- PARTE 140) Link das transportadoras (Brenda 28/12): casos abertos do Reclame Aqui no link, como prioridade máxima. Rode DEPOIS das partes 138 e 139.
create or replace function public.link_pendentes(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.transp_links; hoje date := (now() at time zone 'America/Sao_Paulo')::date; r jsonb; sem_nf text[]; ret jsonb; ra_nf text[];
begin
  l := public._link_de(p_token);
  update public.transp_links set ultimo_acesso = now(), acessos = acessos + 1 where id = l.id;
  select coalesce(array_agg(distinct public.chave_nf(h.nota_ticket)), '{}') into sem_nf
    from public.repo_hist h
    left join public.reposicoes_tk rt on rt.ticket = h.ticket
   where h.envio_id = (select max(id) from public.repo_envios)
     and coalesce(h.nota_ticket, '') <> ''
     and coalesce(rt.status, '') !~* 'RESOLVID|ENCERRAD'
     and coalesce(h.fila_atual, '') !~* 'RECUPERA'
     and (coalesce(h.fila_atual, '') ~* 'AGUARDANDO FATURAMENTO|CONFIRMAR NOVA DATA|DIGITAR PEDIDO DE REPOSI|UPLOAD DE ARQUIVO'
          or not exists (select 1 from public.repo_hist y where y.ticket = h.ticket and y.nf_nova <> ''));
  -- parte 140 (Brenda 28/12): NFs dos casos abertos do Reclame Aqui (nova NF e NF original) = prioridade máxima, aparecem todo dia até entregar
  select coalesce(array_agg(distinct k), '{}') into ra_nf from (
    select public.chave_nf(nova_nf) as k from public.reclame_aqui where not finalizado and coalesce(nova_nf, '') ~ '\d'
    union select public.chave_nf(nfo) from public.reclame_aqui where not finalizado and coalesce(nfo, '') ~ '\d') z;
  with cand as materialized (
    select b.pedido, b.nf, public.chave_nf(b.nf) as k, b.transportadora, b.cidade, b.uf, b.extra ->> 'cep' as cep,
           coalesce(b.prev_original, b.prev_atual) as prometido, b.micro_status, b.data_expedicao, t.nova_data
      from public.base_pedidos b
      left join public.tratativas t on t.pedido = b.pedido
     where b.transportadora = any (l.transportadoras)
       and b.data_expedicao is not null
       and coalesce(b.status_intelipost, '') not ilike 'entregue%' and coalesce(b.status_intelipost, '') not ilike 'cancelado%'
       and trim(coalesce(b.status_intelipost, '')) !~* '^(despachado|falha ao criar|criado|pr[eé][- ]?lista)'
       and ((    (t.nova_data is null or t.nova_data < hoje)
             and (coalesce(b.prev_original, b.prev_atual) <= hoje + 1 or coalesce(b.range_atrasos, '') ilike 'vencido%' or t.nova_data < hoje))
            or public.chave_nf(b.nf) = any (ra_nf))
  ), rh as materialized (   -- parte 98: NF de reposição do último detalhamento (série pela chave de acesso: posições 23-25)
    select distinct on (k) k, nf_repo, tipo, em from (
      select public.chave_nf(h.nota_ticket) as k,
             h.nf_nova || case when position('-' in h.nf_nova) = 0 and coalesce(h.chave_nf_nova, '') ~ '^\d{44}$'
                               then '-' || (substr(h.chave_nf_nova, 23, 3)::int)::text else '' end as nf_repo,
             h.tipo_reposicao as tipo, h.data_emissao_nf as em
        from public.repo_hist h
       where h.envio_id = (select max(id) from public.repo_envios) and h.nf_nova <> '' and coalesce(h.nota_ticket, '') <> '') z
     order by k, em desc nulls last
  ), ok as materialized (
    select c.* from cand c
     where not exists (select 1 from public.intelipost_fechados f where f.pedido = c.pedido)
       and not exists (select 1 from public.ocorrencias_tk z where z.nf = c.k and coalesce(z.status, '') ilike 'novo%')
       and not (c.k = any (sem_nf))
       and not exists (select 1 from public.barrar_entrega z where z.nf = c.k and z.decisao = 'barrar' and z.portal_status = 'feito')
       and not exists (select 1 from public.link_ocultos o where o.k = c.k)   -- parte 138: tiradas do link à mão (ex.: já entregues)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'pedido', c.pedido, 'nf', c.nf, 'transportadora', c.transportadora, 'cidade', c.cidade, 'uf', c.uf, 'cep', nullif(regexp_replace(coalesce(c.cep, ''), '\D', '', 'g'), ''),
           'prometido', c.prometido, 'micro', c.micro_status, 'expedicao', c.data_expedicao,
           'nova_antiga', case when c.nova_data < hoje then c.nova_data end,
           'ra', c.k = any (ra_nf),
           'barrar', be.nf is not null,
           'oc_msg', case when o.nf is not null then left(o.mensagem, 500) end, 'oc_em', o.mensagem_em, 'oc_motivo', o.motivo, 'oc_lado', o.lado,
           'nf_repo', coalesce(tn.nf_repo, rh.nf_repo), 'repo_tipo', coalesce(tn.tipo, rh.tipo),
           'sd_motivo', sd.motivo, 'sd_obs', sd.obs, 'sd_sku', sd.sku, 'sd_em', sd.em) order by (c.k = any (ra_nf)) desc, c.prometido, c.pedido), '[]'::jsonb)
    into r
    from ok c
    left join lateral (select x.nf from public.barrar_entrega x where x.na_planilha and x.nf = c.k limit 1) be on true
    left join lateral (select x.nf, x.mensagem, x.mensagem_em, x.motivo, case when coalesce(x.solicitante, '') ilike 'multi%' then 'multi' else 'transp' end as lado
                         from public.ocorrencias_tk x
                        where x.nf = c.k and coalesce(x.status, '') ilike '%andamento%'
                        order by (coalesce(x.solicitante, '') ilike 'multi%') desc, x.mensagem_em desc nulls last limit 1) o on true
    left join lateral (select x.nf_nova || case when x.serie is not null and position('-' in x.nf_nova) = 0 then '-' || x.serie else '' end as nf_repo, x.tipo
                         from public.troca_notas x where x.pedido = c.pedido and coalesce(x.nf_nova, '') <> ''
                        order by x.data_emissao desc nulls last limit 1) tn on true
    left join rh on rh.k = c.k
    -- parte 95: último retorno SEM data que a transportadora deu (motivo + observação), para mostrar e preencher de novo
    left join lateral (select x.motivo, x.obs, x.sku, x.em from public.link_respostas x
                        where x.pedido = c.pedido and x.nova_data is null order by x.em desc limit 1) sd on true;
  insert into public.link_acessos (link_id, nome, qtd, pedidos)
  select l.id, l.nome, jsonb_array_length(r), coalesce(array(select e ->> 'pedido' from jsonb_array_elements(r) e), '{}');
  -- parte 96: pedidos que a transportadora já retornou pelo link (últimos 30 dias), com o último retorno de cada um
  select coalesce(jsonb_agg(jsonb_build_object(
           'pedido', x.pedido, 'nf', coalesce(b.nf, x.nf), 'cidade', b.cidade, 'uf', b.uf,
           'cep', nullif(regexp_replace(coalesce(b.extra ->> 'cep', ''), '\D', '', 'g'), ''),
           'prometido', coalesce(b.prev_original, b.prev_atual, x.prometido), 'micro', b.micro_status,
           'situacao', case when b.pedido is null then 'fora' when coalesce(b.status_intelipost, '') ilike 'entregue%' then 'entregue'
                            when coalesce(b.status_intelipost, '') ilike 'cancelado%' then 'cancelado' else 'aberto' end,
           'r_nova', x.nova_data, 'r_motivo', x.motivo, 'r_obs', x.obs, 'r_sku', x.sku, 'r_em', x.em, 'r_qtd', x.qtd,
           -- parte 104 (Brenda 27/11): alertas também nos retornados (barrar, retorno da ocorrência, nota de reposição)
           'barrar', be.nf is not null,
           'oc_msg', case when o.nf is not null then left(o.mensagem, 500) end, 'oc_em', o.mensagem_em, 'oc_motivo', o.motivo, 'oc_lado', o.lado,
           'nf_repo', coalesce(tn.nf_repo, rh2.nf_repo), 'repo_tipo', coalesce(tn.tipo, rh2.tipo)) order by x.em desc), '[]'::jsonb)
    into ret
    from (select distinct on (y.pedido) y.*, count(*) over (partition by y.pedido) as qtd
            from public.link_respostas y
           where y.em >= now() - interval '30 days' and (y.link_id = l.id or y.transportadora = any (l.transportadoras))
           order by y.pedido, y.em desc) x
    left join public.base_pedidos b on b.pedido = x.pedido
    left join lateral (select public.chave_nf(coalesce(b.nf, x.nf)) as k) kk on true
    left join lateral (select z.nf from public.barrar_entrega z where z.na_planilha and z.nf = kk.k
                          and not (z.decisao = 'barrar' and z.portal_status = 'feito') limit 1) be on true
    left join lateral (select z.nf, z.mensagem, z.mensagem_em, z.motivo, case when coalesce(z.solicitante, '') ilike 'multi%' then 'multi' else 'transp' end as lado
                         from public.ocorrencias_tk z
                        where z.nf = kk.k and coalesce(z.status, '') ilike '%andamento%'
                        order by (coalesce(z.solicitante, '') ilike 'multi%') desc, z.mensagem_em desc nulls last limit 1) o on true
    left join lateral (select z.nf_nova || case when z.serie is not null and position('-' in z.nf_nova) = 0 then '-' || z.serie else '' end as nf_repo, z.tipo
                         from public.troca_notas z where z.pedido = x.pedido and coalesce(z.nf_nova, '') <> ''
                        order by z.data_emissao desc nulls last limit 1) tn on true
    left join lateral (select h.nf_nova || case when position('-' in h.nf_nova) = 0 and coalesce(h.chave_nf_nova, '') ~ '^\d{44}$'
                               then '-' || (substr(h.chave_nf_nova, 23, 3)::int)::text else '' end as nf_repo, h.tipo_reposicao as tipo
                         from public.repo_hist h
                        where h.envio_id = (select max(id) from public.repo_envios) and h.nf_nova <> '' and public.chave_nf(h.nota_ticket) = kk.k
                        order by h.data_emissao_nf desc nulls last limit 1) rh2 on true
   where not exists (select 1 from public.link_ocultos o2 where o2.k = kk.k);   -- parte 138
  return jsonb_build_object('nome', l.nome, 'hoje', hoje, 'itens', r, 'retornados', ret);
end $$;
notify pgrst, 'reload schema';
-- PARTE 141) Gerar XML (Brenda 28/12): busca da chave da NF na base sem "statement timeout" (usa índice pelo número da NF)
create index if not exists base_pedidos_nf_num on public.base_pedidos ((split_part(public.chave_nf(nf), '-', 1)));
create or replace function public.chaves_por_nf(p_nums text[])
returns table (pedido text, nf text, transportadora text, chave text)
language sql stable set search_path = public set statement_timeout = '60s' as $$
  select b.pedido, b.nf, b.transportadora, b.extra ->> 'chave'
    from public.base_pedidos b
   where split_part(public.chave_nf(b.nf), '-', 1) = any (p_nums)
$$;
revoke all on function public.chaves_por_nf(text[]) from public, anon;
grant execute on function public.chaves_por_nf(text[]) to authenticated;
notify pgrst, 'reload schema';
-- PARTE 142) Canais prioritários no link das transportadoras (Brenda 29/12: Mercado Livre, Amazon e Madeira Madeira com a conta em risco)
create table if not exists public.link_canais_prio (
  canal      text primary key,
  criado_em  timestamptz not null default now(),
  criado_por text default (auth.jwt() ->> 'email')
);
alter table public.link_canais_prio enable row level security;
drop policy if exists "logistica le" on public.link_canais_prio;
create policy "logistica le" on public.link_canais_prio for select to authenticated using (true);
drop policy if exists "logistica grava" on public.link_canais_prio;
create policy "logistica grava" on public.link_canais_prio for all to authenticated using ((select not public.e_sac())) with check ((select not public.e_sac()));
grant select, insert, update, delete on public.link_canais_prio to authenticated;
insert into public.link_canais_prio (canal) values ('Mercado Livre'), ('Amazon'), ('Madeira Madeira') on conflict do nothing;
-- a função de hoje vira link_pendentes_base; a nova link_pendentes chama ela e junta canal + prioridade (rodar de novo não estraga)
do $$ begin
  if not exists (select 1 from pg_proc where proname = 'link_pendentes_base' and pronamespace = 'public'::regnamespace) then
    alter function public.link_pendentes(text) rename to link_pendentes_base;
  end if;
end $$;
revoke all on function public.link_pendentes_base(text) from public, anon, authenticated;
create or replace function public._canal_prio(p_canal text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p_canal, '') <> '' and exists (select 1 from public.link_canais_prio c
    where replace(lower(p_canal), ' ', '') like '%' || replace(lower(c.canal), ' ', '') || '%')
$$;
create or replace function public.link_pendentes(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb; it jsonb; rt jsonb;
begin
  v := public.link_pendentes_base(p_token);
  if v is null or not (v ? 'itens') then return v; end if;
  select coalesce(jsonb_agg(e || jsonb_build_object('canal', b.canal, 'prio', public._canal_prio(b.canal))
           order by coalesce((e ->> 'ra')::boolean, false) desc, public._canal_prio(b.canal) desc, n), '[]'::jsonb) into it
    from jsonb_array_elements(v -> 'itens') with ordinality as x(e, n)
    left join public.base_pedidos b on b.pedido = e ->> 'pedido';
  select coalesce(jsonb_agg(e || jsonb_build_object('canal', b.canal, 'prio', public._canal_prio(b.canal)) order by n), '[]'::jsonb) into rt
    from jsonb_array_elements(coalesce(v -> 'retornados', '[]'::jsonb)) with ordinality as x(e, n)
    left join public.base_pedidos b on b.pedido = e ->> 'pedido';
  return v || jsonb_build_object('itens', it, 'retornados', rt,
    'canais_prio', coalesce((select jsonb_agg(canal order by criado_em) from public.link_canais_prio), '[]'::jsonb));
end $$;
revoke all on function public.link_pendentes(text) from public;
grant execute on function public.link_pendentes(text) to anon, authenticated;
notify pgrst, 'reload schema';
