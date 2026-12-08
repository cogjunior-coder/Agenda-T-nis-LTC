-- =====================================================================
--  Reserva de Quadras LTC — banco de dados (Supabase)
--  Rode este arquivo INTEIRO uma única vez, no SQL Editor do Supabase.
--  Ele cria as tabelas, as regras de segurança (RLS) e as funções que
--  aplicam as regras do clube (janela de 8h, sem reservas em sequência,
--  check-in, penalidade, cancelamento tardio, bloqueios...).
--  Todas as horas seguem o fuso de Porto Alegre (America/Sao_Paulo).
-- =====================================================================

-- ---------- Tabelas ----------

create table if not exists public.configuracoes (
  id                 int primary key default 1 check (id = 1),
  hora_liberacao     int  not null default 8,    -- agenda de amanhã abre às 8h
  limite_dia         int  not null default 1,    -- reservas em aberto por sócio no mesmo dia
  checkin_antes_min  int  not null default 120,  -- check-in abre 2h antes do início
  checkin_prazo_min  int  not null default 60,   -- e fecha 1h depois do fim
  bloqueio_dias      int  not null default 7,    -- bloqueio por falta de check-in
  cancel_antes_min   int  not null default 60,   -- cancelar até 1h antes (depois é tardio)
  abertura           time not null default '06:00',
  fechamento         time not null default '23:00',
  duracao_min        int  not null default 90
);
insert into public.configuracoes (id) values (1) on conflict do nothing;

create table if not exists public.quadras (
  id          text primary key,
  nome        text not null,
  tipo        text not null check (tipo in ('Descoberta','Coberta')),
  referencia  time not null,   -- um horário da grade; o resto vai de 1h30 em 1h30
  ordem       int  not null
);
insert into public.quadras (id, nome, tipo, referencia, ordem) values
  ('Q1','Quadra 1','Descoberta','08:30',1),
  ('Q2','Quadra 2','Descoberta','09:00',2),
  ('Q3','Quadra 3','Coberta','09:30',3)
on conflict (id) do nothing;

-- Confere os dígitos verificadores do CPF (só números, 11 dígitos)
create or replace function public.cpf_valido(c text) returns boolean
language plpgsql immutable as $$
declare soma int; dv int; k int;
begin
  if c is null or c !~ '^[0-9]{11}$' or c ~ '^([0-9])\1{10}$' then return false; end if;
  soma := 0;
  for k in 1..9 loop soma := soma + substr(c, k, 1)::int * (11 - k); end loop;
  dv := (soma * 10) % 11; if dv = 10 then dv := 0; end if;
  if dv <> substr(c, 10, 1)::int then return false; end if;
  soma := 0;
  for k in 1..10 loop soma := soma + substr(c, k, 1)::int * (12 - k); end loop;
  dv := (soma * 10) % 11; if dv = 10 then dv := 0; end if;
  return dv = substr(c, 11, 1)::int;
end $$;

create table if not exists public.socios (
  id                uuid primary key default gen_random_uuid(),
  nome              text not null,
  cpf               text not null unique,   -- só números, 11 dígitos
  email             text not null unique check (email = lower(email)),
  perfil            text not null default 'socio' check (perfil in ('socio','professor','admin')),
  adimplente        boolean not null default true,
  user_id           uuid unique references auth.users(id) on delete set null,
  bloqueado_ate     timestamptz,
  bloqueio_reserva  uuid,
  criado_em         timestamptz not null default now()
);

-- CPF sempre guardado só com números (aceita digitar 123.456.789-09) e e-mail em minúsculas
create or replace function public.normalizar_socio() returns trigger
language plpgsql as $$
begin
  new.cpf   := regexp_replace(coalesce(new.cpf, ''), '[^0-9]', '', 'g');
  new.email := lower(btrim(new.email));
  return new;
end $$;

-- Quem rodou a versão anterior (com matrícula) é convertido para CPF aqui.
-- Registros antigos com matrícula continuam lá: corrija com
--   update public.socios set cpf = '12345678909' where email = 'fulano@exemplo.com';
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'socios' and column_name = 'matricula') then
    alter table public.socios rename column matricula to cpf;
  end if;
  if exists (select 1 from pg_constraint where conname = 'socios_matricula_key') then
    alter table public.socios rename constraint socios_matricula_key to socios_cpf_key;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'socios_cpf_valido') then
    alter table public.socios add constraint socios_cpf_valido check (public.cpf_valido(cpf)) not valid;
  end if;
end $$;
drop trigger if exists ltc_normalizar_socio on public.socios;
create trigger ltc_normalizar_socio before insert or update on public.socios
  for each row execute function public.normalizar_socio();

create table if not exists public.reservas (
  id                   uuid primary key default gen_random_uuid(),
  data                 date not null,
  quadra_id            text not null references public.quadras(id),
  hora_inicio          time not null,
  tipo                 text not null check (tipo in ('Simples','Duplas')),
  titular_id           uuid not null references public.socios(id) on delete restrict,
  status               text not null default 'ativa' check (status in ('ativa','cancelada')),
  motivo               text,
  checkin_em           timestamptz,
  nao_utilizada        boolean not null default false,
  cancelamento_tardio  boolean not null default false,
  criado_em            timestamptz not null default now(),
  cancelado_em         timestamptz,
  cancelado_por        uuid
);
-- um horário só pode ter UMA reserva ativa (protege contra cliques simultâneos)
create unique index if not exists reservas_slot_unico
  on public.reservas (data, quadra_id, hora_inicio) where status = 'ativa';
create index if not exists reservas_data_idx on public.reservas (data);

create table if not exists public.reserva_jogadores (
  reserva_id       uuid not null references public.reservas(id) on delete cascade,
  posicao          smallint not null check (posicao between 1 and 4),
  socio_id         uuid references public.socios(id) on delete restrict,
  convidado_nome   text,
  convidado_tel    text,
  primary key (reserva_id, posicao),
  check ((socio_id is not null) <> (convidado_nome is not null))
);
create index if not exists reserva_jogadores_socio_idx on public.reserva_jogadores (socio_id);

create table if not exists public.bloqueios (
  id               uuid primary key default gen_random_uuid(),
  tipo             text not null,   -- fixa = horário fixo de sócio · aula · manut · clima
  professor_id     uuid references public.socios(id) on delete set null,
  socio_id         uuid references public.socios(id) on delete cascade,  -- titular do horário fixo
  quadras          text[] not null,
  data             date,            -- bloqueio de um dia
  dias_semana      int[],           -- ou recorrente: 0=dom ... 6=sáb
  vigencia_inicio  date,
  vigencia_fim     date,
  hora_inicio      time not null,
  hora_fim         time not null,
  motivo           text,
  excecoes         date[] not null default '{}',  -- datas liberadas de uma série
  criado_por       uuid,
  criado_em        timestamptz not null default now(),
  check (hora_fim > hora_inicio),
  check ((data is not null) <> (dias_semana is not null))
);

-- Horários fixos (sócios com vaga garantida) — também converte bancos da versão anterior
alter table public.bloqueios add column if not exists socio_id uuid references public.socios(id) on delete cascade;
alter table public.bloqueios drop constraint if exists bloqueios_tipo_check;
alter table public.bloqueios add constraint bloqueios_tipo_check check (tipo in ('fixa','aula','manut','clima'));
alter table public.bloqueios drop constraint if exists bloqueios_fixa_check;
alter table public.bloqueios add constraint bloqueios_fixa_check
  check (tipo <> 'fixa' or (socio_id is not null and dias_semana is not null and array_length(quadras, 1) = 1));

create table if not exists public.desbloqueios (
  id          uuid primary key default gen_random_uuid(),
  socio_id    uuid not null references public.socios(id) on delete cascade,
  reserva_id  uuid,
  motivo      text not null,
  por         uuid,
  em          timestamptz not null default now()
);

-- ---------- Funções auxiliares ----------

create or replace function public.agora_local() returns timestamp
language sql stable as $$ select (now() at time zone 'America/Sao_Paulo') $$;

create or replace function public.minutos(t time) returns int
language sql immutable as $$ select (extract(epoch from t) / 60)::int $$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.socios where user_id = auth.uid() and perfil = 'admin')
$$;

create or replace function public.bloqueio_cobre(b public.bloqueios, d date) returns boolean
language sql stable as $$
  select not (d = any (b.excecoes)) and case
    when b.data is not null then b.data = d
    else extract(dow from d)::int = any (b.dias_semana)
         and (b.vigencia_inicio is null or d >= b.vigencia_inicio)
         and (b.vigencia_fim is null or d <= b.vigencia_fim)
  end
$$;

-- ---------- Cadastro: só quem está no pré-cadastro cria conta ----------

-- Usada pela tela "Criar conta" antes de chamar o cadastro do Supabase
drop function if exists public.checar_pre_cadastro(text, text);
create or replace function public.checar_pre_cadastro(p_cpf text, p_email text) returns text
language plpgsql stable security definer set search_path = public as $$
declare s public.socios;
begin
  -- mesma resposta para "CPF não existe" e "e-mail não confere": ninguém descobre quem é sócio testando CPFs
  select * into s from public.socios
   where cpf = regexp_replace(coalesce(p_cpf, ''), '[^0-9]', '', 'g')
     and email = lower(btrim(coalesce(p_email, '')));
  if s.id is null then
    return 'CPF e e-mail não conferem com o pré-cadastro do clube. Confira os dados ou procure a secretaria do LTC.';
  end if;
  if s.user_id is not null then return 'Este cadastro já tem conta. Use "Entrar".'; end if;
  return 'ok';
end $$;

-- Gatilho: todo usuário novo do Supabase precisa bater com um pré-cadastro (CPF + e-mail)
create or replace function public.vincular_socio() returns trigger
language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  update public.socios set user_id = new.id
   where email = lower(new.email)
     and cpf = regexp_replace(coalesce(new.raw_user_meta_data ->> 'cpf', ''), '[^0-9]', '', 'g')
     and user_id is null
  returning id into sid;
  if sid is null then
    raise exception 'Cadastro não autorizado: CPF e e-mail precisam constar no pré-cadastro do clube.';
  end if;
  return new;
end $$;

drop trigger if exists ltc_vincular_socio on auth.users;
create trigger ltc_vincular_socio after insert on auth.users
  for each row execute function public.vincular_socio();

-- Nomes para a agenda e para a escolha de parceiros (só para quem está logado)
-- (sem CPF nem e-mail: esses dados só o próprio sócio e a administração veem)
drop function if exists public.nomes_socios();
create or replace function public.nomes_socios()
returns table (id uuid, nome text, perfil text, apto boolean)
language sql stable security definer set search_path = public as $$
  select s.id, s.nome, s.perfil,
         (s.user_id is not null and s.adimplente and s.perfil <> 'professor') as apto
    from public.socios s
   where auth.uid() is not null
   order by s.nome
$$;

-- ---------- Penalidade por falta de check-in ----------

create or replace function public.aplicar_penalidades() returns int
language plpgsql security definer set search_path = public as $$
declare c public.configuracoes; r record; prazo timestamp; ate timestamptz; n int := 0;
begin
  select * into c from public.configuracoes where id = 1;
  for r in
    select * from public.reservas
     where status = 'ativa' and checkin_em is null and not nao_utilizada
       and data + hora_inicio + make_interval(mins => c.duracao_min + c.checkin_prazo_min) < public.agora_local()
     for update
  loop
    prazo := r.data + r.hora_inicio + make_interval(mins => c.duracao_min + c.checkin_prazo_min);
    ate := (prazo + make_interval(days => c.bloqueio_dias)) at time zone 'America/Sao_Paulo';
    update public.reservas set nao_utilizada = true where id = r.id;
    update public.socios set bloqueado_ate = ate, bloqueio_reserva = r.id
     where id = r.titular_id and (bloqueado_ate is null or bloqueado_ate < ate);
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------- Reservar ----------
-- p_jogadores: lista com os OUTROS jogadores (1 em simples, 3 em duplas):
--   [{"socio_id":"..."}]  ou  [{"nome":"Fulano de Tal","tel":"(51) 9..."}]
-- O titular é SEMPRE quem está logado.
create or replace function public.criar_reserva(p_data date, p_quadra text, p_hora time, p_tipo text, p_jogadores jsonb)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  c public.configuracoes; q public.quadras; eu public.socios; s public.socios;
  agora timestamp := public.agora_local(); hoje date := (public.agora_local())::date;
  hm int; ref int; ab int; fe int; admin boolean;
  j jsonb; pos int; ids uuid[]; nomes text[] := '{}'; nome text; nova uuid; abertas int;
begin
  perform public.aplicar_penalidades();
  select * into c from public.configuracoes where id = 1;
  select * into eu from public.socios where user_id = auth.uid();
  if eu.id is null then raise exception 'Entre com sua conta para reservar.'; end if;
  admin := eu.perfil = 'admin';
  if eu.perfil = 'professor' then raise exception 'Professores usam os horários de aula definidos pela administração.'; end if;
  if not eu.adimplente then raise exception 'Sua situação no clube está como inadimplente: as reservas ficam bloqueadas até a regularização na secretaria.'; end if;
  if eu.bloqueado_ate is not null and eu.bloqueado_ate > now() then
    raise exception 'Você está bloqueado para novas reservas até % por falta de check-in.',
      to_char(eu.bloqueado_ate at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24:MI');
  end if;

  select * into q from public.quadras where id = p_quadra;
  if q.id is null then raise exception 'Quadra inválida.'; end if;
  if p_tipo not in ('Simples','Duplas') then raise exception 'Tipo de jogo inválido.'; end if;

  -- o horário precisa ser um horário da grade daquela quadra
  hm := public.minutos(p_hora); ref := public.minutos(q.referencia);
  ab := public.minutos(c.abertura); fe := public.minutos(c.fechamento);
  if (hm - ref) % c.duracao_min <> 0 or hm < ab or hm + c.duracao_min > fe then
    raise exception 'Horário fora da grade desta quadra.';
  end if;
  if p_data + p_hora + make_interval(mins => c.duracao_min) <= agora then
    raise exception 'Esse horário já terminou.';
  end if;

  -- janela de marcação: hoje, ou amanhã a partir das 8h (o admin pode marcar outras datas)
  if not admin then
    if p_data = hoje then null;
    elsif p_data = hoje + 1 then
      if extract(hour from agora) < c.hora_liberacao then
        raise exception 'A agenda de amanhã abre hoje às %h.', c.hora_liberacao;
      end if;
    else raise exception 'Só é possível reservar para hoje e para amanhã.';
    end if;
  end if;

  -- bloqueios (aula, manutenção, clima)
  if exists (select 1 from public.bloqueios b
              where p_quadra = any (b.quadras) and public.bloqueio_cobre(b, p_data)
                and public.minutos(b.hora_inicio) < hm + c.duracao_min
                and public.minutos(b.hora_fim) > hm) then
    raise exception 'Esse horário está ocupado por horário fixo, aula, manutenção ou clima.';
  end if;

  -- jogadores
  if jsonb_typeof(p_jogadores) <> 'array'
     or jsonb_array_length(p_jogadores) <> (case when p_tipo = 'Simples' then 1 else 3 end) then
    raise exception 'Escolha todos os jogadores.';
  end if;
  ids := array[eu.id];
  for j in select value from jsonb_array_elements(p_jogadores) loop
    if j ? 'socio_id' then
      if (j ->> 'socio_id')::uuid = any (ids) then raise exception 'Um mesmo jogador foi escolhido duas vezes.'; end if;
      ids := ids || (j ->> 'socio_id')::uuid;
    else
      nome := btrim(regexp_replace(coalesce(j ->> 'nome', ''), '\s+', ' ', 'g'));
      if coalesce(array_length(string_to_array(nome, ' '), 1), 0) < 2 then
        raise exception 'Informe nome e sobrenome de cada convidado.';
      end if;
      if lower(nome) = any (nomes) then raise exception 'Um mesmo jogador foi escolhido duas vezes.'; end if;
      nomes := nomes || lower(nome);
    end if;
  end loop;
  if (select count(*) from public.socios where id = any (ids)) <> array_length(ids, 1) then
    raise exception 'Jogador não encontrado no cadastro.';
  end if;
  for s in select * from public.socios where id = any (ids) and id <> eu.id loop
    if s.user_id is null or not s.adimplente or s.perfil = 'professor' then
      raise exception '% não pode ser escolhido: precisa ter conta ativa e estar adimplente.', s.nome;
    end if;
  end loop;

  -- sem reservas em sequência: cada sócio só pode ter 1 jogo em aberto no dia
  for s in select * from public.socios where id = any (ids) order by id loop
    perform pg_advisory_xact_lock(hashtext(s.id::text || p_data::text));
    select count(*) into abertas
      from public.reservas r join public.reserva_jogadores rj on rj.reserva_id = r.id
     where rj.socio_id = s.id and r.status = 'ativa' and r.data = p_data
       and r.data + r.hora_inicio + make_interval(mins => c.duracao_min) > agora;
    -- o horário fixo do sócio também conta como jogo em aberto no dia
    abertas := abertas + (select count(*) from public.bloqueios b
                           where b.tipo = 'fixa' and b.socio_id = s.id and public.bloqueio_cobre(b, p_data)
                             and p_data + b.hora_fim > agora);
    if abertas >= c.limite_dia then
      raise exception '% já tem reserva em aberto neste dia. Só é possível marcar outro horário depois que o jogo terminar.', s.nome;
    end if;
  end loop;

  insert into public.reservas (data, quadra_id, hora_inicio, tipo, titular_id)
  values (p_data, p_quadra, p_hora, p_tipo, eu.id) returning id into nova;

  insert into public.reserva_jogadores (reserva_id, posicao, socio_id) values (nova, 1, eu.id);
  pos := 1;
  for j in select value from jsonb_array_elements(p_jogadores) loop
    pos := pos + 1;
    if j ? 'socio_id' then
      insert into public.reserva_jogadores (reserva_id, posicao, socio_id) values (nova, pos, (j ->> 'socio_id')::uuid);
    else
      insert into public.reserva_jogadores (reserva_id, posicao, convidado_nome, convidado_tel)
      values (nova, pos, btrim(regexp_replace(j ->> 'nome', '\s+', ' ', 'g')), nullif(btrim(coalesce(j ->> 'tel', '')), ''));
    end if;
  end loop;
  return nova;
exception
  when unique_violation then raise exception 'Esse horário acabou de ser ocupado. Escolha outro.';
end $$;

-- ---------- Cancelar (só o titular ou a administração) ----------
create or replace function public.cancelar_reserva(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.configuracoes; r public.reservas; eu public.socios; ini timestamp; tardio boolean; admin boolean;
begin
  select * into c from public.configuracoes where id = 1;
  select * into eu from public.socios where user_id = auth.uid();
  select * into r from public.reservas where id = p_id for update;
  if r.id is null or r.status <> 'ativa' then raise exception 'Reserva não encontrada ou já cancelada.'; end if;
  admin := coalesce(eu.perfil = 'admin', false);
  if not (admin or r.titular_id = eu.id) then
    raise exception 'Somente o titular ou a administração pode cancelar esta reserva.';
  end if;
  ini := r.data + r.hora_inicio;
  if public.agora_local() >= ini then raise exception 'O jogo já começou: não é mais possível cancelar.'; end if;
  tardio := r.titular_id = eu.id and public.agora_local() > ini - make_interval(mins => c.cancel_antes_min);
  update public.reservas
     set status = 'cancelada', cancelado_em = now(), cancelado_por = eu.id, cancelamento_tardio = tardio,
         motivo = case
           when r.titular_id <> eu.id then 'Cancelada pela administração'
           when tardio then 'Cancelada pelo titular com menos de ' ||
                case when c.cancel_antes_min % 60 = 0 then (c.cancel_antes_min / 60)::text || 'h' else c.cancel_antes_min::text || ' min' end ||
                ' de antecedência (tardio)'
           else 'Cancelada pelo titular' end
   where id = p_id;
  return jsonb_build_object('tardio', tardio);
end $$;

-- ---------- Check-in (só o titular, dentro da janela) ----------
create or replace function public.fazer_checkin(p_id uuid) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare c public.configuracoes; r public.reservas; eu public.socios; ini timestamp; agora timestamp := public.agora_local();
begin
  select * into c from public.configuracoes where id = 1;
  select * into eu from public.socios where user_id = auth.uid();
  select * into r from public.reservas where id = p_id for update;
  if r.id is null or r.status <> 'ativa' then raise exception 'Reserva não encontrada.'; end if;
  if r.titular_id <> eu.id then raise exception 'Só o titular da reserva faz o check-in.'; end if;
  if r.checkin_em is not null then return r.checkin_em; end if;
  ini := r.data + r.hora_inicio;
  if agora < ini - make_interval(mins => c.checkin_antes_min) then raise exception 'O check-in ainda não abriu.'; end if;
  if agora > ini + make_interval(mins => c.duracao_min + c.checkin_prazo_min) then raise exception 'O prazo do check-in já terminou.'; end if;
  update public.reservas set checkin_em = now() where id = p_id;
  return now();
end $$;

-- ---------- Bloqueios (administração) ----------
-- Primeiro chame com p_confirmar = false: se houver reservas atingidas, nada é gravado
-- e a lista volta para a tela. Chamando de novo com true, o bloqueio é criado e elas são canceladas.
create or replace function public.criar_bloqueio(p jsonb, p_confirmar boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b public.bloqueios; o public.bloqueios; c public.configuracoes; tit public.socios; qd public.quadras; lista jsonb; n int; rotulo text;
begin
  if not public.is_admin() then raise exception 'Apenas a administração cria bloqueios.'; end if;
  select * into c from public.configuracoes where id = 1;
  insert into public.bloqueios (tipo, professor_id, socio_id, quadras, data, dias_semana, vigencia_inicio, vigencia_fim,
                                hora_inicio, hora_fim, motivo, criado_por)
  values (p ->> 'tipo', nullif(p ->> 'professor_id', '')::uuid, nullif(p ->> 'socio_id', '')::uuid,
          array(select jsonb_array_elements_text(p -> 'quadras')),
          nullif(p ->> 'data', '')::date,
          case when p ? 'dias_semana' and jsonb_typeof(p -> 'dias_semana') = 'array'
               then array(select jsonb_array_elements_text(p -> 'dias_semana'))::int[] end,
          nullif(p ->> 'vigencia_inicio', '')::date, nullif(p ->> 'vigencia_fim', '')::date,
          (p ->> 'hora_inicio')::time, (p ->> 'hora_fim')::time, nullif(btrim(coalesce(p ->> 'motivo', '')), ''),
          (select id from public.socios where user_id = auth.uid()))
  returning * into b;

  if b.tipo = 'fixa' then
    select * into tit from public.socios where id = b.socio_id;
    if tit.id is null or tit.perfil = 'professor' then raise exception 'Escolha o sócio titular do horário fixo.'; end if;
    select * into qd from public.quadras where id = b.quadras[1];
    -- começa num horário da grade e ocupa 1 ou mais horários seguidos (1h30, 3h, 4h30...)
    if (public.minutos(b.hora_inicio) - public.minutos(qd.referencia)) % c.duracao_min <> 0
       or (public.minutos(b.hora_fim) - public.minutos(b.hora_inicio)) % c.duracao_min <> 0
       or b.hora_inicio < c.abertura or b.hora_fim > c.fechamento then
      raise exception 'O horário fixo precisa seguir a grade da % (início e fim em horários da grade).', qd.nome;
    end if;
  end if;

  -- não deixa sobrepor dois horários fixos/aulas recorrentes na mesma quadra
  if b.tipo in ('fixa','aula') and b.dias_semana is not null then
    select * into o from public.bloqueios x
     where x.id <> b.id and x.tipo in ('fixa','aula') and x.dias_semana is not null
       and x.quadras && b.quadras and x.dias_semana && b.dias_semana
       and x.hora_inicio < b.hora_fim and x.hora_fim > b.hora_inicio
       and (x.vigencia_fim is null or b.vigencia_inicio is null or x.vigencia_fim >= b.vigencia_inicio)
       and (b.vigencia_fim is null or x.vigencia_inicio is null or b.vigencia_fim >= x.vigencia_inicio)
     limit 1;
    if o.id is not null then
      raise exception 'Já existe % nesse dia e horário (%–%). Remova ou ajuste o existente antes.',
        case o.tipo when 'fixa' then 'um horário fixo de ' || coalesce((select nome from public.socios where id = o.socio_id), 'sócio')
                    else 'aula' end,
        to_char(o.hora_inicio, 'HH24:MI'), to_char(o.hora_fim, 'HH24:MI');
    end if;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'data', r.data, 'quadra', r.quadra_id,
           'hora', to_char(r.hora_inicio, 'HH24:MI'), 'titular', s.nome) order by r.data, r.hora_inicio), '[]'::jsonb),
         count(*)
    into lista, n
    from public.reservas r join public.socios s on s.id = r.titular_id
   where r.status = 'ativa' and r.quadra_id = any (b.quadras)
     and r.data + r.hora_inicio > public.agora_local()
     and public.bloqueio_cobre(b, r.data)
     and public.minutos(b.hora_inicio) < public.minutos(r.hora_inicio) + c.duracao_min
     and public.minutos(b.hora_fim) > public.minutos(r.hora_inicio);

  if n > 0 and not p_confirmar then
    delete from public.bloqueios where id = b.id;
    return jsonb_build_object('pendente', true, 'conflitos', lista);
  end if;

  rotulo := case b.tipo when 'fixa' then 'Horário fixo' when 'aula' then 'Aula' when 'manut' then 'Manutenção' else 'Chuva / clima' end;
  update public.reservas set status = 'cancelada', cancelado_em = now(),
         cancelado_por = b.criado_por,
         motivo = 'Cancelada por bloqueio: ' || rotulo || coalesce(' (' || case when b.tipo in ('manut','clima') then b.motivo end || ')', '')
   where id in (select (x ->> 'id')::uuid from jsonb_array_elements(lista) x);
  return jsonb_build_object('pendente', false, 'id', b.id, 'cancelados', n);
end $$;

create or replace function public.liberar_data_bloqueio(p_id uuid, p_data date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Apenas a administração.'; end if;
  update public.bloqueios set excecoes = array_append(excecoes, p_data) where id = p_id;
end $$;

-- ---------- Desbloqueio antecipado (administração, com comprovação) ----------
create or replace function public.desbloquear_socio(p_socio uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare s public.socios;
begin
  if not public.is_admin() then raise exception 'Apenas a administração desbloqueia.'; end if;
  if length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Descreva a comprovação apresentada.'; end if;
  select * into s from public.socios where id = p_socio;
  insert into public.desbloqueios (socio_id, reserva_id, motivo, por)
  values (p_socio, s.bloqueio_reserva, btrim(p_motivo), (select id from public.socios where user_id = auth.uid()));
  update public.socios set bloqueado_ate = null where id = p_socio;
end $$;

-- ---------- Segurança (RLS) ----------
alter table public.configuracoes     enable row level security;
alter table public.quadras           enable row level security;
alter table public.socios            enable row level security;
alter table public.reservas          enable row level security;
alter table public.reserva_jogadores enable row level security;
alter table public.bloqueios         enable row level security;
alter table public.desbloqueios      enable row level security;

drop policy if exists "config leitura" on public.configuracoes;
create policy "config leitura" on public.configuracoes for select using (true);
drop policy if exists "config admin" on public.configuracoes;
create policy "config admin" on public.configuracoes for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists "quadras leitura" on public.quadras;
create policy "quadras leitura" on public.quadras for select using (true);
drop policy if exists "quadras admin" on public.quadras;
create policy "quadras admin" on public.quadras for update using (public.is_admin()) with check (public.is_admin());

-- cada sócio vê só o próprio cadastro; a administração vê e edita todos
drop policy if exists "socios leitura" on public.socios;
create policy "socios leitura" on public.socios for select using (user_id = auth.uid() or public.is_admin());
drop policy if exists "socios admin insere" on public.socios;
create policy "socios admin insere" on public.socios for insert with check (public.is_admin());
drop policy if exists "socios admin altera" on public.socios;
create policy "socios admin altera" on public.socios for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists "socios admin exclui" on public.socios;
create policy "socios admin exclui" on public.socios for delete using (public.is_admin());

-- a agenda (ocupação) é pública; os nomes dos jogadores só para quem está logado
drop policy if exists "reservas leitura" on public.reservas;
create policy "reservas leitura" on public.reservas for select using (true);
drop policy if exists "jogadores leitura" on public.reserva_jogadores;
create policy "jogadores leitura" on public.reserva_jogadores for select to authenticated using (true);

drop policy if exists "bloqueios leitura" on public.bloqueios;
create policy "bloqueios leitura" on public.bloqueios for select using (true);
drop policy if exists "bloqueios admin exclui" on public.bloqueios;
create policy "bloqueios admin exclui" on public.bloqueios for delete using (public.is_admin());

drop policy if exists "desbloqueios admin" on public.desbloqueios;
create policy "desbloqueios admin" on public.desbloqueios for select using (public.is_admin());

-- reservas só são criadas, canceladas e confirmadas pelas funções acima
-- ---------- Permissões de acesso pelo site ----------
-- Projetos novos do Supabase não liberam as tabelas automaticamente: liberamos aqui
-- só o necessário. As regras (RLS) acima continuam decidindo quem vê e altera o quê.
grant usage on schema public to anon, authenticated;
grant select on public.configuracoes, public.quadras, public.reservas, public.bloqueios to anon, authenticated;
grant select on public.reserva_jogadores to anon, authenticated;  -- visitante recebe 0 linhas (RLS): não vê nomes
grant update on public.configuracoes, public.quadras to authenticated;
grant select, insert, update, delete on public.socios to authenticated;
grant delete on public.bloqueios to authenticated;
grant select on public.desbloqueios to authenticated;
grant execute on all functions in schema public to anon, authenticated;

revoke insert, update, delete on public.reservas, public.reserva_jogadores from anon, authenticated;
revoke insert, update on public.bloqueios from anon, authenticated;
revoke all on public.desbloqueios from anon;

-- ---------- Atualização ao vivo da agenda ----------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.reservas, public.bloqueios;
    exception when duplicate_object then null;
    end;
  end if;
end $$;

-- =====================================================================
--  DEPOIS de rodar este arquivo, cadastre você como administrador
--  (troque nome, CPF e e-mail pelos seus; CPF só com números) e rode só estas linhas:
--
--  insert into public.socios (nome, cpf, email, perfil)
--  values ('Seu Nome', '12345678909', 'seu-email@exemplo.com', 'admin');
--
--  Depois crie a sua conta pelo próprio site, em Entrar → Criar conta,
--  com esse mesmo CPF e esse mesmo e-mail.
-- =====================================================================
