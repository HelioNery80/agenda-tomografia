-- Agenda de tomografia — configuração do banco no Supabase.
-- Rode este arquivo inteiro uma vez em: Supabase → SQL Editor → New query → Run.
-- Ele cria as tabelas, as regras de acesso (RLS), as funções e o bucket privado de anexos.

-- ---------- tabelas ----------
create table if not exists public.perfis (
  user_id uuid primary key references auth.users(id) on delete cascade,
  login text not null unique,
  nome text not null,
  papel text not null check (papel in ('admin','recepcao','medico','tecnico','consulta')),
  crm text not null default '',
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  criado_por text not null default '',
  trocar_senha boolean not null default false
);
alter table public.perfis add column if not exists trocar_senha boolean not null default false;

create table if not exists public.docs (
  path text primary key,
  col text not null,
  id text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  lease_holder text,
  lease_until timestamptz
);
alter table public.docs replica identity full;
create index if not exists docs_col_idx on public.docs (col);
create index if not exists docs_col_date_idx on public.docs (col, (data->>'date'));

-- Acesso pela API (necessário quando o projeto não concede acesso automático a tabelas novas)
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.docs to authenticated;
grant select on public.perfis to authenticated;

-- ---------- quem é quem ----------
create or replace function public.papel_atual() returns text
language sql stable security definer set search_path = public as $$
  select papel from public.perfis where user_id = auth.uid() and ativo
$$;

create or replace function public.eh_ativo() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfis where user_id = auth.uid() and ativo)
$$;

create or replace function public.tem_usuarios() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfis)
$$;

-- ---------- RLS: ninguém sem perfil ativo lê ou grava nada ----------
alter table public.perfis enable row level security;
alter table public.docs enable row level security;

drop policy if exists perfis_ler on public.perfis;
create policy perfis_ler on public.perfis for select to authenticated
  using (user_id = auth.uid() or public.eh_ativo());

drop policy if exists docs_ler on public.docs;
create policy docs_ler on public.docs for select to authenticated using (public.eh_ativo());

drop policy if exists docs_inserir on public.docs;
create policy docs_inserir on public.docs for insert to authenticated
  with check (public.papel_atual() in ('admin','recepcao','medico','tecnico')
              and (col <> 'bloqueios' or public.papel_atual() = 'admin'));

drop policy if exists docs_alterar on public.docs;
create policy docs_alterar on public.docs for update to authenticated
  using (public.papel_atual() in ('admin','recepcao','medico','tecnico') and (col <> 'bloqueios' or public.papel_atual() = 'admin'))
  with check (public.papel_atual() in ('admin','recepcao','medico','tecnico') and (col <> 'bloqueios' or public.papel_atual() = 'admin'));

drop policy if exists docs_apagar on public.docs;
create policy docs_apagar on public.docs for delete to authenticated
  using (public.papel_atual() in ('admin','recepcao') and (col <> 'bloqueios' or public.papel_atual() = 'admin'));

-- ---------- funções da agenda ----------
-- Trava curta de um horário (só um usuário por vez consegue pegar)
create or replace function public.acquire_lease(p_path text, p_holder text, p_ttl_ms integer) returns boolean
language plpgsql security definer set search_path = public as $$
declare ok boolean;
begin
  if public.papel_atual() not in ('admin','recepcao','medico','tecnico') then return false; end if;
  insert into public.docs (path, col, id, data, lease_holder, lease_until)
  values (p_path, left(p_path, length(p_path) - position('/' in reverse(p_path))), split_part(p_path, '/', -1), '{}'::jsonb,
          p_holder, now() + make_interval(secs => greatest(1, least(p_ttl_ms, 600000)) / 1000.0))
  on conflict (path) do update
    set lease_holder = excluded.lease_holder, lease_until = excluded.lease_until
    where public.docs.lease_until is null or public.docs.lease_until < now() or public.docs.lease_holder = excluded.lease_holder
  returning true into ok;
  return coalesce(ok, false);
end $$;

-- Atualização parcial de um documento
create or replace function public.doc_merge(p_path text, p_patch jsonb) returns void
language plpgsql security invoker set search_path = public as $$
begin
  update public.docs set data = data || p_patch, updated_at = now() where path = p_path;
  if not found then raise exception 'documento não existe'; end if;
end $$;

-- ---------- usuários ----------
-- Primeiro acesso: quem cria a primeira conta vira administrador (só funciona com a tabela vazia)
create or replace function public.bootstrap_admin(p_login text, p_nome text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sem sessão'; end if;
  if exists (select 1 from public.perfis) then raise exception 'já existe administrador'; end if;
  insert into public.perfis (user_id, login, nome, papel, criado_por) values (auth.uid(), lower(p_login), p_nome, 'admin', 'primeiro acesso');
end $$;

create or replace function public.admin_criar_perfil(p_user uuid, p_login text, p_nome text, p_papel text, p_crm text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.papel_atual() is distinct from 'admin' then raise exception 'apenas administradores'; end if;
  insert into public.perfis (user_id, login, nome, papel, crm, criado_por, trocar_senha)
  values (p_user, lower(p_login), p_nome, p_papel, coalesce(p_crm, ''), (select login from public.perfis where user_id = auth.uid()), true);
end $$;

create or replace function public.admin_atualizar_perfil(p_user uuid, p_papel text, p_ativo boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.papel_atual() is distinct from 'admin' then raise exception 'apenas administradores'; end if;
  if p_user = auth.uid() then raise exception 'não é possível alterar o próprio papel'; end if;
  update public.perfis set papel = p_papel, ativo = p_ativo where user_id = p_user;
end $$;

create or replace function public.admin_senha(p_user uuid, p_senha text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if public.papel_atual() is distinct from 'admin' and p_user <> auth.uid() then raise exception 'apenas administradores'; end if;
  if length(p_senha) < 8 then raise exception 'senha curta'; end if;
  update auth.users set encrypted_password = extensions.crypt(p_senha, extensions.gen_salt('bf')), updated_at = now() where id = p_user;
  update public.perfis set trocar_senha = (p_user <> auth.uid()) where user_id = p_user;
end $$;

-- O próprio usuário avisa que já trocou a senha inicial
create or replace function public.senha_trocada() returns void
language sql security definer set search_path = public as $$
  update public.perfis set trocar_senha = false where user_id = auth.uid()
$$;
grant execute on function public.senha_trocada() to authenticated;

create or replace function public.admin_excluir(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.papel_atual() is distinct from 'admin' then raise exception 'apenas administradores'; end if;
  if p_user = auth.uid() then raise exception 'não é possível excluir a si mesmo'; end if;
  delete from auth.users where id = p_user;
end $$;

revoke all on function public.bootstrap_admin(text, text) from anon;
revoke all on function public.admin_criar_perfil(uuid, text, text, text, text) from anon;
revoke all on function public.admin_atualizar_perfil(uuid, text, boolean) from anon;
revoke all on function public.admin_senha(uuid, text) from anon;
revoke all on function public.admin_excluir(uuid) from anon;
revoke all on function public.acquire_lease(text, text, integer) from anon;
grant execute on function public.tem_usuarios() to anon, authenticated;
grant execute on function public.eh_ativo(), public.papel_atual() to authenticated;
grant execute on function public.acquire_lease(text, text, integer), public.doc_merge(text, jsonb), public.bootstrap_admin(text, text),
  public.admin_criar_perfil(uuid, text, text, text, text), public.admin_atualizar_perfil(uuid, text, boolean),
  public.admin_senha(uuid, text), public.admin_excluir(uuid) to authenticated;

-- ---------- tempo real ----------
do $$ begin
  alter publication supabase_realtime add table public.docs;
exception when duplicate_object then null; end $$;

-- ---------- anexos (bucket privado) ----------
insert into storage.buckets (id, name, public) values ('anexos', 'anexos', false)
on conflict (id) do nothing;

drop policy if exists anexos_ler on storage.objects;
create policy anexos_ler on storage.objects for select to authenticated
  using (bucket_id = 'anexos' and public.eh_ativo());

drop policy if exists anexos_enviar on storage.objects;
create policy anexos_enviar on storage.objects for insert to authenticated
  with check (bucket_id = 'anexos' and public.papel_atual() in ('admin','recepcao','medico','tecnico'));

drop policy if exists anexos_apagar on storage.objects;
create policy anexos_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'anexos' and public.papel_atual() in ('admin','recepcao','medico','tecnico'));
