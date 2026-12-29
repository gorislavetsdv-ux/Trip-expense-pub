-- Supabase: подготовка таблицы для приложения «Учёт затрат на выезд»
--
-- 1. Создайте проект на supabase.com и выполните этот скрипт целиком
--    (на VPS: sudo docker exec -i supabase-db psql -U postgres < supabase-setup.sql).
-- 2. Ключ "anon public" — это «anon public-ключ» приложения.
-- 3. В приложении: кнопка «Онлайн» → введите адрес, ключ и придумайте
--    «код поездки» (произвольное слово, например valday-2026-x7k2).
--    Этот же код вводят остальные участники, чтобы видеть ту же базу.
--    Вход: логин и пароль. Пользователей (без регистрации) добавляет владелец
--    проекта:  select trip_add_user('имя', 'пароль');
--    Пароль минимум 8 символов. Существующие пользователи не трогаются: их
--    пароли можно перезаписать той же командой trip_add_user, а хеш старого
--    формата мигрирует на bcrypt автоматически при первом успешном входе.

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
-- Мессенджер: сообщения участников поездки (вкладка «Мессенджер»)
create table if not exists trip_messages (
  id         text primary key,          -- идентификатор сообщения
  trip_id    text not null,             -- код поездки
  author     text,                      -- логин автора
  text       text not null,             -- текст сообщения
  created_at timestamptz not null default now()
);

alter table trip_messages enable row level security;
drop policy if exists trip_messages_full on trip_messages;
create policy trip_messages_full on trip_messages
  for all to anon, authenticated
  using (true)
  with check (true);

create index if not exists trip_messages_trip_idx on trip_messages (trip_id, created_at);

-- ---------------------------------------------------------------------------
-- Пользователи: без регистрации. Учётные записи добавляет владелец проекта.
create extension if not exists pgcrypto;

create table if not exists trip_users (
  login      text primary key,          -- логин (хранится в нижнем регистре)
  pass_hash  text not null,             -- bcrypt(sha256(логин + ':' + пароль)); старые записи в виде sha256-hex мигрируют при первом входе
  note       text,
  updated_at timestamptz not null default now()
);

alter table trip_users enable row level security;
-- Политик нет: таблицу пользователей нельзя читать и менять через REST напрямую —
-- ни приложению, ни кому-либо ещё. Всё только через функции ниже.

-- Журнал неудачных попыток входа (защита от перебора паролей).
create table if not exists trip_auth_attempts (
  id         bigserial primary key,
  login      text not null,             -- логин в нижнем регистре
  ip         text,                      -- x-forwarded-for, если заголовок дошёл
  at         timestamptz not null default now()
);

alter table trip_auth_attempts enable row level security;
-- Политик нет: журнал виден только функциям (security definer), не через REST.

create index if not exists trip_auth_attempts_idx on trip_auth_attempts (login, at);

-- Добавить или сменить пароль пользователя (выполнять под владельцем базы).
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
  if p_password is null or length(trim(p_password)) < 8 then
    raise exception 'Пароль слишком короткий (минимум 8 символов)';
  end if;
  insert into trip_users (login, pass_hash)
  values (lower(trim(p_login)),
          crypt(encode(digest(lower(trim(p_login)) || ':' || p_password, 'sha256'), 'hex'),
                gen_salt('bf', 10)))
  on conflict (login) do update set pass_hash = excluded.pass_hash, updated_at = now();
end;
$$;

-- Проверка входа для приложения: пароль приходит уже хешем (sha256(логин:пароль)),
-- в открытом виде не хранится и не передаётся. Храним bcrypt от этого хеша:
-- утёкшая база не даёт быстрых словарных переборов, а попытки входа лимитируются.
create or replace function trip_check_user(p_login text, p_hash text)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_login   text := lower(coalesce(trim(p_login), ''));
  v_hash    text := coalesce(p_hash, '');
  v_stored  text;
  v_fail    int;
  v_headers jsonb;
  v_ip      text;
begin
  -- IP вызывающего (если PostgREST пробросил заголовки)
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then v_headers := null;
  end;
  v_ip := coalesce(v_headers ->> 'x-forwarded-for', '');

  -- Лимит: не более 10 неудачных попыток за 10 минут на логин (иначе отказ до 15 минут)
  delete from trip_auth_attempts where at < now() - interval '30 minutes';
  select count(*) into v_fail
    from trip_auth_attempts
   where login = v_login and at > now() - interval '10 minutes';
  if v_fail >= 10 then
    raise exception 'Слишком много попыток входа. Повторите через 15 минут';
  end if;

  select pass_hash into v_stored from trip_users where login = v_login;
  if v_stored is null or v_hash = '' then
    perform crypt('x', gen_salt('bf', 8));   -- выравниваем время ответа: не раскрываем существование логина
    if v_stored is not null then
      insert into trip_auth_attempts (login, ip) values (v_login, v_ip);
    end if;
    return false;
  end if;

  if left(v_stored, 2) = '$2' then
    -- bcrypt: сверяем клиентский хеш под сохранённой солью
    if crypt(v_hash, v_stored) = v_stored then
      delete from trip_auth_attempts where login = v_login;   -- успешный вход сбрасывает счётчик
      return true;
    end if;
  elsif v_stored ~ '^[0-9a-f]{64}$' then
    -- старый формат (sha256-hex): сверяем и сразу мигрируем на bcrypt
    if v_stored = v_hash then
      update trip_users
         set pass_hash = crypt(v_hash, gen_salt('bf', 10)), updated_at = now()
       where login = v_login;
      delete from trip_auth_attempts where login = v_login;
      return true;
    end if;
  end if;

  insert into trip_auth_attempts (login, ip) values (v_login, v_ip);
  return false;
end;
$$;

grant execute on function trip_check_user(text, text) to anon, authenticated;
