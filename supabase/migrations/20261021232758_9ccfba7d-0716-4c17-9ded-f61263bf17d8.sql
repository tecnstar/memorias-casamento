create extension if not exists pgcrypto with schema extensions;

create or replace function public.touch_updated_at() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end $$;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique,
  created_at timestamptz not null default now()
);
grant select on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;
create policy "own profile" on public.profiles for select to authenticated using (id = auth.uid());

create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles(id, username) values (new.id, lower(split_part(new.email, '@', 1))) on conflict do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
insert into public.profiles(id, username) select id, lower(split_part(email,'@',1)) from auth.users on conflict do nothing;

create table public.galleries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  slug text not null unique default encode(extensions.gen_random_bytes(12), 'hex'),
  title text not null check (char_length(title) between 1 and 120),
  description text check (char_length(description) <= 1000),
  background_image_path text,
  password_hash text,
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.galleries(owner_id);
create trigger galleries_touch before update on public.galleries for each row execute function public.touch_updated_at();
grant select, insert, update, delete on public.galleries to authenticated;
grant all on public.galleries to service_role;
alter table public.galleries enable row level security;
create policy "owner select" on public.galleries for select to authenticated using (owner_id = auth.uid());
create policy "owner insert" on public.galleries for insert to authenticated with check (owner_id = auth.uid());
create policy "owner update" on public.galleries for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "owner delete" on public.galleries for delete to authenticated using (owner_id = auth.uid());
-- password_hash is only written via set_gallery_password
revoke update (password_hash) on public.galleries from authenticated;
revoke insert (password_hash) on public.galleries from authenticated;

create table public.photos (
  id uuid primary key default gen_random_uuid(),
  gallery_id uuid not null references public.galleries(id) on delete cascade,
  storage_path text not null unique,
  uploader_name text not null check (char_length(uploader_name) between 1 and 60),
  created_at timestamptz not null default now()
);
create index on public.photos(gallery_id, created_at);
grant select, delete on public.photos to authenticated;
grant all on public.photos to service_role;
alter table public.photos enable row level security;
create policy "owner photos select" on public.photos for select to authenticated using (exists (select 1 from public.galleries g where g.id = gallery_id and g.owner_id = auth.uid()));
create policy "owner photos delete" on public.photos for delete to authenticated using (exists (select 1 from public.galleries g where g.id = gallery_id and g.owner_id = auth.uid()));

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid not null references public.photos(id) on delete cascade,
  author_name text not null check (char_length(author_name) between 1 and 60),
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index on public.comments(photo_id, created_at);
grant select, delete on public.comments to authenticated;
grant all on public.comments to service_role;
alter table public.comments enable row level security;
create policy "owner comments select" on public.comments for select to authenticated using (exists (select 1 from public.photos p join public.galleries g on g.id = p.gallery_id where p.id = photo_id and g.owner_id = auth.uid()));
create policy "owner comments delete" on public.comments for delete to authenticated using (exists (select 1 from public.photos p join public.galleries g on g.id = p.gallery_id where p.id = photo_id and g.owner_id = auth.uid()));

create table public.reactions (
  id uuid primary key default gen_random_uuid(),
  photo_id uuid not null references public.photos(id) on delete cascade,
  visitor_id text not null check (char_length(visitor_id) between 8 and 64),
  created_at timestamptz not null default now(),
  unique (photo_id, visitor_id)
);
grant all on public.reactions to service_role;
alter table public.reactions enable row level security;

create table public.gallery_sessions (
  token_hash text primary key,
  gallery_id uuid not null references public.galleries(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index on public.gallery_sessions(gallery_id);
grant all on public.gallery_sessions to service_role;
alter table public.gallery_sessions enable row level security;

create table public.password_attempts (
  id bigserial primary key,
  gallery_id uuid not null references public.galleries(id) on delete cascade,
  ip text not null,
  created_at timestamptz not null default now()
);
create index on public.password_attempts(gallery_id, ip, created_at);
grant all on public.password_attempts to service_role;
grant usage, select on sequence public.password_attempts_id_seq to service_role;
alter table public.password_attempts enable row level security;

create or replace function public.set_gallery_password(_gallery_id uuid, _password text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not exists (select 1 from galleries where id = _gallery_id and owner_id = auth.uid()) then
    raise exception 'not allowed';
  end if;
  update galleries set password_hash = case when coalesce(_password,'') = '' then null else crypt(_password, gen_salt('bf', 10)) end
  where id = _gallery_id;
end $$;
revoke all on function public.set_gallery_password(uuid, text) from public, anon;
grant execute on function public.set_gallery_password(uuid, text) to authenticated;

create or replace function public.check_gallery_password(_gallery_id uuid, _password text) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select coalesce((select password_hash is null or password_hash = crypt(_password, password_hash) from galleries where id = _gallery_id), false)
$$;
revoke all on function public.check_gallery_password(uuid, text) from public, anon, authenticated;
grant execute on function public.check_gallery_password(uuid, text) to service_role;

-- owner-safe listing without exposing the hash
create or replace view public.owner_galleries with (security_invoker = true) as
  select id, owner_id, slug, title, description, background_image_path, is_published, created_at, updated_at,
         (password_hash is not null) as has_password
  from public.galleries;
grant select on public.owner_galleries to authenticated;
revoke select (password_hash) on public.galleries from authenticated;

-- storage: private bucket "media"; covers/<uid>/... writable by that owner. All reads via server-signed URLs.
create policy "owner cover insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = 'covers' and (storage.foldername(name))[2] = auth.uid()::text);
create policy "owner cover delete" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = 'covers' and (storage.foldername(name))[2] = auth.uid()::text);
create policy "owner cover select" on storage.objects for select to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = 'covers' and (storage.foldername(name))[2] = auth.uid()::text);