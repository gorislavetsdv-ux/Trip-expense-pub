-- Supabase: подготовка таблицы для приложения «Учёт затрат на выезд»
--
-- 1. Создайте проект на supabase.com (бесплатный тариф достаточен).
-- 2. Слева: SQL Editor → New query → вставьте этот скрипт целиком → Run.
-- 3. Settings (шестерёнка) → API:
--    - Project URL        — это «Адрес проекта» в приложении;
--    - ключ "anon public" — это «anon public-ключ».
-- 4. В приложении: кнопка «Онлайн» → введите адрес, ключ и придумайте
--    «код поездки» (произвольное слово, например valday-2026-x7k2).
--    Этот же код вводят остальные участники, чтобы видеть ту же базу.

create table if not exists trip_expenses (
  id         text primary key,           -- код поездки
  data       jsonb,                      -- состояние приложения (одна запись)
  updated_at timestamptz not null default now()
);

-- updated_at всегда ставит сервер (своими часами) — сравнение версий корректное
create or replace function trip_touch() returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists trip_touch_t on trip_expenses;
create trigger trip_touch_t before insert or update on trip_expenses
for each row execute function trip_touch();

alter table trip_expenses enable row level security;

-- Доступ по anon-ключу для всех, у кого он есть (стандартный публичный ключ).
-- Код поездки выступает адресом записи: кто знает код — тот и видит поездку.
-- Для более строгой защиты позже можно включить Supabase Auth и заменить
-- policy на `to authenticated` с входом по почте.
drop policy if exists "trip_expenses_full" on trip_expenses;
create policy "trip_expenses_full" on trip_expenses
  for all to anon, authenticated
  using (true)
  with check (true);

-- ---------------------------------------------------------------------------
-- Таблица-бэкап архива: каждая запись архива — отдельная строка.
-- Даже если основная запись поездки будет перезаписана неудачной выгрузкой,
-- архив останется здесь, и приложение подтянет его обратно при синхронизации.
create table if not exists trip_expenses_archive (
  id         text primary key,           -- id записи архива (совпадает с trip-expenses-arch-<id>)
  trip_id    text not null,              -- код поездки, к которой привязан бэкап
  data       jsonb,                      -- {entry: сводка, record: полные данные поездки}
  updated_at timestamptz not null default now()
);

drop trigger if exists trip_arch_touch_t on trip_expenses_archive;
create trigger trip_arch_touch_t before insert or update on trip_expenses_archive
for each row execute function trip_touch();

alter table trip_expenses_archive enable row level security;

drop policy if exists "trip_expenses_archive_full" on trip_expenses_archive;
create policy "trip_expenses_archive_full" on trip_expenses_archive
  for all to anon, authenticated
  using (true)
  with check (true);
