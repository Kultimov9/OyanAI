-- Сессии таймера привычки: сколько человек реально отсидел.
--
-- До этого фактические минуты были только в событиях (events.timer_completed),
-- а не в данных. Строка создаётся при «Старт» и закрывается в конце:
--   completed = true  — таймер досижен (привычка засчитана);
--   completed = false — отложено, пропущено или брошено (actual_sec — сколько успел).
-- overtime_sec — «Ещё 5 минут» после завершения (счёт вверх).
--
-- id генерирует приложение: без сети запись ждёт в очереди и отправляется
-- повторно (upsert), дубля не будет.
--
-- Приложение пишет сюда и до применения миграции: ошибки «нет таблицы»
-- молча игнорируются, на работу таймера это не влияет.

create table if not exists public.habit_sessions (
  id           uuid primary key,
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  habit_id     uuid references public.habits(id) on delete set null,
  started_at   timestamptz not null,
  planned_sec  int not null check (planned_sec > 0),
  actual_sec   int check (actual_sec >= 0),
  overtime_sec int not null default 0 check (overtime_sec >= 0),
  completed    boolean not null default false,
  source       text not null check (source in ('home', 'wake', 'reengage', 'challenge', 'onboarding')),
  ended_at     timestamptz,
  created_at   timestamptz not null default now()
);

create index if not exists habit_sessions_user_started
  on public.habit_sessions (user_id, started_at desc);

alter table public.habit_sessions enable row level security;

drop policy if exists habit_sessions_select on public.habit_sessions;
create policy habit_sessions_select on public.habit_sessions
  for select using (user_id = auth.uid());

drop policy if exists habit_sessions_insert on public.habit_sessions;
create policy habit_sessions_insert on public.habit_sessions
  for insert with check (user_id = auth.uid());

drop policy if exists habit_sessions_update on public.habit_sessions;
create policy habit_sessions_update on public.habit_sessions
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Удаления нет: строки уходят вместе с аккаунтом (on delete cascade).
