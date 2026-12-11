-- =====================================================================
--  Reserva de Quadras de Tênis LTC — NOTIFICAÇÕES NO CELULAR
--  Rode DEPOIS do supabase.sql, no SQL Editor do Supabase (pode rodar de novo
--  sem problema: ele só cria o que falta e atualiza as funções).
--
--  Como funciona:
--   • as ações do site (reservar, cancelar, penalidade, aviso...) colocam a
--     notificação numa fila (tabela notificacoes);
--   • a cada minuto o Supabase chama o site (/api/tick), que envia a fila
--     para os celulares;
--   • o próprio site também chama /api/tick logo depois de cada ação, então
--     a maioria das notificações chega em segundos.
-- =====================================================================

-- ---------- Extensões (agendador e chamadas HTTP do Supabase) ----------
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;
create extension if not exists pg_net with schema extensions;

-- Funções internas ficam num esquema que o site não enxerga
create schema if not exists ltc_interno;
revoke all on schema ltc_interno from public, anon, authenticated;

-- ---------- Configuração interna (nada aqui é visível pelo site) ----------
create table if not exists public.notif_config (
  chave text primary key,
  valor text not null
);
alter table public.notif_config enable row level security;
insert into public.notif_config (chave, valor) values
  ('url_tick', 'https://agendatenis-ltc.vercel.app/api/tick'),
  ('cron_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (chave) do nothing;

-- ---------- Aparelhos inscritos (um por celular/navegador) ----------
create table if not exists public.push_inscricoes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  aparelho   text,
  criado_em  timestamptz not null default now()
);
create index if not exists push_inscricoes_user on public.push_inscricoes (user_id);
alter table public.push_inscricoes enable row level security;
drop policy if exists "push: vejo os meus aparelhos" on public.push_inscricoes;
create policy "push: vejo os meus aparelhos" on public.push_inscricoes
  for select to authenticated using (user_id = auth.uid());

-- ---------- Fila de notificações ----------
create table if not exists public.notificacoes (
  id          bigserial primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  titulo      text not null,
  corpo       text not null,
  url         text not null default '/#minhas',
  chave       text unique,                 -- evita mandar a mesma notificação duas vezes
  status      text not null default 'pendente'
              check (status in ('pendente','enviando','enviada','sem_aparelho','erro','descartada')),
  tentativas  int not null default 0,
  criada_em   timestamptz not null default now(),
  enviada_em  timestamptz
);
create index if not exists notificacoes_pendentes on public.notificacoes (status, criada_em);
alter table public.notificacoes enable row level security;

-- ---------- Permissões ----------
-- O site (anon/authenticated) não lê nem grava estas tabelas diretamente.
revoke all on public.notif_config, public.notificacoes from anon, authenticated;
revoke all on public.push_inscricoes from anon;
revoke insert, update, delete on public.push_inscricoes from authenticated;
grant select on public.push_inscricoes to authenticated;
-- O servidor do site (chave secreta = service_role) precisa ler e gravar tudo.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- ---------- Textos auxiliares ----------
create or replace function ltc_interno.notif_nome(p_socio uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when array_length(regexp_split_to_array(btrim(nome), '\s+'), 1) > 1
              then split_part(btrim(nome), ' ', 1) || ' ' || (regexp_split_to_array(btrim(nome), '\s+'))[array_length(regexp_split_to_array(btrim(nome), '\s+'), 1)]
              else btrim(nome) end
    from public.socios where id = p_socio $$;

-- "Quadra 2 · hoje · 18:30–20:00"
create or replace function ltc_interno.notif_quando(p_reserva uuid) returns text
language sql stable security definer set search_path = public as $$
  select q.nome || ' · ' ||
         case when r.data = public.agora_local()::date then 'hoje'
              when r.data = public.agora_local()::date + 1 then 'amanhã'
              else (array['dom','seg','ter','qua','qui','sex','sáb'])[extract(dow from r.data)::int + 1] || ' ' || to_char(r.data, 'DD/MM') end
         || ' · ' || to_char(r.hora_inicio, 'HH24:MI') || '–' ||
         to_char(r.hora_inicio + make_interval(mins => c.duracao_min), 'HH24:MI')
    from public.reservas r join public.quadras q on q.id = r.quadra_id
    cross join public.configuracoes c
   where r.id = p_reserva and c.id = 1 $$;

-- coloca uma notificação na fila (só para sócios com conta)
create or replace function ltc_interno.notif_enfileirar(p_socio uuid, p_titulo text, p_corpo text, p_url text, p_chave text)
returns void language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  select user_id into u from public.socios where id = p_socio;
  if u is null then return; end if;
  insert into public.notificacoes (user_id, titulo, corpo, url, chave)
  values (u, p_titulo, p_corpo, coalesce(p_url, '/#minhas'), p_chave)
  on conflict (chave) do nothing;
end $$;

-- ---------- 1. Você foi incluído num jogo ----------
create or replace function ltc_interno.notif_jogador_incluido() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.reservas;
begin
  if new.socio_id is null then return new; end if;
  select * into r from public.reservas where id = new.reserva_id;
  if r.id is null or r.status <> 'ativa' or new.socio_id = r.titular_id then return new; end if;
  perform ltc_interno.notif_enfileirar(new.socio_id,
    'Você foi incluído num jogo',
    case when r.criado_por is not null and r.criado_por <> r.titular_id
         then 'A administração marcou você num jogo de ' || ltc_interno.notif_nome(r.titular_id) || ': '
         else ltc_interno.notif_nome(r.titular_id) || ' marcou você: ' end
    || ltc_interno.notif_quando(r.id) || '.',
    '/#minhas', 'incluido-' || r.id || '-' || new.socio_id);
  return new;
end $$;
drop trigger if exists ltc_notif_incluido on public.reserva_jogadores;

create or replace function ltc_interno.notif_reserva_pela_adm() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.criado_por is not null and new.criado_por <> new.titular_id then
    perform ltc_interno.notif_enfileirar(new.titular_id, 'Jogo marcado para você',
      'A administração reservou em seu nome: ' || ltc_interno.notif_quando(new.id) || '.',
      '/#minhas', 'pela-adm-' || new.id);
  end if;
  return new;
end $$;
drop trigger if exists ltc_notif_pela_adm on public.reservas;
create trigger ltc_notif_pela_adm after insert on public.reservas
  for each row execute function ltc_interno.notif_reserva_pela_adm();
create trigger ltc_notif_incluido after insert on public.reserva_jogadores
  for each row execute function ltc_interno.notif_jogador_incluido();

-- ---------- 3. Reserva cancelada ----------
create or replace function ltc_interno.notif_reserva_cancelada() returns trigger
language plpgsql security definer set search_path = public as $$
declare j record; pelo_titular boolean; quando text; motivo text;
begin
  if not (old.status = 'ativa' and new.status = 'cancelada') then return new; end if;
  -- jogo que já passou não interessa a ninguém
  if new.data + new.hora_inicio < public.agora_local() then return new; end if;
  pelo_titular := new.cancelado_por is not distinct from new.titular_id;
  quando := ltc_interno.notif_quando(new.id);
  motivo := nullif(btrim(coalesce(new.motivo, '')), '');
  for j in select distinct socio_id from public.reserva_jogadores
            where reserva_id = new.id and socio_id is not null loop
    if pelo_titular then
      if j.socio_id <> new.titular_id then
        perform ltc_interno.notif_enfileirar(j.socio_id, 'Jogo cancelado',
          ltc_interno.notif_nome(new.titular_id) || ' cancelou o jogo: ' || quando || '.',
          '/#agenda', 'cancelada-' || new.id || '-' || j.socio_id);
      end if;
    else
      perform ltc_interno.notif_enfileirar(j.socio_id, 'Reserva cancelada pela administração',
        quando || coalesce(' — ' || motivo, '') || '.',
        '/#agenda', 'cancelada-' || new.id || '-' || j.socio_id);
    end if;
  end loop;
  -- check-in deixa de fazer sentido
  update public.notificacoes set status = 'descartada'
   where status = 'pendente' and chave like 'ci-%-' || new.id;
  return new;
end $$;
drop trigger if exists ltc_notif_cancelada on public.reservas;
create trigger ltc_notif_cancelada after update of status on public.reservas
  for each row execute function ltc_interno.notif_reserva_cancelada();

-- ---------- 4. Penalidade e desbloqueio ----------
create or replace function ltc_interno.notif_penalidade() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- bloqueado pela administração (novo bloqueio ou prazo maior)
  if new.bloqueado_ate is not null and new.bloqueado_ate > now()
     and (old.bloqueado_ate is null or old.bloqueado_ate <= now() or new.bloqueado_ate > old.bloqueado_ate) then
    perform ltc_interno.notif_enfileirar(new.id, 'Reservas bloqueadas',
      'A administração bloqueou as suas reservas até ' ||
      to_char(new.bloqueado_ate at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24:MI') ||
      coalesce(' (' || nullif(btrim(new.bloqueio_motivo), '') || ')', '') || '. Dúvidas: secretaria do LTC.',
      '/#agenda', 'bloqueio-' || new.id || '-' || extract(epoch from new.bloqueado_ate)::bigint);
  -- desbloqueado antes do prazo
  elsif old.bloqueado_ate is not null and old.bloqueado_ate > now() and new.bloqueado_ate is null then
    perform ltc_interno.notif_enfileirar(new.id, 'Reservas liberadas',
      'A administração liberou o seu acesso. Você já pode reservar de novo.',
      '/#agenda', 'desbloqueio-' || new.id || '-' || extract(epoch from now())::bigint);
  end if;
  return new;
end $$;
drop trigger if exists ltc_notif_penalidade on public.socios;
create trigger ltc_notif_penalidade after update of bloqueado_ate on public.socios
  for each row execute function ltc_interno.notif_penalidade();

-- ---------- 2. Lembretes de check-in: DESLIGADOS (não há mais check-in) ----------
create or replace function public.gerar_lembretes() returns int
language plpgsql security definer set search_path = public as $$
begin
  update public.notificacoes set status = 'descartada' where status = 'pendente' and chave like 'ci-%';
  return 0;
end $$;

-- ---------- 7. Avisos da administração ----------
create or replace function public.enviar_aviso(p_titulo text, p_texto text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t text := left(btrim(coalesce(p_titulo, '')), 60); x text := left(btrim(coalesce(p_texto, '')), 240);
  lote text := 'aviso-' || extract(epoch from clock_timestamp())::bigint || '-'; s record; n int := 0; a int;
begin
  if not public.is_admin() then raise exception 'Somente a administração envia avisos.'; end if;
  if x = '' then raise exception 'Escreva a mensagem do aviso.'; end if;
  if t = '' then t := 'Aviso do LTC'; end if;
  for s in select so.id, so.user_id from public.socios so
            where so.user_id is not null
              and exists (select 1 from public.push_inscricoes p where p.user_id = so.user_id) loop
    insert into public.notificacoes (user_id, titulo, corpo, url, chave)
    values (s.user_id, t, x, '/#agenda', lote || s.id) on conflict (chave) do nothing;
    n := n + 1;
  end loop;
  select count(*) into a from public.push_inscricoes;
  return jsonb_build_object('socios', n, 'aparelhos', a);
end $$;

-- ---------- Aparelho: inscrever, remover, testar ----------
create or replace function public.push_registrar(p_endpoint text, p_p256dh text, p_auth text, p_aparelho text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Entre com sua conta para ativar as notificações.'; end if;
  insert into public.push_inscricoes (user_id, endpoint, p256dh, auth, aparelho)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_aparelho, 120))
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh,
    auth = excluded.auth, aparelho = excluded.aparelho, criado_em = now();
end $$;

create or replace function public.push_remover(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from public.push_inscricoes where endpoint = p_endpoint and user_id = auth.uid() $$;

create or replace function public.notificacao_teste() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Entre com sua conta.'; end if;
  insert into public.notificacoes (user_id, titulo, corpo, url, chave)
  values (auth.uid(), 'Notificações ativadas',
          'Você vai receber neste aparelho os avisos da Reserva de Quadras de Tênis do LTC.', '/#minhas',
          'teste-' || auth.uid() || '-' || extract(epoch from clock_timestamp())::bigint)
  on conflict (chave) do nothing;
end $$;

-- ---------- Uso exclusivo do servidor (/api/tick) ----------
-- Pega até p_lim notificações pendentes, já com os aparelhos de cada pessoa.
create or replace function public.push_reivindicar(p_lim int default 200) returns jsonb
language plpgsql security definer set search_path = public as $$
declare ids bigint[]; saida jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Somente o servidor.'; end if;
  -- quem não tem aparelho: marca e segue
  update public.notificacoes n set status = 'sem_aparelho'
   where n.status = 'pendente'
     and not exists (select 1 from public.push_inscricoes p where p.user_id = n.user_id);
  -- notificações antigas demais (servidor fora do ar) não são enviadas
  update public.notificacoes set status = 'descartada'
   where status = 'pendente' and criada_em < now() - interval '6 hours';
  -- "enviando" travado há mais de 10 min volta para a fila
  update public.notificacoes set status = 'pendente'
   where status = 'enviando' and enviada_em < now() - interval '10 minutes' and tentativas < 3;
  with alvo as (
    select id from public.notificacoes where status = 'pendente'
     order by id limit p_lim for update skip locked),
  upd as (
    update public.notificacoes n set status = 'enviando', tentativas = tentativas + 1, enviada_em = now()
      from alvo where n.id = alvo.id
    returning n.id)
  select array_agg(id) into ids from upd;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', n.id, 'titulo', n.titulo, 'corpo', n.corpo, 'url', n.url, 'chave', n.chave,
           'aparelhos', (select jsonb_agg(jsonb_build_object('id', p.id, 'endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth))
                           from public.push_inscricoes p where p.user_id = n.user_id))), '[]'::jsonb)
    into saida
    from public.notificacoes n where n.id = any(coalesce(ids, '{}'));
  return saida;
end $$;

create or replace function public.push_concluir(p_ok bigint[], p_erro bigint[], p_aparelhos_mortos uuid[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Somente o servidor.'; end if;
  update public.notificacoes set status = 'enviada', enviada_em = now() where id = any(coalesce(p_ok, '{}'));
  update public.notificacoes set status = case when tentativas >= 3 then 'erro' else 'pendente' end
   where id = any(coalesce(p_erro, '{}'));
  delete from public.push_inscricoes where id = any(coalesce(p_aparelhos_mortos, '{}'));
end $$;

create or replace function public.notif_segredo() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Somente o servidor.'; end if;
  return (select jsonb_object_agg(chave, valor) from public.notif_config);
end $$;

create or replace function public.notif_guardar(p_chave text, p_valor text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Somente o servidor.'; end if;
  if p_chave not in ('vapid_public', 'vapid_private') then raise exception 'Chave inválida.'; end if;
  insert into public.notif_config (chave, valor) values (p_chave, p_valor)
  on conflict (chave) do nothing;
end $$;

-- funções internas: o site não chama
revoke execute on function public.gerar_lembretes(),
  public.push_reivindicar(int), public.push_concluir(bigint[], bigint[], uuid[]),
  public.notif_segredo(), public.notif_guardar(text, text)
  from public, anon, authenticated;
grant execute on function public.enviar_aviso(text, text), public.push_registrar(text, text, text, text),
  public.push_remover(text), public.notificacao_teste() to authenticated;
grant execute on all functions in schema public to service_role;

-- ---------- Agendador: chama o site a cada minuto ----------
do $$
begin
  if exists (select 1 from cron.job where jobname = 'ltc-notificacoes') then
    perform cron.unschedule('ltc-notificacoes');
  end if;
end $$;
select cron.schedule('ltc-notificacoes', '* * * * *', $cron$
  select net.http_post(
    url := (select valor from public.notif_config where chave = 'url_tick'),
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json',
                 'x-cron-secret', (select valor from public.notif_config where chave = 'cron_secret')),
    timeout_milliseconds := 20000)
$cron$);

-- Limpeza: guarda só 30 dias de histórico de notificações (todo dia às 4h de Brasília)
do $$
begin
  if exists (select 1 from cron.job where jobname = 'ltc-notificacoes-limpeza') then
    perform cron.unschedule('ltc-notificacoes-limpeza');
  end if;
end $$;
select cron.schedule('ltc-notificacoes-limpeza', '0 7 * * *', $cron$
  delete from public.notificacoes where criada_em < now() - interval '30 days';
  delete from cron.job_run_details where end_time < now() - interval '3 days';
$cron$);
