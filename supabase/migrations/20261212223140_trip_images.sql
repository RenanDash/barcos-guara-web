insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'trip-images',
  'trip-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public can read trip images" on storage.objects;
create policy "Public can read trip images"
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'trip-images');

drop policy if exists "Managers can upload their trip images" on storage.objects;
create policy "Managers can upload their trip images"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'trip-images'
    and (storage.foldername(name))[1] is not null
    and public.is_manager_for((storage.foldername(name))[1])
  );

drop policy if exists "Managers can delete their trip images" on storage.objects;
create policy "Managers can delete their trip images"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'trip-images'
    and (storage.foldername(name))[1] is not null
    and public.is_manager_for((storage.foldername(name))[1])
  );
