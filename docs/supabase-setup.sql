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
--    Вход: логин и пароль. Пользователей (без регистрации) добавляет владелец
--    проекта в SQL Editor:  select trip_add_user('имя', 'пароль');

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

-- ---------------------------------------------------------------------------
-- Пользователи: без регистрации. Учётные записи добавляет владелец проекта.
create extension if not exists pgcrypto;

create table if not exists trip_users (
  login      text primary key,          -- логин (хранится в нижнем регистре)
  pass_hash  text not null,             -- sha256(логин + ':' + пароль) в hex
  note       text,
  updated_at timestamptz not null default now()
);

alter table trip_users enable row level security;
-- Политик нет: таблицу пользователей нельзя читать и менять через REST напрямую —
-- ни приложению, ни кому-либо ещё. Всё только через функции ниже.

-- Добавить или сменить пароль пользователя (выполнять в SQL Editor под владельцем).
create or replace function trip_add_user(p_login text, p_password text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if p_login is null or length(trim(p_login)) < 2 then
    raise exception 'Логин слишком короткий (минимум 2 символа)';
  end if;
  if p_password is null or length(p_password) < 4 then
    raise exception 'Пароль слишком короткий (минимум 4 символа)';
  end if;
  insert into trip_users (login, pass_hash)
  values (lower(trim(p_login)), encode(digest(lower(trim(p_login)) || ':' || p_password, 'sha256'), 'hex'))
  on conflict (login) do update set pass_hash = excluded.pass_hash, updated_at = now();
end;
$$;

-- Проверка входа для приложения: пароль приходит уже хешем (sha256(логин:пароль)),
-- в открытом виде не хранится и не передаётся.
create or replace function trip_check_user(p_login text, p_hash text)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1 from trip_users
    where login = lower(coalesce(trim(p_login), ''))
      and pass_hash = p_hash
  );
$$;

grant execute on function trip_check_user(text, text) to anon, authenticated;

