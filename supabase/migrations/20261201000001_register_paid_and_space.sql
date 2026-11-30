-- Guest register, like the owner's Excel: amounts paid (rent_paid, deposit_paid) next to rent and deposit, and
-- which part of the flat a guest has (space: hall, bedroom, whole flat, unfurnished flat).
-- Statuses follow the amounts: nothing paid = pending, part = partially paid, all = paid. A guest without an amount
-- (everyone before this) keeps a hand-set status. Picking a status by hand also moves the amount (paid fills it,
-- pending empties it), so the status menu and Extend stay keep working. Space sets the alone-in-room type:
-- hall / bedroom = PG bed, whole / unfurnished flat = rented.

alter table public.register_guests
  add column rent_paid    int check (rent_paid >= 0),
  add column deposit_paid int check (deposit_paid >= 0),
  add column space        text check (space in ('hall', 'bedroom', 'flat', 'unfurnished_flat'));

create function public.paid_status(p_amount int, p_paid int) returns text
language sql immutable as $$
  select case when p_amount is null then case when p_paid > 0 then 'partially_paid' else 'pending' end
              when p_amount = 0 then 'not_applicable'
              when p_paid >= p_amount then 'paid'
              when p_paid > 0 then 'partially_paid'
              else 'pending' end
$$;

create function public.register_paid() returns trigger
language plpgsql as $$
begin
  -- a status picked by hand while the amount stayed the same: the amount follows it
  if tg_op = 'UPDATE' and new.rent_status is distinct from old.rent_status and new.rent_paid is not distinct from old.rent_paid then
    if new.rent_status = 'paid' then new.rent_paid := new.rent;
    elsif new.rent_status = 'pending' then new.rent_paid := 0;
    elsif new.rent_status in ('not_updated', 'not_applicable') then new.rent_paid := null;
    end if;
  elsif new.rent_paid is not null then
    new.rent_status := public.paid_status(new.rent, new.rent_paid);
  end if;
  if tg_op = 'UPDATE' and new.deposit_status is distinct from old.deposit_status and new.deposit_paid is not distinct from old.deposit_paid then
    if new.deposit_status = 'paid' then new.deposit_paid := new.deposit;
    elsif new.deposit_status = 'pending' then new.deposit_paid := 0;
    elsif new.deposit_status in ('not_updated', 'not_applicable') then new.deposit_paid := null;
    end if;
  elsif new.deposit_paid is not null then
    new.deposit_status := public.paid_status(new.deposit, new.deposit_paid);
  end if;
  if new.space is not null and (tg_op = 'INSERT' or new.space is distinct from old.space) then
    new.room_type := case when new.space in ('hall', 'bedroom') then 'pg' else 'rented' end;
  end if;
  return new;
end $$;
create trigger register_guests_paid before insert or update on public.register_guests
  for each row execute function public.register_paid();

-- the new keys may be set from the app (change links, imports)
create or replace function public.register_fields(p jsonb, p_allow_checkout boolean default false) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(coalesce(p, '{}'::jsonb)) as e(k, v)
  where k = any (array['room_no', 'name', 'contact', 'rent', 'deposit', 'rent_status', 'deposit_status',
                       'check_in', 'expected_checkout', 'notes', 'rent_paid', 'deposit_paid', 'space']
                 || case when p_allow_checkout then array['checked_out_on', 'checkout_note'] else '{}'::text[] end)
$$;

create or replace function public.register_apply(p_property text, p_ops jsonb, p_import boolean default false) returns int
language plpgsql security definer set search_path = public as $$
declare
  op jsonb; f jsonb; g public.register_guests; a public.register_guests; n int := 0; v_order numeric; v_next numeric;
begin
  perform public.require_manage(p_property);
  if jsonb_typeof(p_ops) is distinct from 'array' then raise exception 'Changes must be a list'; end if;
  if jsonb_array_length(p_ops) > 500 then raise exception 'Too many changes at once (500 max)'; end if;
  for op in select * from jsonb_array_elements(p_ops) loop
    n := n + 1;
    if op ->> 'op' = 'add' then
      f := public.register_fields(op -> 'set', p_import);
      if coalesce(f ->> 'room_no', '') = '' then raise exception 'Change %: room is required', n; end if;
      select coalesce(max(sort_order), 0) + 1 into v_order from public.register_guests where property_id = p_property;
      if op ? 'after' then
        select * into a from public.register_guests where id = (op ->> 'after')::bigint and property_id = p_property;
        if found and a.room_no = f ->> 'room_no' then
          select min(sort_order) into v_next from public.register_guests
          where property_id = p_property and room_no = a.room_no and sort_order > a.sort_order;
          v_order := case when v_next is null then a.sort_order + 1 else (a.sort_order + v_next) / 2 end;
        end if;
      end if;
      g := jsonb_populate_record(null::public.register_guests,
             f || jsonb_build_object('property_id', p_property, 'sort_order', v_order));
      insert into public.register_guests (property_id, room_no, sort_order, name, contact, rent, deposit, rent_status,
        deposit_status, check_in, expected_checkout, checked_out_on, checkout_note, notes, rent_paid, deposit_paid, space)
      values (p_property, g.room_no, g.sort_order, coalesce(g.name, ''), coalesce(g.contact, ''), g.rent, g.deposit,
        coalesce(g.rent_status, 'not_updated'), coalesce(g.deposit_status, 'not_updated'), g.check_in,
        g.expected_checkout, g.checked_out_on, coalesce(g.checkout_note, ''), coalesce(g.notes, ''),
        g.rent_paid, g.deposit_paid, g.space);
    elsif op ->> 'op' = 'update' then
      select * into g from public.register_guests where id = (op ->> 'id')::bigint and property_id = p_property for update;
      if not found then raise exception 'Change %: guest not found', n; end if;
      g := jsonb_populate_record(g, public.register_fields(op -> 'set'));
      update public.register_guests set room_no = g.room_no, name = coalesce(g.name, ''), contact = coalesce(g.contact, ''),
        rent = g.rent, deposit = g.deposit, rent_status = g.rent_status, deposit_status = g.deposit_status,
        check_in = g.check_in, expected_checkout = g.expected_checkout, notes = coalesce(g.notes, ''),
        rent_paid = g.rent_paid, deposit_paid = g.deposit_paid, space = g.space
      where id = g.id;
    elsif op ->> 'op' = 'checkout' then
      if not exists (select 1 from public.register_guests where id = (op ->> 'id')::bigint and property_id = p_property) then
        raise exception 'Change %: guest not found', n;
      end if;
      perform public.register_checkout((op ->> 'id')::bigint, coalesce((op ->> 'date')::date, current_date), coalesce(op ->> 'note', ''));
    else
      raise exception 'Change %: unknown change "%"', n, op ->> 'op';
    end if;
  end loop;
  return n;
end $$;

-- undo brings the amounts and space back too
create or replace function public.register_restore(p_history bigint) returns void
language plpgsql security definer set search_path = public as $$
declare h public.register_history; o public.register_guests;
begin
  select * into h from public.register_history where id = p_history;
  if not found then raise exception 'History entry not found'; end if;
  perform public.require_manage(h.property_id);
  if h.op = 'INSERT' then
    delete from public.register_guests where id = h.guest_id;
    return;
  end if;
  o := jsonb_populate_record(null::public.register_guests, h.old_row);
  if o.property_id is distinct from h.property_id then raise exception 'History entry does not match its property'; end if;
  insert into public.register_guests as g (id, property_id, room_no, sort_order, name, contact, rent, deposit, rent_status,
    deposit_status, check_in, expected_checkout, checked_out_on, checkout_note, notes, created_at, customer_id, due_date, room_type,
    rent_paid, deposit_paid, space)
  values (o.id, o.property_id, o.room_no, o.sort_order, o.name, o.contact, o.rent, o.deposit, o.rent_status,
    o.deposit_status, o.check_in, o.expected_checkout, o.checked_out_on, o.checkout_note, o.notes, o.created_at,
    o.customer_id, o.due_date, coalesce(o.room_type, 'rented'), o.rent_paid, o.deposit_paid, o.space)
  on conflict (id) do update set room_no = excluded.room_no, sort_order = excluded.sort_order, name = excluded.name,
    contact = excluded.contact, rent = excluded.rent, deposit = excluded.deposit, rent_status = excluded.rent_status,
    deposit_status = excluded.deposit_status, check_in = excluded.check_in, expected_checkout = excluded.expected_checkout,
    checked_out_on = excluded.checked_out_on, checkout_note = excluded.checkout_note, notes = excluded.notes,
    customer_id = excluded.customer_id, due_date = excluded.due_date, room_type = excluded.room_type,
    rent_paid = excluded.rent_paid, deposit_paid = excluded.deposit_paid, space = excluded.space
  where g.property_id = excluded.property_id;
end $$;

revoke all on function public.paid_status(int, int), public.register_paid() from public, anon;
