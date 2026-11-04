alter table public.boats
  add column if not exists contact_phone varchar(80) not null default '';
