-- =====================================================================
--  Reserva de Quadras de Tênis LTC — banco de dados (Supabase)
--  Rode este arquivo INTEIRO uma única vez, no SQL Editor do Supabase.
--  Ele cria as tabelas, as regras de segurança (RLS) e as funções que
--  aplicam as regras do clube (janela de 8h, sem reservas em sequência,
--  check-in, penalidade, cancelamento tardio, bloqueios...).
--  Todas as horas seguem o fuso de Porto Alegre (America/Sao_Paulo).
-- =====================================================================

-- ---------- Tabelas ----------

create table if not exists public.configuracoes (
  id                 int primary key default 1 check (id = 1),
  hora_liberacao     int  not null default 8,    -- cada dia abre às 8h do dia anterior (sáb, dom e seg: na sexta)
  limite_dia         int  not null default 1,    -- reservas em aberto por sócio no mesmo dia
  checkin_antes_min  int  not null default 120,  -- check-in abre 2h antes do início
  checkin_prazo_min  int  not null default 60,   -- e fecha 1h depois do fim
  bloqueio_dias      int  not null default 7,    -- bloqueio por falta de check-in
  cancel_antes_min   int  not null default 120,  -- sócio cancela pelo site até 2h antes do jogo; depois, só a secretaria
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
  perfil            text not null default 'socio' check (perfil in ('socio','professor','quadrista','admin')),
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
  -- perfil Quadrista (responsável pela manutenção das quadras)
  alter table public.socios drop constraint if exists socios_perfil_check;
  alter table public.socios add constraint socios_perfil_check check (perfil in ('socio','professor','quadrista','admin'));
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

-- v3: reserva feita pela administração em nome de outro sócio; motivo do bloqueio manual
alter table public.reservas add column if not exists criado_por uuid references public.socios(id) on delete set null;
alter table public.socios   add column if not exists bloqueio_motivo text;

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

-- CPF dos convidados (não sócios). Separado dos nomes porque só a administração pode ler.
create table if not exists public.reserva_convidados (
  reserva_id uuid not null references public.reservas(id) on delete cascade,
  posicao    smallint not null check (posicao between 2 and 4),
  cpf        text not null check (cpf ~ '^\d{11}$'),
  primary key (reserva_id, posicao)
);
create index if not exists reserva_convidados_cpf_idx on public.reserva_convidados (cpf);

create table if not exists public.bloqueios (
  id               uuid primary key default gen_random_uuid(),
  tipo             text not null,   -- fixa = horário fixo de sócios (ex.: grupo "Quinto Set") · aula · evento · manut · clima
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
alter table public.bloqueios add constraint bloqueios_tipo_check check (tipo in ('fixa','aula','evento','manut','clima'));
-- Professor de aula que não tem cadastro no site: o nome fica escrito aqui
alter table public.bloqueios add column if not exists professor_nome text;
alter table public.bloqueios drop constraint if exists bloqueios_fixa_check;
alter table public.bloqueios add constraint bloqueios_fixa_check
  check (tipo <> 'fixa' or (dias_semana is not null and length(btrim(coalesce(motivo, ''))) > 0)) not valid;

create table if not exists public.desbloqueios (
  id          uuid primary key default gen_random_uuid(),
  socio_id    uuid not null references public.socios(id) on delete cascade,
  reserva_id  uuid,
  motivo      text not null,
  por         uuid,
  em          timestamptz not null default now()
);

-- ---------- Funções auxiliares ----------

-- Feriados (cadastrados pela administração). Na véspera do feriado abre o próprio feriado e o dia seguinte:
-- feriado na sexta → a quinta abre sex, sáb, dom e seg; na segunda → a sexta abre sáb, dom, seg e ter;
-- numa quarta → a terça abre qua e qui.
create table if not exists public.feriados (
  data date primary key,
  nome text not null check (length(btrim(nome)) between 1 and 80),
  criado_em timestamptz not null default now()
);

-- Feriados de 2027 do clube (nacionais, Carnaval seg/ter e Porto Alegre/RS). Entram só se 2027 ainda não tiver
-- nenhum feriado cadastrado: depois disso, a lista é da administração (Administração → Regras e grade → Feriados).
insert into public.feriados (data, nome)
select v.data::date, v.nome from (values
  ('2027-01-01','Confraternização Universal'),
  ('2027-02-02','Nossa Senhora dos Navegantes (Porto Alegre)'),
  ('2027-02-08','Carnaval (segunda)'),
  ('2027-02-09','Carnaval (terça)'),
  ('2027-03-26','Paixão de Cristo (Sexta-feira Santa)'),
  ('2027-04-21','Tiradentes'),
  ('2027-05-01','Dia do Trabalho'),
  ('2027-05-27','Corpus Christi (Porto Alegre)'),
  ('2027-09-07','Independência do Brasil'),
  ('2027-09-20','Revolução Farroupilha (RS)'),
  ('2027-10-12','Nossa Senhora Aparecida'),
  ('2027-11-02','Finados'),
  ('2027-11-15','Proclamação da República'),
  ('2027-11-20','Dia da Consciência Negra'),
  ('2027-12-25','Natal')
) as v(data, nome)
where not exists (select 1 from public.feriados f where f.data between '2027-01-01' and '2027-12-31')
on conflict (data) do nothing;

-- Dia em que a agenda de uma data abre: o último dia útil antes dela (útil = não é sábado, domingo nem feriado).
-- Dia comum: o dia anterior. Sábado, domingo e segunda: a sexta. Com feriado, a véspera abre o feriado,
-- o fim de semana junto e o primeiro dia útil depois.
create or replace function public.data_liberacao(p_data date) returns date
language plpgsql stable security definer set search_path = public as $$
declare d date := p_data - 1; i int := 0;
begin
  while (extract(isodow from d) in (6, 7) or exists (select 1 from public.feriados f where f.data = d)) and i < 30 loop
    d := d - 1; i := i + 1;
  end loop;
  return d;
end $$;

create or replace function public.agora_local() returns timestamp
language sql stable as $$ select (now() at time zone 'America/Sao_Paulo') $$;

create or replace function public.minutos(t time) returns int
language sql immutable as $$ select (extract(epoch from t) / 60)::int $$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.socios where user_id = auth.uid() and perfil = 'admin')
$$;

-- Quem pode fechar quadra pela agenda (manutenção ou chuva): administração, professores e quadristas
create or replace function public.pode_bloquear() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.socios where user_id = auth.uid() and perfil in ('admin','professor','quadrista'))
$$;

-- A agenda deste dia já abriu? Hoje sempre; os outros dias às 8h (configurável) do último dia útil antes deles
-- (sábado, domingo e segunda juntos na sexta; com feriado, veja data_liberacao).
create or replace function public.agenda_aberta(p_data date) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare hoje date := (public.agora_local())::date; h int;
begin
  if p_data = hoje then return true; end if;
  if p_data < hoje then return false; end if;
  if public.data_liberacao(p_data) < hoje then return true; end if;
  if public.data_liberacao(p_data) > hoje then return false; end if;
  select hora_liberacao into h from public.configuracoes where id = 1;
  return extract(hour from public.agora_local()) >= coalesce(h, 8);
end $$;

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
         (s.user_id is not null and s.adimplente and s.perfil not in ('professor','quadrista')) as apto
    from public.socios s
   where auth.uid() is not null
   order by s.nome
$$;

-- ---------- Penalidade automática: DESLIGADA ----------
-- Não há mais check-in nem bloqueio automático. O bloqueio de 7 dias agora é feito
-- pela administração (função bloquear_socio). A função continua existindo, sem efeito,
-- para não quebrar quem ainda chama por ela.
-- Chuva: a reserva atingida por um fechamento de chuva fica SUSPENSA (continua ativa).
-- Se a quadra reabrir (bloqueio removido ou liberado na data), ela volta a valer sozinha.
-- Se a quadra continuar fechada na hora do jogo, ela é cancelada aqui. Esta função roda a cada
-- minuto (/api/tick, agendado no Supabase) e também quando alguém abre o site com login.
-- O nome antigo (aplicar_penalidades) foi mantido porque o /api/tick já a chama.
drop function if exists public.aplicar_penalidades();
create or replace function public.aplicar_penalidades() returns int
language plpgsql security definer set search_path = public as $$
declare n int; d int;
begin
  select duracao_min into d from public.configuracoes where id = 1;
  update public.reservas r
     set status = 'cancelada', cancelado_em = now(), cancelado_por = null, cancelamento_tardio = false,
         motivo = 'Cancelada por chuva: a quadra continuou fechada na hora do jogo'
   where r.status = 'ativa'
     and r.data >= public.agora_local()::date - 1
     and r.data + r.hora_inicio <= public.agora_local() + interval '1 minute'
     and exists (select 1 from public.bloqueios b
                  where b.tipo = 'clima' and r.quadra_id = any (b.quadras) and public.bloqueio_cobre(b, r.data)
                    and public.minutos(b.hora_inicio) < public.minutos(r.hora_inicio) + d
                    and public.minutos(b.hora_fim) > public.minutos(r.hora_inicio));
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function public.aplicar_penalidades() to anon, authenticated;

-- Avisa (pelas notificações, se instaladas) os jogadores das reservas que um fechamento de chuva
-- suspende ou libera. p_tipo: 'susp' ou 'reab'. p_data: só esta data (liberação de um dia).
-- p_exceto: ignora as reservas que este outro bloqueio já cobre (usado ao editar um fechamento).
drop function if exists public.avisar_chuva(public.bloqueios, text, date);
create or replace function public.avisar_chuva(b public.bloqueios, p_tipo text, p_data date default null,
                                               p_exceto public.bloqueios default null) returns int
language plpgsql security definer set search_path = public as $$
declare r record; j record; n int := 0; d int; outro boolean;
begin
  select duracao_min into d from public.configuracoes where id = 1;
  for r in select x.id, x.data, x.quadra_id, x.hora_inicio from public.reservas x
            where x.status = 'ativa' and x.quadra_id = any (b.quadras)
              and x.data + x.hora_inicio > public.agora_local()
              and (p_data is null or x.data = p_data)
              and (p_data is not null or public.bloqueio_cobre(b, x.data))
              and public.minutos(b.hora_inicio) < public.minutos(x.hora_inicio) + d
              and public.minutos(b.hora_fim) > public.minutos(x.hora_inicio) loop
    if p_exceto.id is not null and p_exceto.tipo = 'clima' and r.quadra_id = any (p_exceto.quadras)
       and public.bloqueio_cobre(p_exceto, r.data)
       and public.minutos(p_exceto.hora_inicio) < public.minutos(r.hora_inicio) + d
       and public.minutos(p_exceto.hora_fim) > public.minutos(r.hora_inicio) then
      continue;   -- já estava suspensa antes da edição: não repete o aviso
    end if;
    if p_tipo = 'reab' then   -- continua fechada por outro bloqueio de chuva? então não avisa
      select exists (select 1 from public.bloqueios o where o.id <> b.id and o.tipo = 'clima'
                       and r.quadra_id = any (o.quadras) and public.bloqueio_cobre(o, r.data)
                       and public.minutos(o.hora_inicio) < public.minutos(r.hora_inicio) + d
                       and public.minutos(o.hora_fim) > public.minutos(r.hora_inicio)) into outro;
      if outro then continue; end if;
    end if;
    n := n + 1;
    if to_regprocedure('ltc_interno.notif_enfileirar(uuid,text,text,text,text)') is not null then
      for j in select distinct socio_id from public.reserva_jogadores where reserva_id = r.id and socio_id is not null loop
        if p_tipo = 'susp' then
          perform ltc_interno.notif_enfileirar(j.socio_id, 'Quadra fechada por chuva',
            ltc_interno.notif_quando(r.id) || ': sua reserva está suspensa. Se a quadra reabrir, ela volta a valer; se continuar fechada na hora do jogo, será cancelada. Dúvidas: secretaria.',
            '/#minhas', 'susp-' || b.id || '-' || r.id || '-' || j.socio_id);
        else
          perform ltc_interno.notif_enfileirar(j.socio_id, 'Quadra reaberta',
            ltc_interno.notif_quando(r.id) || ': sua reserva voltou a valer. Bom jogo!',
            '/#minhas', 'reab-' || b.id || '-' || r.id || '-' || j.socio_id || '-' || coalesce(p_data::text, ''));
        end if;
      end loop;
    end if;
  end loop;
  return n;
end $$;
revoke execute on function public.avisar_chuva(public.bloqueios, text, date, public.bloqueios) from public, anon, authenticated;

-- Fechamento de chuva removido: avisa que as reservas voltaram a valer
create or replace function public.chuva_removida() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.tipo = 'clima' then perform public.avisar_chuva(old, 'reab'); end if;
  return old;
end $$;
drop trigger if exists ltc_chuva_removida on public.bloqueios;
create trigger ltc_chuva_removida after delete on public.bloqueios
  for each row execute function public.chuva_removida();

-- ---------- Reservar ----------
-- p_jogadores: lista com os OUTROS jogadores (1 em simples, 3 em duplas):
--   [{"socio_id":"..."}]  ou  [{"nome":"Fulano de Tal","cpf":"000.000.000-00","tel":"(51) 9..."}]
-- Convidado precisa de CPF válido. O CPF fica em reserva_convidados, que só a administração lê.
-- O titular é quem está logado. A administração pode informar p_titular para
-- reservar em nome de qualquer sócio (ex.: quem tem dificuldade para marcar).
drop function if exists public.criar_reserva(date, text, time, text, jsonb);
create or replace function public.criar_reserva(p_data date, p_quadra text, p_hora time, p_tipo text, p_jogadores jsonb,
                                                p_titular uuid default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  c public.configuracoes; q public.quadras; eu public.socios; tit public.socios; s public.socios; outro boolean;
  agora timestamp := public.agora_local(); hoje date := (public.agora_local())::date;
  hm int; ref int; ab int; fe int; admin boolean;
  j jsonb; pos int; ids uuid[]; nomes text[] := '{}'; cpfs text[] := '{}'; nome text; gcpf text; nova uuid; abertas int;
begin
  select * into c from public.configuracoes where id = 1;
  select * into eu from public.socios where user_id = auth.uid();
  if eu.id is null then raise exception 'Entre com sua conta para reservar.'; end if;
  admin := eu.perfil = 'admin';
  -- titular: quem está logado, ou (só a administração) outro sócio
  if p_titular is null or p_titular = eu.id then tit := eu; outro := false;
  else
    if not admin then raise exception 'Somente a administração reserva em nome de outro sócio.'; end if;
    select * into tit from public.socios where id = p_titular;
    if tit.id is null then raise exception 'Sócio não encontrado no cadastro.'; end if;
    outro := true;
  end if;
  if tit.perfil = 'professor' then raise exception 'Professores usam os horários de aula definidos pela administração.'; end if;
  if tit.perfil = 'quadrista' then raise exception 'O perfil de quadrista não faz reservas.'; end if;
  if not tit.adimplente then
    raise exception '%', case when outro then tit.nome || ' está como inadimplente: as reservas ficam bloqueadas até a regularização.'
                              else 'Sua situação no clube está como inadimplente: as reservas ficam bloqueadas até a regularização na secretaria.' end;
  end if;
  if tit.bloqueado_ate is not null and tit.bloqueado_ate > now() then
    raise exception '% bloqueado para novas reservas até %.', case when outro then tit.nome || ' está' else 'Você está' end,
      to_char(tit.bloqueado_ate at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24:MI');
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

  -- janela de marcação: hoje; os outros dias abrem às 8h do último dia útil antes deles
  -- (sábado, domingo e segunda juntos na sexta; véspera de feriado abre também os dias seguintes). Vale para todos, inclusive a administração
  -- (marcação antecipada só como bloqueio, na aba Bloqueios).
  begin
    if p_data = hoje then null;
    elsif p_data > hoje and public.data_liberacao(p_data) < hoje then null;
    elsif p_data > hoje and public.data_liberacao(p_data) = hoje then
      if extract(hour from agora) < c.hora_liberacao then
        raise exception 'A agenda de % abre hoje às %h.', to_char(p_data,'DD/MM'), c.hora_liberacao;
      end if;
    else raise exception 'A agenda deste dia ainda não abriu. Ela abre em % às %h.', to_char(public.data_liberacao(p_data), 'DD/MM'), c.hora_liberacao;
    end if;
  end;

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
  ids := array[tit.id];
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
      gcpf := regexp_replace(coalesce(j ->> 'cpf', ''), '\D', '', 'g');
      if gcpf = '' then raise exception 'Informe o CPF do convidado %.', nome; end if;
      if length(gcpf) <> 11 or not public.cpf_valido(gcpf) then
        raise exception 'CPF do convidado % é inválido. Confira os números.', nome;
      end if;
      if gcpf = any (cpfs) then raise exception 'Dois convidados com o mesmo CPF.'; end if;
      if exists (select 1 from public.socios x where x.cpf = gcpf) then
        raise exception 'O CPF informado para % é de um sócio cadastrado: escolha-o na lista de sócios, e não como convidado.', nome;
      end if;
      cpfs := cpfs || gcpf;
    end if;
  end loop;
  if (select count(*) from public.socios where id = any (ids)) <> array_length(ids, 1) then
    raise exception 'Jogador não encontrado no cadastro.';
  end if;
  for s in select * from public.socios where id = any (ids) and id <> tit.id loop
    -- a administração pode incluir sócios que ainda não criaram conta
    if (s.user_id is null and not admin) or not s.adimplente or s.perfil in ('professor','quadrista') then
      raise exception '% não pode ser escolhido: precisa ter conta ativa e estar adimplente.', s.nome;
    end if;
    if s.bloqueado_ate is not null and s.bloqueado_ate > now() then
      raise exception '% está bloqueado para reservas e não pode ser escolhido.', s.nome;
    end if;
  end loop;

  -- sem reservas em sequência: cada sócio só pode ter 1 jogo em aberto no dia
  for s in select * from public.socios where id = any (ids) order by id loop
    perform pg_advisory_xact_lock(hashtext(s.id::text || p_data::text));
    select count(*) into abertas
      from public.reservas r join public.reserva_jogadores rj on rj.reserva_id = r.id
     where rj.socio_id = s.id and r.status = 'ativa' and r.data = p_data
       and r.data + r.hora_inicio + make_interval(mins => c.duracao_min) > agora;
    if abertas >= c.limite_dia then
      raise exception '% já tem reserva em aberto neste dia. Só é possível marcar outro horário depois que o jogo terminar.', s.nome;
    end if;
  end loop;
  -- a mesma regra vale para o convidado, pelo CPF
  foreach gcpf in array cpfs loop
    perform pg_advisory_xact_lock(hashtext('conv' || gcpf || p_data::text));
    select count(*) into abertas
      from public.reservas r join public.reserva_convidados rc on rc.reserva_id = r.id
     where rc.cpf = gcpf and r.status = 'ativa' and r.data = p_data
       and r.data + r.hora_inicio + make_interval(mins => c.duracao_min) > agora;
    if abertas >= c.limite_dia then
      raise exception 'O convidado de CPF %.***.***-% já tem jogo em aberto neste dia. Só é possível marcar outro horário com ele depois que esse jogo terminar.',
        left(gcpf, 3), right(gcpf, 2);
    end if;
  end loop;

  insert into public.reservas (data, quadra_id, hora_inicio, tipo, titular_id, criado_por)
  values (p_data, p_quadra, p_hora, p_tipo, tit.id, eu.id) returning id into nova;

  insert into public.reserva_jogadores (reserva_id, posicao, socio_id) values (nova, 1, tit.id);
  pos := 1;
  for j in select value from jsonb_array_elements(p_jogadores) loop
    pos := pos + 1;
    if j ? 'socio_id' then
      insert into public.reserva_jogadores (reserva_id, posicao, socio_id) values (nova, pos, (j ->> 'socio_id')::uuid);
    else
      insert into public.reserva_jogadores (reserva_id, posicao, convidado_nome, convidado_tel)
      values (nova, pos, btrim(regexp_replace(j ->> 'nome', '\s+', ' ', 'g')), nullif(btrim(coalesce(j ->> 'tel', '')), ''));
      insert into public.reserva_convidados (reserva_id, posicao, cpf)
      values (nova, pos, regexp_replace(j ->> 'cpf', '\D', '', 'g'));
    end if;
  end loop;
  return nova;
exception
  when unique_violation then raise exception 'Esse horário acabou de ser ocupado. Escolha outro.';
end $$;

-- ---------- Cancelar (só o titular ou a administração) ----------
-- prazo de cancelamento do sócio: 2h antes do jogo (o valor antigo, 1h, não era usado)
update public.configuracoes set cancel_antes_min = 120 where id = 1 and cancel_antes_min = 60;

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
  -- o sócio cancela pelo site até 2h antes (configurações: cancel_antes_min); depois, só a secretaria (administração)
  if not admin and public.agora_local() > ini - make_interval(mins => c.cancel_antes_min) then
    raise exception 'O prazo para cancelar pelo site terminou às % (% antes do jogo). Para cancelar, entre em contato com a secretaria do clube.',
      to_char(ini - make_interval(mins => c.cancel_antes_min), 'HH24:MI'),
      case when c.cancel_antes_min % 60 = 0 then (c.cancel_antes_min / 60)::text || 'h' else c.cancel_antes_min::text || ' min' end;
  end if;
  tardio := false;
  update public.reservas
     set status = 'cancelada', cancelado_em = now(), cancelado_por = eu.id, cancelamento_tardio = false,
         motivo = case when r.titular_id <> eu.id then 'Cancelada pela administração' else 'Cancelada pelo titular' end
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
declare b public.bloqueios; o public.bloqueios; c public.configuracoes; lista jsonb; n int; rotulo text;
begin
  if not public.is_admin() then
    -- professores e quadristas: só fechar quadra por manutenção ou chuva, num dia com a agenda aberta
    if not public.pode_bloquear() then raise exception 'Apenas a administração cria bloqueios.'; end if;
    if coalesce(p ->> 'tipo', '') not in ('manut','clima') then
      raise exception 'Pela agenda dá para bloquear só por manutenção ou chuva.';
    end if;
    if nullif(p ->> 'data', '') is null then raise exception 'Escolha o dia do bloqueio.'; end if;
    if not public.agenda_aberta((p ->> 'data')::date) then
      raise exception 'Só dá para bloquear dias com a agenda aberta (hoje e os dias já liberados).';
    end if;
  end if;
  if nullif(p ->> 'data', '') is not null and (p ->> 'data')::date = (public.agora_local())::date
     and (p ->> 'hora_fim')::time <= (public.agora_local())::time then
    raise exception 'Esse horário de hoje já passou.';
  end if;
  select * into c from public.configuracoes where id = 1;
  if p ->> 'tipo' = 'fixa' then
    if length(btrim(coalesce(p ->> 'motivo', ''))) = 0 then
      raise exception 'Escreva a descrição do horário fixo (ex.: grupo Quinto Set).';
    end if;
    if not (p ? 'dias_semana') or jsonb_typeof(p -> 'dias_semana') <> 'array' then
      raise exception 'O horário fixo precisa ter os dias da semana.';
    end if;
  end if;
  if p ->> 'tipo' = 'evento' and length(btrim(coalesce(p ->> 'motivo', ''))) = 0 then
    raise exception 'Escreva qual é o evento (ex.: Torneio de Verão).';
  end if;
  insert into public.bloqueios (tipo, professor_id, professor_nome, socio_id, quadras, data, dias_semana, vigencia_inicio, vigencia_fim,
                                hora_inicio, hora_fim, motivo, criado_por)
  values (p ->> 'tipo', nullif(p ->> 'professor_id', '')::uuid, nullif(left(btrim(coalesce(p ->> 'professor_nome', '')), 80), ''),
          nullif(p ->> 'socio_id', '')::uuid,
          array(select jsonb_array_elements_text(p -> 'quadras')),
          nullif(p ->> 'data', '')::date,
          case when p ? 'dias_semana' and jsonb_typeof(p -> 'dias_semana') = 'array'
               then array(select jsonb_array_elements_text(p -> 'dias_semana'))::int[] end,
          nullif(p ->> 'vigencia_inicio', '')::date, nullif(p ->> 'vigencia_fim', '')::date,
          (p ->> 'hora_inicio')::time, (p ->> 'hora_fim')::time, nullif(btrim(coalesce(p ->> 'motivo', '')), ''),
          (select id from public.socios where user_id = auth.uid()))
  returning * into b;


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
        case o.tipo when 'fixa' then 'o horário fixo "' || coalesce(o.motivo, '') || '"' else 'aula' end,
        to_char(o.hora_inicio, 'HH24:MI'), to_char(o.hora_fim, 'HH24:MI');
    end if;
  end if;

  -- Chuva: as reservas atingidas ficam suspensas (não são canceladas agora)
  if b.tipo = 'clima' then
    n := public.avisar_chuva(b, 'susp');
    return jsonb_build_object('pendente', false, 'id', b.id, 'cancelados', 0, 'suspensas', n);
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

  rotulo := case b.tipo when 'fixa' then 'Horário fixo' when 'aula' then 'Aula' when 'evento' then 'Evento' when 'manut' then 'Manutenção' else 'Chuva / clima' end;
  update public.reservas set status = 'cancelada', cancelado_em = now(),
         cancelado_por = b.criado_por,
         motivo = 'Cancelada por bloqueio: ' || rotulo || coalesce(' (' || case when b.tipo in ('fixa','evento','manut','clima') then b.motivo end || ')', '')
   where id in (select (x ->> 'id')::uuid from jsonb_array_elements(lista) x);
  return jsonb_build_object('pendente', false, 'id', b.id, 'cancelados', n);
end $$;

create or replace function public.liberar_data_bloqueio(p_id uuid, p_data date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Apenas a administração.'; end if;
  update public.bloqueios set excecoes = array_append(excecoes, p_data) where id = p_id;
  perform public.avisar_chuva(b, 'reab', p_data) from public.bloqueios b where b.id = p_id and b.tipo = 'clima';
end $$;

-- Editar um bloqueio já cadastrado (administração). Mesmo funcionamento do criar_bloqueio:
-- com p_confirmar = false, se a nova versão atingir reservas, nada é gravado e a lista volta para a tela.
-- As datas já liberadas (exceções) continuam liberadas.
create or replace function public.editar_bloqueio(p_id uuid, p jsonb, p_confirmar boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b public.bloqueios; v public.bloqueios; o public.bloqueios; c public.configuracoes; lista jsonb; n int := 0; s int := 0; rotulo text;
begin
  if not public.is_admin() then raise exception 'Apenas a administração edita bloqueios.'; end if;
  select * into v from public.bloqueios where id = p_id for update;
  if v.id is null then raise exception 'Bloqueio não encontrado. Atualize a página.'; end if;
  select * into c from public.configuracoes where id = 1;
  if p ->> 'tipo' = 'fixa' then
    if length(btrim(coalesce(p ->> 'motivo', ''))) = 0 then
      raise exception 'Escreva a descrição do horário fixo (ex.: grupo Quinto Set).';
    end if;
    if not (p ? 'dias_semana') or jsonb_typeof(p -> 'dias_semana') <> 'array' then
      raise exception 'O horário fixo precisa ter os dias da semana.';
    end if;
  end if;
  if p ->> 'tipo' = 'evento' and length(btrim(coalesce(p ->> 'motivo', ''))) = 0 then
    raise exception 'Escreva qual é o evento (ex.: Torneio de Verão).';
  end if;

  -- nova versão (ainda não gravada)
  b := v;
  b.tipo            := p ->> 'tipo';
  b.professor_id    := nullif(p ->> 'professor_id', '')::uuid;
  b.professor_nome  := nullif(left(btrim(coalesce(p ->> 'professor_nome', '')), 80), '');
  b.quadras         := array(select jsonb_array_elements_text(p -> 'quadras'));
  b.data            := nullif(p ->> 'data', '')::date;
  b.dias_semana     := case when p ? 'dias_semana' and jsonb_typeof(p -> 'dias_semana') = 'array'
                            then array(select jsonb_array_elements_text(p -> 'dias_semana'))::int[] end;
  b.vigencia_inicio := nullif(p ->> 'vigencia_inicio', '')::date;
  b.vigencia_fim    := nullif(p ->> 'vigencia_fim', '')::date;
  b.hora_inicio     := (p ->> 'hora_inicio')::time;
  b.hora_fim        := (p ->> 'hora_fim')::time;
  b.motivo          := nullif(btrim(coalesce(p ->> 'motivo', '')), '');
  if b.tipo not in ('fixa','aula','evento','manut','clima') then raise exception 'Tipo de bloqueio inválido.'; end if;
  if coalesce(array_length(b.quadras, 1), 0) = 0 then raise exception 'Escolha ao menos uma quadra.'; end if;
  if b.hora_fim <= b.hora_inicio then raise exception 'O horário final precisa ser depois do inicial.'; end if;
  if (b.data is null) = (b.dias_semana is null) then raise exception 'Informe a data ou os dias da semana.'; end if;
  if b.data is not null then b.excecoes := '{}'; end if;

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
        case o.tipo when 'fixa' then 'o horário fixo "' || coalesce(o.motivo, '') || '"' else 'aula' end,
        to_char(o.hora_inicio, 'HH24:MI'), to_char(o.hora_fim, 'HH24:MI');
    end if;
  end if;

  -- reservas que a nova versão atinge (chuva não cancela: suspende)
  lista := '[]'::jsonb;
  if b.tipo <> 'clima' then
    select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'data', r.data, 'quadra', r.quadra_id,
             'hora', to_char(r.hora_inicio, 'HH24:MI'), 'titular', t.nome) order by r.data, r.hora_inicio), '[]'::jsonb),
           count(*)
      into lista, n
      from public.reservas r join public.socios t on t.id = r.titular_id
     where r.status = 'ativa' and r.quadra_id = any (b.quadras)
       and r.data + r.hora_inicio > public.agora_local()
       and public.bloqueio_cobre(b, r.data)
       and public.minutos(b.hora_inicio) < public.minutos(r.hora_inicio) + c.duracao_min
       and public.minutos(b.hora_fim) > public.minutos(r.hora_inicio);
    if n > 0 and not p_confirmar then
      return jsonb_build_object('pendente', true, 'conflitos', lista);
    end if;
  end if;

  update public.bloqueios
     set tipo = b.tipo, professor_id = b.professor_id, professor_nome = b.professor_nome, quadras = b.quadras,
         data = b.data, dias_semana = b.dias_semana, vigencia_inicio = b.vigencia_inicio, vigencia_fim = b.vigencia_fim,
         hora_inicio = b.hora_inicio, hora_fim = b.hora_fim, motivo = b.motivo, excecoes = b.excecoes
   where id = b.id;

  if n > 0 then
    rotulo := case b.tipo when 'fixa' then 'Horário fixo' when 'aula' then 'Aula' when 'evento' then 'Evento' else 'Manutenção' end;
    update public.reservas set status = 'cancelada', cancelado_em = now(),
           cancelado_por = (select id from public.socios where user_id = auth.uid()),
           motivo = 'Cancelada por bloqueio: ' || rotulo || coalesce(' (' || case when b.tipo in ('fixa','evento','manut') then b.motivo end || ')', '')
     where id in (select (x ->> 'id')::uuid from jsonb_array_elements(lista) x);
  end if;

  -- Chuva: avisa quem saiu do fechamento (voltou a valer) e quem entrou (suspensa)
  if v.tipo = 'clima' then
    o := v; o.id := gen_random_uuid();   -- outro id: assim a versão nova conta como "ainda fechada"
    perform public.avisar_chuva(o, 'reab');
  end if;
  if b.tipo = 'clima' then   -- avisa só quem entrou agora no fechamento
    o := b; o.id := gen_random_uuid();
    s := public.avisar_chuva(o, 'susp', null, case when v.tipo = 'clima' then v end);
  end if;

  return jsonb_build_object('pendente', false, 'id', b.id, 'cancelados', n, 'suspensas', s);
end $$;

-- Remover um bloqueio. A administração remove qualquer um (também direto na tabela).
-- Professores e quadristas removem fechamentos de manutenção ou chuva de um dia só (ex.: parou de chover).
create or replace function public.remover_bloqueio(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare b public.bloqueios;
begin
  select * into b from public.bloqueios where id = p_id;
  if b.id is null then raise exception 'Bloqueio não encontrado. Atualize a página.'; end if;
  if not public.is_admin() then
    if not public.pode_bloquear() then raise exception 'Apenas a administração remove bloqueios.'; end if;
    if b.tipo not in ('manut','clima') or b.data is null then
      raise exception 'Pela agenda dá para remover só fechamentos de manutenção ou chuva de um dia. Os demais, só a administração.';
    end if;
    if b.data < (public.agora_local())::date then raise exception 'Esse bloqueio já passou.'; end if;
  end if;
  delete from public.bloqueios where id = p_id;
end $$;

-- ---------- Desbloqueio antecipado (administração, com comprovação) ----------
-- Bloqueio de reservas aplicado pela administração (dias definidos em Regras: padrão 7)
create or replace function public.bloquear_socio(p_socio uuid, p_motivo text) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare c public.configuracoes; s public.socios; ate timestamptz;
begin
  if not public.is_admin() then raise exception 'Apenas a administração bloqueia sócios.'; end if;
  select * into c from public.configuracoes where id = 1;
  select * into s from public.socios where id = p_socio;
  if s.id is null then raise exception 'Sócio não encontrado.'; end if;
  if s.perfil = 'admin' then raise exception 'Não é possível bloquear um administrador.'; end if;
  ate := now() + make_interval(days => c.bloqueio_dias);
  update public.socios
     set bloqueado_ate = ate, bloqueio_reserva = null,
         bloqueio_motivo = nullif(left(btrim(coalesce(p_motivo, '')), 200), '')
   where id = p_socio;
  return ate;
end $$;

create or replace function public.desbloquear_socio(p_socio uuid, p_motivo text) returns void
language plpgsql security definer set search_path = public as $$
declare s public.socios;
begin
  if not public.is_admin() then raise exception 'Apenas a administração desbloqueia.'; end if;
  select * into s from public.socios where id = p_socio;
  insert into public.desbloqueios (socio_id, reserva_id, motivo, por)
  values (p_socio, s.bloqueio_reserva, coalesce(nullif(btrim(coalesce(p_motivo, '')), ''), 'Desbloqueio pela administração'),
          (select id from public.socios where user_id = auth.uid()));
  update public.socios set bloqueado_ate = null, bloqueio_motivo = null where id = p_socio;
end $$;

-- ---------- Segurança (RLS) ----------
alter table public.configuracoes     enable row level security;
alter table public.quadras           enable row level security;
alter table public.socios            enable row level security;
alter table public.reservas          enable row level security;
alter table public.reserva_jogadores enable row level security;
alter table public.reserva_convidados enable row level security;
alter table public.feriados          enable row level security;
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
drop policy if exists "feriados leitura" on public.feriados;
create policy "feriados leitura" on public.feriados for select to anon, authenticated using (true);
drop policy if exists "feriados admin" on public.feriados;
create policy "feriados admin" on public.feriados for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "convidados cpf admin" on public.reserva_convidados;
create policy "convidados cpf admin" on public.reserva_convidados for select to authenticated using (public.is_admin());
drop policy if exists "jogadores leitura" on public.reserva_jogadores;
create policy "jogadores leitura" on public.reserva_jogadores for select to authenticated using (true);

drop policy if exists "bloqueios leitura" on public.bloqueios;
create policy "bloqueios leitura" on public.bloqueios for select using (true);
drop policy if exists "bloqueios admin exclui" on public.bloqueios;
create policy "bloqueios admin exclui" on public.bloqueios for delete using (public.is_admin());

drop policy if exists "desbloqueios admin" on public.desbloqueios;
create policy "desbloqueios admin" on public.desbloqueios for select using (public.is_admin());

-- reservas só são criadas, canceladas e confirmadas pelas funções acima
-- ---------- Dúvidas e sugestões ----------
-- Qualquer sócio com conta envia; a administração responde (resposta obrigatória,
-- marcando Aceita ou Negada). Cada um vê só as próprias mensagens; a administração vê todas.
create table if not exists public.mensagens (
  id              uuid primary key default gen_random_uuid(),
  socio_id        uuid not null references public.socios(id) on delete cascade,
  tipo            text not null check (tipo in ('duvida','sugestao')),
  assunto         text not null,
  texto           text not null,
  criada_em       timestamptz not null default now(),
  decisao         text check (decisao in ('aceita','negada')),
  resposta        text,
  respondida_em   timestamptz,
  respondida_por  uuid references public.socios(id) on delete set null
);
create index if not exists mensagens_socio on public.mensagens (socio_id, criada_em desc);
alter table public.mensagens enable row level security;
drop policy if exists "mensagens: ler" on public.mensagens;
create policy "mensagens: ler" on public.mensagens for select to authenticated
  using (public.is_admin() or socio_id in (select id from public.socios where user_id = auth.uid()));

create or replace function public.enviar_mensagem(p_tipo text, p_assunto text, p_texto text) returns uuid
language plpgsql security definer set search_path = public as $$
declare eu public.socios; nova uuid; a record; t text := btrim(coalesce(p_texto, '')); ass text := btrim(coalesce(p_assunto, ''));
begin
  select * into eu from public.socios where user_id = auth.uid();
  if eu.id is null then raise exception 'Entre com a sua conta para enviar dúvidas e sugestões.'; end if;
  if p_tipo not in ('duvida','sugestao') then raise exception 'Escolha se é uma dúvida ou uma sugestão.'; end if;
  if ass = '' then raise exception 'Escolha o assunto.'; end if;
  if length(t) < 5 then raise exception 'Escreva a sua mensagem.'; end if;
  if length(t) > 1500 then raise exception 'A mensagem pode ter até 1.500 caracteres.'; end if;
  if (select count(*) from public.mensagens where socio_id = eu.id and criada_em > now() - interval '1 day') >= 10 then
    raise exception 'Você já enviou 10 mensagens nas últimas 24 horas. Aguarde as respostas.';
  end if;
  insert into public.mensagens (socio_id, tipo, assunto, texto) values (eu.id, p_tipo, left(ass, 80), t) returning id into nova;
  -- avisa a administração (se as notificações estiverem instaladas)
  if to_regprocedure('ltc_interno.notif_enfileirar(uuid,text,text,text,text)') is not null then
    for a in select id from public.socios where perfil = 'admin' and user_id is not null and id <> eu.id loop
      perform ltc_interno.notif_enfileirar(a.id, case when p_tipo = 'duvida' then 'Nova dúvida' else 'Nova sugestão' end,
        eu.nome || ' · ' || left(ass, 80), '/#admin', 'msg-' || nova || '-' || a.id);
    end loop;
  end if;
  return nova;
end $$;

create or replace function public.responder_mensagem(p_id uuid, p_decisao text, p_resposta text) returns void
language plpgsql security definer set search_path = public as $$
declare eu public.socios; m public.mensagens; r text := btrim(coalesce(p_resposta, ''));
begin
  if not public.is_admin() then raise exception 'Apenas a administração responde.'; end if;
  if p_decisao not in ('aceita','negada') then raise exception 'Marque Aceita ou Negada.'; end if;
  if length(r) < 2 then raise exception 'Escreva a resposta: ela é obrigatória.'; end if;
  if length(r) > 1500 then raise exception 'A resposta pode ter até 1.500 caracteres.'; end if;
  select * into eu from public.socios where user_id = auth.uid();
  update public.mensagens set decisao = p_decisao, resposta = r, respondida_em = now(), respondida_por = eu.id
   where id = p_id returning * into m;
  if m.id is null then raise exception 'Mensagem não encontrada.'; end if;
  if to_regprocedure('ltc_interno.notif_enfileirar(uuid,text,text,text,text)') is not null then
    perform ltc_interno.notif_enfileirar(m.socio_id,
      case when m.tipo = 'duvida' then 'Sua dúvida foi respondida' else 'Sua sugestão foi respondida' end,
      m.assunto || ' · ' || case when p_decisao = 'aceita' then 'Aceita' else 'Negada' end || ': ' || left(r, 140),
      '/#duvidas', 'resp-' || m.id || '-' || extract(epoch from now())::bigint);
  end if;
end $$;

-- ---------- Permissões de acesso pelo site ----------
-- Projetos novos do Supabase não liberam as tabelas automaticamente: liberamos aqui
-- só o necessário. As regras (RLS) acima continuam decidindo quem vê e altera o quê.
grant usage on schema public to anon, authenticated;
grant select on public.configuracoes, public.quadras, public.reservas, public.bloqueios to anon, authenticated;
grant select on public.reserva_jogadores to anon, authenticated;  -- visitante recebe 0 linhas (RLS): não vê nomes
grant select on public.reserva_convidados to authenticated;        -- só a administração recebe linhas (RLS): CPF dos convidados
grant select on public.feriados to anon, authenticated;            -- todos veem os feriados (a agenda usa para abrir os dias)
grant insert, update, delete on public.feriados to authenticated;   -- só a administração grava (RLS)
grant update on public.configuracoes, public.quadras to authenticated;
grant select, insert, update, delete on public.socios to authenticated;
grant delete on public.bloqueios to authenticated;
grant select on public.desbloqueios to authenticated;
grant execute on all functions in schema public to anon, authenticated;
revoke execute on function public.avisar_chuva(public.bloqueios, text, date, public.bloqueios) from public, anon, authenticated;  -- uso interno
grant select on public.mensagens to authenticated;
revoke insert, update, delete on public.mensagens from anon, authenticated;
revoke all on public.mensagens from anon;

revoke insert, update, delete on public.reservas, public.reserva_jogadores from anon, authenticated;
revoke insert, update, delete on public.reserva_convidados from anon, authenticated;
revoke all on public.reserva_convidados from anon;
revoke insert, update on public.bloqueios from anon, authenticated;
revoke all on public.desbloqueios from anon;
revoke insert, update, delete on public.feriados from anon;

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
