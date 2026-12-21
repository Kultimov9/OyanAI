-- «Итог дня»: победы над лентой и минуты таймера по дням для экрана
-- рефлексии и сторис дня. Запусти целиком в SQL Editor.
--
-- День — UTC, как у habits.completed_dates и дисциплины (dayKey в
-- supabase/functions/_shared/discipline.ts): итог дня должен сходиться с
-- отметками привычек за тот же день.
--
-- wins    — сколько раз из перехвата выбрано дело вместо ленты (то же, что
--           «chosen» в weekly_wake_stats);
-- minutes — минуты досиженных таймеров: timer_completed.minutes (с этой
--           версии приложения), а у старых событий — длительность привычки,
--           плюс досиженное сверх планки (timer_extended_completed.extra).

create or replace function public.day_stats(p_days int default 31)
returns table (day date, wins int, minutes int)
language sql
stable
security invoker
set search_path = public
as $$
  with e as (
    select
      type,
      payload,
      (
        case
          when (payload->>'at') ~ '^\d{10,16}$' then to_timestamp((payload->>'at')::bigint / 1000.0)
          else created_at
        end at time zone 'UTC'
      )::date as day
    from public.events
    where user_id = auth.uid()
      and created_at > now() - make_interval(days => least(greatest(p_days, 1), 62) + 1)
      and type in (
        'wake_habit_started', 'wake_action_started',
        'timer_completed', 'timer_extended_completed'
      )
  )
  select
    e.day,
    (count(*) filter (where e.type in ('wake_habit_started', 'wake_action_started')))::int as wins,
    coalesce(sum(
      case
        when e.type = 'timer_completed' and (e.payload->>'minutes') ~ '^\d+(\.\d+)?$'
          then (e.payload->>'minutes')::numeric
        when e.type = 'timer_completed'
          then (
            select h.duration from public.habits h
            where h.user_id = auth.uid() and h.id::text = e.payload->>'habitId'
          )
        when e.type = 'timer_extended_completed' and (e.payload->>'extra') ~ '^\d+(\.\d+)?$'
          then (e.payload->>'extra')::numeric
      end
    ), 0)::int as minutes
  from e
  group by 1
  order by 1 desc;
$$;

grant execute on function public.day_stats(int) to authenticated;
