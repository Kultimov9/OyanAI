-- Групповые челленджи: группа до 30 человек N дней делает одно короткое дело
-- и видит прогресс друг друга. Запусти целиком в SQL Editor. Повторный запуск
-- безопасен.
--
-- Устройство:
--   • challenges — сам челлендж; challenge_members — участники; у каждого своя
--     обычная привычка (habits.challenge_id), с таймером, сериями и анти-скроллом;
--   • challenge_checkins пишет только сервер: триггер на habits.completed_dates
--     переносит отметки привязанной привычки в чекины (только даты в окне
--     челленджа);
--   • клиент таблицы челленджей только читает (RLS), все изменения — через RPC
--     ниже (security definer, проверка auth.uid());
--   • даты — в той же конвенции, что habits.completed_dates: строка дня, как её
--     пишет приложение (сейчас — день по UTC, см. challenge_today()).
--
-- Официальный челлендж создаётся вручную, например:
--
--   insert into public.challenges
--     (code, title, emoji, habit_name, duration_min, days, start_date, creator_id, is_official, max_members)
--   values
--     ('YANVAR', 'Январь без ленты', '❄️', 'Утро без ленты', 10, 31, '2027-01-01',
--      '<твой user id>', true, null);
--
-- Код — 4–12 символов A–Z и 2–9 без I и O; max_members null — без лимита.
-- Создатель официального челленджа участником не становится и пушей о
-- вступлении не получает.

-- ── 1. Лимиты — единственное место ─────────────────────────────────────────
create or replace function public.challenge_limits()
returns jsonb
language sql
immutable
as $$
  select jsonb_build_object(
    'max_created', 5,   -- активных челленджей, созданных одним человеком
    'max_joined', 5,    -- активных участий (без своих)
    'max_members', 30   -- участников в обычном челлендже
  )
$$;

-- «Сегодня» для челленджей — в той же конвенции, что даты отметок привычек
-- (приложение пишет их как new Date().toISOString().slice(0, 10), то есть по
-- UTC). Поменяется конвенция в приложении — меняем здесь.
create or replace function public.challenge_today()
returns date
language sql
stable
as $$
  select (now() at time zone 'utc')::date
$$;

-- Текст без ссылок нужной длины: названия видят все участники.
create or replace function public.challenge_text_ok(s text, min_len int, max_len int)
returns boolean
language sql
immutable
as $$
  select s is not null
    and char_length(btrim(s)) between min_len and max_len
    and btrim(s) !~* '(https?://|www\.|[a-z0-9-]+\.(com|ru|kz|net|org|io|me|app|ly|link|info|site|online|xyz|to|gg|tv|co|us|uk|de|su)(\M|/))'
$$;

-- Строка дня → date; мусор в completed_dates не должен ломать сохранение привычки.
create or replace function public.challenge_safe_date(s text)
returns date
language plpgsql
immutable
as $$
begin
  return s::date;
exception when others then
  return null;
end;
$$;

-- ── 2. Таблицы ─────────────────────────────────────────────────────────────
create table if not exists public.challenges (
  id uuid primary key default gen_random_uuid(),
  -- Без 0/O/1/I: код диктуют голосом и переписывают руками.
  code text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{4,12}$'),
  title text not null check (public.challenge_text_ok(title, 3, 40)),
  emoji text not null default '🔥' check (char_length(emoji) between 1 and 16),
  habit_name text not null check (public.challenge_text_ok(habit_name, 1, 40)),
  duration_min int not null check (duration_min between 1 and 60),
  days int not null check (days between 1 and 366),
  start_date date not null,
  creator_id uuid references auth.users (id) on delete set null,
  is_official boolean not null default false,
  max_members int default ((public.challenge_limits() ->> 'max_members')::int)
    check (max_members is null or max_members > 0),
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  -- У обычных — только 7/14/21/30 дней; официальный может быть, например, на 31.
  constraint challenges_days_regular check (is_official or days in (7, 14, 21, 30))
);

create table if not exists public.challenge_members (
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  habit_id uuid references public.habits (id) on delete set null,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  -- Удалён создателем: по тому же коду не вернётся (вышедший сам — вернётся).
  removed_at timestamptz,
  primary key (challenge_id, user_id)
);
create index if not exists challenge_members_user_idx
  on public.challenge_members (user_id) where left_at is null;

create table if not exists public.challenge_checkins (
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  created_at timestamptz not null default now(),
  primary key (challenge_id, user_id, day)
);
create index if not exists challenge_checkins_day_idx on public.challenge_checkins (challenge_id, day);

alter table public.habits
  add column if not exists challenge_id uuid references public.challenges (id) on delete set null;
create index if not exists habits_challenge_idx on public.habits (challenge_id) where challenge_id is not null;

-- Пинки в челлендже идут через те же nudges и тот же пуш-хук, что у пар:
-- у строки заполнено ровно одно — pair_id или challenge_id.
alter table public.nudges alter column pair_id drop not null;
alter table public.nudges
  add column if not exists challenge_id uuid references public.challenges (id) on delete cascade;
alter table public.nudges drop constraint if exists nudges_target_check;
alter table public.nudges
  add constraint nudges_target_check check (num_nonnulls(pair_id, challenge_id) = 1);
create index if not exists nudges_challenge_idx
  on public.nudges (challenge_id, from_user, to_user, created_at desc) where challenge_id is not null;

-- ── 3. Помощники для RLS и RPC ─────────────────────────────────────────────
-- security definer: политики ссылаются на те же таблицы, без него была бы рекурсия.

-- Активный участник неудалённого челленджа.
create or replace function public.challenge_is_member(p_challenge uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.challenge_members m
    join public.challenges c on c.id = m.challenge_id
    where m.challenge_id = p_challenge
      and m.user_id = p_user
      and m.left_at is null
      and c.deleted_at is null
  )
$$;

-- Видит ли p_viewer участника p_user (и его чекины): оба в одном обычном
-- челлендже и между ними нет блокировки. В официальном чужих не видит никто.
create or replace function public.challenge_can_see(p_challenge uuid, p_viewer uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_viewer = p_user
    or (
      public.challenge_is_member(p_challenge, p_viewer)
      and not exists (select 1 from public.challenges c where c.id = p_challenge and c.is_official)
      and not public.blocked_between(p_viewer, p_user)
    )
$$;

-- Текущая серия: дни подряд, заканчивая сегодня (или вчера, если сегодня ещё не отметился).
create or replace function public.challenge_streak(p_challenge uuid, p_user uuid, p_today date)
returns int
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  d date := p_today;
  n int := 0;
begin
  if not exists (select 1 from public.challenge_checkins
                 where challenge_id = p_challenge and user_id = p_user and day = d) then
    d := d - 1;
  end if;
  while exists (select 1 from public.challenge_checkins
                where challenge_id = p_challenge and user_id = p_user and day = d) loop
    n := n + 1;
    d := d - 1;
  end loop;
  return n;
end;
$$;

-- Новый код: 6 символов без 0/O/1/I.
create or replace function public.challenge_new_code()
returns text
language plpgsql
volatile
set search_path = public
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  c text;
begin
  loop
    c := '';
    for i in 1..6 loop
      c := c || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.challenges where code = c);
  end loop;
  return c;
end;
$$;

-- Активные участники и сколько из них отметились в день p_day — глазами
-- p_viewer (заблокированные не считаются; в официальном считаются все).
create or replace function public.challenge_counts(p_challenge uuid, p_viewer uuid, p_day date)
returns table (members int, done int)
language sql
stable
security definer
set search_path = public
as $$
  select
    count(*)::int,
    count(*) filter (where exists (
      select 1 from public.challenge_checkins k
      where k.challenge_id = m.challenge_id and k.user_id = m.user_id and k.day = p_day
    ))::int
  from public.challenge_members m
  join public.challenges c on c.id = m.challenge_id
  where m.challenge_id = p_challenge
    and m.left_at is null
    and (c.is_official or m.user_id = p_viewer or not public.blocked_between(p_viewer, m.user_id))
$$;

-- ── 4. RLS: клиент только читает ───────────────────────────────────────────
alter table public.challenges enable row level security;
alter table public.challenge_members enable row level security;
alter table public.challenge_checkins enable row level security;

drop policy if exists "challenges read" on public.challenges;
create policy "challenges read" on public.challenges
  for select to authenticated
  using (deleted_at is null and (is_official or public.challenge_is_member(id, auth.uid())));

drop policy if exists "challenge members read" on public.challenge_members;
create policy "challenge members read" on public.challenge_members
  for select to authenticated
  using (left_at is null and public.challenge_can_see(challenge_id, auth.uid(), user_id));

drop policy if exists "challenge checkins read" on public.challenge_checkins;
create policy "challenge checkins read" on public.challenge_checkins
  for select to authenticated
  using (public.challenge_can_see(challenge_id, auth.uid(), user_id));

-- INSERT/UPDATE/DELETE-политик нет намеренно: всё — через RPC.

-- ── 5. Чекины из отметок привычки ──────────────────────────────────────────
-- Считается только привязанная привычка активного участника (challenge_members
-- .habit_id): проставить свой challenge_id чужому челленджу бесполезно.
create or replace function public.challenge_sync_checkins()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.challenges%rowtype;
  old_dates text[] := case when tg_op = 'UPDATE' then coalesce(old.completed_dates, '{}') else '{}' end;
  new_dates text[] := coalesce(new.completed_dates, '{}');
begin
  if new.challenge_id is null then
    return new;
  end if;
  if not exists (
    select 1 from public.challenge_members m
    where m.challenge_id = new.challenge_id and m.user_id = new.user_id
      and m.habit_id = new.id and m.left_at is null
  ) then
    return new;
  end if;
  select * into c from public.challenges where id = new.challenge_id and deleted_at is null;
  if not found then
    return new;
  end if;

  insert into public.challenge_checkins (challenge_id, user_id, day)
  select c.id, new.user_id, d
  from (
    select public.challenge_safe_date(x) as d
    from unnest(new_dates) x
    where not (x = any (old_dates))
  ) s
  where d is not null and d >= c.start_date and d < c.start_date + c.days
  on conflict do nothing;

  delete from public.challenge_checkins k
  where k.challenge_id = c.id
    and k.user_id = new.user_id
    and k.day in (
      select public.challenge_safe_date(x) from unnest(old_dates) x where not (x = any (new_dates))
    );

  return new;
end;
$$;

drop trigger if exists habits_challenge_checkins on public.habits;
create trigger habits_challenge_checkins
  after insert or update of completed_dates on public.habits
  for each row execute function public.challenge_sync_checkins();

-- Живое обновление экрана челленджа.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'challenge_checkins'
  ) then
    alter publication supabase_realtime add table public.challenge_checkins;
  end if;
end $$;

-- ── 6. Пуш создателю о новом участнике ─────────────────────────────────────
-- Тот же push_on_insert_hook, что у пинков и пар; строку owner не шлём.
-- Текст и отказ для официальных — в Edge Function push-on-insert.
drop trigger if exists push_challenge_members on public.challenge_members;
create trigger push_challenge_members
  after insert on public.challenge_members
  for each row when (new.role = 'member')
  execute function public.push_on_insert_hook();

-- ── 7. RPC ─────────────────────────────────────────────────────────────────
-- Ошибки — коды в тексте исключения (challenge_not_found, limit_created…):
-- приложение переводит их на язык интерфейса.

-- Привычка участника: обычная привычка, привязанная к челленджу.
create or replace function public.challenge_make_habit(c public.challenges, p_user uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  insert into public.habits (user_id, name, emoji, duration, streak, completed_dates, is_public, context, challenge_id)
  values (p_user, c.habit_name, c.emoji, c.duration_min, 0, '{}', false, 'anywhere', c.id)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.create_challenge(
  p_title text,
  p_emoji text,
  p_habit_name text,
  p_duration int,
  p_days int,
  p_start date
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  today date := public.challenge_today();
  lim jsonb := public.challenge_limits();
  c public.challenges%rowtype;
  v_habit uuid;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if not public.challenge_text_ok(p_title, 3, 40) then raise exception 'bad_title'; end if;
  if not public.challenge_text_ok(p_habit_name, 1, 40) then raise exception 'bad_habit'; end if;
  if p_duration is null or p_duration not between 1 and 60 then raise exception 'bad_duration'; end if;
  if p_days is null or p_days not in (7, 14, 21, 30) then raise exception 'bad_days'; end if;
  if p_start is null or p_start < today - 1 or p_start > today + 60 then raise exception 'bad_start'; end if;

  if (
    select count(*) from public.challenges
    where creator_id = me and deleted_at is null and not is_official and start_date + days > today
  ) >= (lim ->> 'max_created')::int then
    raise exception 'limit_created';
  end if;

  insert into public.challenges (code, title, emoji, habit_name, duration_min, days, start_date, creator_id)
  values (
    public.challenge_new_code(),
    btrim(p_title),
    coalesce(nullif(btrim(p_emoji), ''), '🔥'),
    btrim(p_habit_name),
    p_duration,
    p_days,
    p_start,
    me
  )
  returning * into c;

  v_habit := public.challenge_make_habit(c, me);
  insert into public.challenge_members (challenge_id, user_id, habit_id, role)
  values (c.id, me, v_habit, 'owner');

  return jsonb_build_object('id', c.id, 'code', c.code, 'habit_id', v_habit);
end;
$$;

-- Что увидит человек по коду до вступления.
create or replace function public.challenge_preview(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  today date := public.challenge_today();
  c public.challenges%rowtype;
  v_member boolean;
  v_members int;
  v_creator text;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select * into c from public.challenges where code = upper(btrim(p_code));
  if not found then raise exception 'challenge_not_found'; end if;

  v_member := public.challenge_is_member(c.id, me);
  select count(*) into v_members from public.challenge_members where challenge_id = c.id and left_at is null;

  -- Уже участник — откроем челлендж, даже если набор закрыт.
  if not v_member then
    if c.deleted_at is not null then raise exception 'challenge_deleted'; end if;
    if today >= c.start_date + c.days then raise exception 'challenge_ended'; end if;
    if not c.is_official and today >= c.start_date + 3 then raise exception 'challenge_closed'; end if;
    if c.max_members is not null and v_members >= c.max_members then raise exception 'challenge_full'; end if;
  end if;

  select username into v_creator from public.profiles where id = c.creator_id;

  return jsonb_build_object(
    'id', c.id,
    'code', c.code,
    'title', c.title,
    'emoji', c.emoji,
    'habit_name', c.habit_name,
    'duration_min', c.duration_min,
    'days', c.days,
    'start_date', c.start_date,
    'is_official', c.is_official,
    'members', v_members,
    'creator', case when c.is_official then null else v_creator end,
    'is_member', v_member
  );
end;
$$;

create or replace function public.join_challenge(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  today date := public.challenge_today();
  lim jsonb := public.challenge_limits();
  c public.challenges%rowtype;
  m public.challenge_members%rowtype;
  v_was boolean;
  v_habit uuid;
  v_members int;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  -- for update: одновременные вступления не превысят max_members.
  select * into c from public.challenges where code = upper(btrim(p_code)) for update;
  if not found then raise exception 'challenge_not_found'; end if;
  if c.deleted_at is not null then raise exception 'challenge_deleted'; end if;

  select * into m from public.challenge_members where challenge_id = c.id and user_id = me;
  v_was := found;
  if v_was and m.left_at is null then
    -- Уже участник: повторное вступление ничего не меняет.
    return jsonb_build_object('challenge_id', c.id, 'habit_id', m.habit_id, 'already', true,
      'started', today >= c.start_date,
      'members', (select count(*) from public.challenge_members where challenge_id = c.id and left_at is null));
  end if;
  if v_was and m.removed_at is not null then raise exception 'challenge_removed'; end if;

  if today >= c.start_date + c.days then raise exception 'challenge_ended'; end if;
  if not c.is_official and today >= c.start_date + 3 then raise exception 'challenge_closed'; end if;
  if c.creator_id is not null and public.blocked_between(me, c.creator_id) then
    raise exception 'challenge_blocked';
  end if;

  select count(*) into v_members from public.challenge_members where challenge_id = c.id and left_at is null;
  if c.max_members is not null and v_members >= c.max_members then raise exception 'challenge_full'; end if;

  if (
    select count(*)
    from public.challenge_members mm
    join public.challenges cc on cc.id = mm.challenge_id
    where mm.user_id = me and mm.role = 'member' and mm.left_at is null
      and cc.deleted_at is null and cc.start_date + cc.days > today
  ) >= (lim ->> 'max_joined')::int then
    raise exception 'limit_joined';
  end if;

  -- Вернувшемуся возвращаем его старую привычку, если она цела.
  if v_was and m.habit_id is not null and exists (select 1 from public.habits where id = m.habit_id and user_id = me) then
    update public.habits set challenge_id = c.id where id = m.habit_id;
    v_habit := m.habit_id;
  else
    v_habit := public.challenge_make_habit(c, me);
  end if;

  insert into public.challenge_members (challenge_id, user_id, habit_id, role)
  values (c.id, me, v_habit, 'member')
  on conflict (challenge_id, user_id) do update
    set habit_id = excluded.habit_id, left_at = null, joined_at = now();

  return jsonb_build_object('challenge_id', c.id, 'habit_id', v_habit, 'already', false,
    'started', today >= c.start_date, 'members', v_members + 1);
end;
$$;

create or replace function public.get_challenge(p_id uuid, p_today date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  c public.challenges%rowtype;
  m public.challenge_members%rowtype;
  v_member boolean;
  v_counts record;
  v_people jsonb := '[]'::jsonb;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select * into c from public.challenges where id = p_id and deleted_at is null;
  if not found then raise exception 'challenge_not_found'; end if;

  v_member := public.challenge_is_member(c.id, me);
  if not v_member and not c.is_official then raise exception 'challenge_not_found'; end if;
  select * into m from public.challenge_members where challenge_id = c.id and user_id = me and left_at is null;

  select * into v_counts from public.challenge_counts(c.id, me, p_today);

  if not c.is_official then
    select coalesce(jsonb_agg(p order by (p ->> 'checked_today')::boolean desc, (p ->> 'days_done')::int desc, p ->> 'username'), '[]'::jsonb)
    into v_people
    from (
      select jsonb_build_object(
        'user_id', mm.user_id,
        'username', pr.username,
        'avatar_url', pr.avatar_url,
        'role', mm.role,
        'days_done', (select count(*) from public.challenge_checkins k where k.challenge_id = c.id and k.user_id = mm.user_id),
        'streak', public.challenge_streak(c.id, mm.user_id, p_today),
        'checked_today', exists (select 1 from public.challenge_checkins k where k.challenge_id = c.id and k.user_id = mm.user_id and k.day = p_today)
      ) as p
      from public.challenge_members mm
      left join public.profiles pr on pr.id = mm.user_id
      where mm.challenge_id = c.id
        and mm.left_at is null
        and (mm.user_id = me or not public.blocked_between(me, mm.user_id))
    ) s;
  end if;

  return jsonb_build_object(
    'id', c.id,
    'code', c.code,
    'title', c.title,
    'emoji', c.emoji,
    'habit_name', c.habit_name,
    'duration_min', c.duration_min,
    'days', c.days,
    'start_date', c.start_date,
    'is_official', c.is_official,
    -- Для жалобы на челлендж: reports.reported_user_id = создатель.
    'creator_id', c.creator_id,
    'is_member', v_member,
    'my_role', m.role,
    'habit_id', m.habit_id,
    'joined_at', m.joined_at,
    'members_count', v_counts.members,
    'done_today', v_counts.done,
    'my_days', (select count(*) from public.challenge_checkins k where k.challenge_id = c.id and k.user_id = me),
    'my_streak', public.challenge_streak(c.id, me, p_today),
    'my_checked_today', exists (select 1 from public.challenge_checkins k where k.challenge_id = c.id and k.user_id = me and k.day = p_today),
    'members', v_people
  );
end;
$$;

-- Вкладка «Челленджи» и карточка на главной: мои активные и официальные, куда
-- ещё можно вступить.
create or replace function public.my_challenges(p_today date)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'mine', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', c.id,
          'code', c.code,
          'title', c.title,
          'emoji', c.emoji,
          'habit_name', c.habit_name,
          'days', c.days,
          'start_date', c.start_date,
          'is_official', c.is_official,
          'role', m.role,
          'habit_id', m.habit_id,
          'joined_at', m.joined_at,
          'members_count', cnt.members,
          'done_today', cnt.done,
          'my_checked_today', exists (select 1 from public.challenge_checkins k
                                      where k.challenge_id = c.id and k.user_id = auth.uid() and k.day = p_today)
        ) order by c.start_date, c.created_at)
      from public.challenge_members m
      join public.challenges c on c.id = m.challenge_id
      cross join lateral public.challenge_counts(c.id, auth.uid(), p_today) cnt
      where m.user_id = auth.uid() and m.left_at is null
        and c.deleted_at is null and c.start_date + c.days > p_today
    ), '[]'::jsonb),
    'official', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', c.id,
          'code', c.code,
          'title', c.title,
          'emoji', c.emoji,
          'habit_name', c.habit_name,
          'duration_min', c.duration_min,
          'days', c.days,
          'start_date', c.start_date,
          'members_count', (select count(*) from public.challenge_members mm where mm.challenge_id = c.id and mm.left_at is null)
        ) order by c.start_date)
      from public.challenges c
      where c.is_official and c.deleted_at is null and c.start_date + c.days > p_today
        and not public.challenge_is_member(c.id, auth.uid())
    ), '[]'::jsonb)
  )
$$;

create or replace function public.leave_challenge(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  m public.challenge_members%rowtype;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select * into m from public.challenge_members where challenge_id = p_id and user_id = me and left_at is null;
  if not found then raise exception 'not_member'; end if;
  -- Создатель не уходит, а удаляет челлендж: иначе группа останется без хозяина.
  if m.role = 'owner' then raise exception 'owner_cannot_leave'; end if;

  update public.challenge_members set left_at = now() where challenge_id = p_id and user_id = me;
  -- Привычка остаётся обычной.
  update public.habits set challenge_id = null where id = m.habit_id and user_id = me;
end;
$$;

create or replace function public.remove_member(p_id uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  m public.challenge_members%rowtype;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.challenge_members
                 where challenge_id = p_id and user_id = me and role = 'owner' and left_at is null) then
    raise exception 'not_owner';
  end if;
  if p_user = me then raise exception 'cannot_remove_self'; end if;
  select * into m from public.challenge_members where challenge_id = p_id and user_id = p_user and left_at is null;
  if not found then raise exception 'not_member'; end if;

  update public.challenge_members set left_at = now(), removed_at = now()
  where challenge_id = p_id and user_id = p_user;
  update public.habits set challenge_id = null where id = m.habit_id and user_id = p_user;
end;
$$;

create or replace function public.delete_challenge(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.challenge_members
                 where challenge_id = p_id and user_id = me and role = 'owner' and left_at is null) then
    raise exception 'not_owner';
  end if;
  update public.challenges set deleted_at = now() where id = p_id and deleted_at is null;
  -- Привычки участников становятся обычными.
  update public.habits set challenge_id = null where challenge_id = p_id;
end;
$$;

create or replace function public.nudge_member(p_id uuid, p_to uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  today date := public.challenge_today();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_to = me then raise exception 'cannot_nudge_self'; end if;
  if exists (select 1 from public.challenges where id = p_id and is_official) then
    raise exception 'nudge_unavailable';
  end if;
  if not public.challenge_is_member(p_id, me) or not public.challenge_is_member(p_id, p_to) then
    raise exception 'not_member';
  end if;
  if public.blocked_between(me, p_to) then raise exception 'challenge_blocked'; end if;
  if exists (select 1 from public.challenge_checkins where challenge_id = p_id and user_id = p_to and day = today) then
    raise exception 'already_done';
  end if;
  if exists (
    select 1 from public.nudges
    where challenge_id = p_id and from_user = me and to_user = p_to
      and created_at >= today::timestamp at time zone 'utc'
  ) then
    raise exception 'already_nudged';
  end if;

  insert into public.nudges (challenge_id, from_user, to_user) values (p_id, me, p_to);
end;
$$;

-- ── 8. Права ───────────────────────────────────────────────────────────────
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.create_challenge(text, text, text, int, int, date)',
    'public.challenge_preview(text)',
    'public.join_challenge(text)',
    'public.get_challenge(uuid, date)',
    'public.my_challenges(date)',
    'public.leave_challenge(uuid)',
    'public.remove_member(uuid, uuid)',
    'public.delete_challenge(uuid)',
    'public.nudge_member(uuid, uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;

  -- Внутренние: снаружи не вызываются (RLS-помощники нужны роли authenticated).
  foreach f in array array[
    'public.challenge_make_habit(public.challenges, uuid)',
    'public.challenge_new_code()'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- ── Проверка ───────────────────────────────────────────────────────────────
-- select public.challenge_limits();
-- select tablename from pg_publication_tables where pubname = 'supabase_realtime';
