revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.set_gallery_password(uuid, text) from public, anon, authenticated;
grant execute on function public.set_gallery_password(uuid, text) to service_role;
create or replace function public.set_gallery_password(_gallery_id uuid, _password text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  update galleries set password_hash = case when coalesce(_password,'') = '' then null else crypt(_password, gen_salt('bf', 10)) end
  where id = _gallery_id;
end $$;
revoke execute on function public.set_gallery_password(uuid, text) from public, anon, authenticated;