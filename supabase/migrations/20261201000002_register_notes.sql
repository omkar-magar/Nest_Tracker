-- Guest register "Notes" tab: things to note down right away that are not a guest in a room yet, e.g. an advance
-- taken before the flat is decided, a cancelled booking whose advance was kept, money to collect, something to
-- confirm. One list per property (wing), grouped by a fixed section. Owner and the property's managers only.

create table public.register_notes (
  id              bigint generated always as identity primary key,
  property_id     text not null references public.properties (id) on delete cascade,
  section         text not null default 'other'
                    check (section in ('no_room', 'cancelled', 'to_collect', 'to_confirm', 'repairs', 'other')),
  title           text not null check (btrim(title) <> ''),     -- person or subject
  contact         text not null default '' check (contact = '' or contact ~ '^[0-9]{10}$'),
  amount          int check (amount >= 0),                       -- advance taken, money owed, ...
  due_on          date,                                          -- expected joining / follow-up date
  body            text not null default '',
  done            boolean not null default false,
  created_by      uuid default auth.uid(),
  created_by_name text not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index register_notes_property_idx on public.register_notes (property_id, done, created_at desc);

create function public.register_notes_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_by_name := coalesce((select full_name from public.profiles where id = auth.uid()), '');
  else
    new.created_by := old.created_by;
    new.created_by_name := old.created_by_name;
    new.created_at := old.created_at;
    new.property_id := old.property_id;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger register_notes_stamp before insert or update on public.register_notes
  for each row execute function public.register_notes_stamp();

alter table public.register_notes enable row level security;
grant select, insert, update, delete on public.register_notes to authenticated;
create policy register_notes_read on public.register_notes for select using (public.can_manage_property(property_id));
create policy register_notes_insert on public.register_notes for insert with check (public.can_manage_property(property_id));
create policy register_notes_update on public.register_notes for update
  using (public.can_manage_property(property_id)) with check (public.can_manage_property(property_id));
create policy register_notes_delete on public.register_notes for delete using (public.can_manage_property(property_id));
revoke all on function public.register_notes_stamp() from public, anon;
