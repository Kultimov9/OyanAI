-- «Итог дня»: препятствия в reflections.obstacles — ключами, а не текстом.
-- Запусти целиком в SQL Editor, один раз.
--
--   no_energy — «Не было сил»       phone   — «Отвлекал телефон»
--   no_time   — «Не было времени»   forgot  — «Вылетело из головы»
--   no_mood   — «Не было настроения»
--
-- Таблица строк — та же, что LEGACY в src/lib/reflection.js: все варианты,
-- которые писали прошлые версии приложения на ru/kk/en. Незнакомая строка
-- остаётся как есть — приложение покажет её текстом.
--
-- Старые версии приложения ещё какое-то время будут писать строки, поэтому
-- кроме разового перевода есть триггер: он переводит строки в ключи при
-- каждой записи.
--
-- Откат: update reflections r set obstacles = b.obstacles
--          from reflections_obstacles_backup b where b.id = r.id;
--        drop trigger reflections_obstacle_keys on reflections;

begin;

-- 1. Копия до перевода — для отката.
create table if not exists public.reflections_obstacles_backup as
  select id, obstacles, now() as saved_at from public.reflections where obstacles is not null;
alter table public.reflections_obstacles_backup enable row level security;

-- 2. Строка → ключ.
create or replace function public.reflection_obstacle_key(p text)
returns text
language sql
immutable
set search_path = public
as $$
  select case btrim(p)
    when 'Не было сил' then 'no_energy'
    when 'Күш болмады' then 'no_energy'
    when 'No energy' then 'no_energy'
    when 'Отвлёкся на телефон' then 'phone'
    when 'Отвлекал телефон' then 'phone'
    when 'Телефонға алаңдадым' then 'phone'
    when 'Distracted by my phone' then 'phone'
    when 'Не было времени' then 'no_time'
    when 'Уақыт болмады' then 'no_time'
    when 'No time' then 'no_time'
    when 'Забыл' then 'forgot'
    when 'Вылетело из головы' then 'forgot'
    when 'Ұмыттым' then 'forgot'
    when 'Forgot' then 'forgot'
    when 'Не было настроения' then 'no_mood'
    when 'Көңіл күй болмады' then 'no_mood'
    when 'Not in the mood' then 'no_mood'
    else btrim(p)
  end;
$$;

-- Массив целиком: ключи, без пустых и без повторов, порядок сохраняется.
create or replace function public.reflection_obstacle_keys(p text[])
returns text[]
language sql
immutable
set search_path = public
as $$
  select coalesce(array_agg(k order by first_pos), '{}')
  from (
    select public.reflection_obstacle_key(o) as k, min(pos) as first_pos
    from unnest(p) with ordinality as u(o, pos)
    where btrim(coalesce(o, '')) <> ''
    group by 1
  ) x;
$$;

-- 3. Разовый перевод.
update public.reflections
set obstacles = public.reflection_obstacle_keys(obstacles)
where obstacles is not null
  and obstacles is distinct from public.reflection_obstacle_keys(obstacles);

-- 4. Триггер для записей от старых версий приложения.
create or replace function public.reflections_obstacle_keys_trg()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.obstacles is not null then
    new.obstacles := public.reflection_obstacle_keys(new.obstacles);
  end if;
  return new;
end;
$$;

drop trigger if exists reflections_obstacle_keys on public.reflections;
create trigger reflections_obstacle_keys
  before insert or update of obstacles on public.reflections
  for each row execute function public.reflections_obstacle_keys_trg();

commit;

-- Проверка: должны остаться только ключи.
-- select o, count(*) from reflections, unnest(obstacles) o group by 1 order by 2 desc;
