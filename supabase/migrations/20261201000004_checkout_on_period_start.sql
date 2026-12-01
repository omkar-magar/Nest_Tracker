-- Checking out on the first day of a rent period: that bill starts on the check-out day, so it is wholly unused and is
-- voided (anything paid on it becomes credit), the same as any later bill. The "current period" whose unused days are
-- credited is now only one that started before the check-out day. Before, that bill counted as both: the quote
-- credited it twice, and check_out_tenant voided it and then failed adding the adjustment line to it (bill_id null).
-- Both functions are the 20261121000004 versions with only that condition changed.

create or replace function public.checkout_quote(p_booking uuid, p_date date, p_extras jsonb default '[]') returns jsonb
language plpgsql security definer set search_path = public as $$
declare b public.bookings%rowtype; units int; pending int; cur public.bills%rowtype; used int; credit int := 0; rentline int;
  cyc int; notice_given int; shortfall int; notice_charge int; extras int; dep public.security_deposits%rowtype; held int;
  future_paid int; future_unpaid int; bal int; total int; lock_end date;
begin
  select * into b from public.bookings where id = p_booking;
  if not found then raise exception 'Stay not found'; end if;
  perform public.require_manage(b.property_id);
  if p_date is null or p_date < b.check_in then raise exception 'Check-out date must be on or after check-in'; end if;
  units := public.booking_units(b.id);

  -- rent bills that start after the check-out date are not owed
  select coalesce(sum(amount_paid), 0), coalesce(sum(amount - amount_paid) filter (where status = 'unpaid'), 0)
    into future_paid, future_unpaid
  from public.bills where booking_id = b.id and kind = 'rent' and status <> 'void' and period_start >= p_date;

  pending := coalesce((select sum(amount - amount_paid) from public.bills where booking_id = b.id and status = 'unpaid'
                       and not (kind = 'rent' and period_start >= p_date)), 0);

  -- current period: owe only the days stayed
  if b.billing_period = 'month' then
    select * into cur from public.bills where booking_id = b.id and kind = 'rent' and status <> 'void'
      and period_start < p_date and p_date <= period_end order by period_start desc limit 1;
    if found then
      select coalesce(sum(amount), 0), max((meta ->> 'cycle_days')::int) into rentline, cyc
      from public.bill_lines where bill_id = cur.id and kind = 'rent';
      used := round((b.rate * units)::numeric * (p_date - cur.period_start) / coalesce(cyc, cur.period_end - cur.period_start + 1))::int;
      credit := greatest(rentline - used, 0);
    end if;
  end if;

  notice_given := case when b.notice_date is null then 0 else p_date - b.notice_date end;
  shortfall := case when b.billing_period = 'month' then greatest(b.notice_period_days - notice_given, 0) else 0 end;
  notice_charge := round((b.rate * units)::numeric / 30 * shortfall)::int;
  extras := coalesce((select sum((e ->> 'amount')::int) from jsonb_array_elements(coalesce(p_extras, '[]')) e), 0);

  select * into dep from public.security_deposits where booking_id = b.id;
  held := coalesce(dep.received_amount, 0) - coalesce(dep.refund_amount, 0);
  bal := public.credit_balance(b.customer_id);
  total := pending + notice_charge + extras - credit;
  lock_end := (b.check_in + make_interval(months => b.lock_in_months))::date;
  return jsonb_build_object(
    'pending_dues', pending, 'unused_rent_credit', credit, 'future_paid_credit', future_paid,
    'notice_period_days', b.notice_period_days, 'notice_days_given', notice_given, 'notice_shortfall_days', shortfall,
    'notice_charge', notice_charge, 'extras', extras, 'total_due', total,
    'deposit_held', held, 'credit_balance', bal,
    'net', held + bal + future_paid - total,           -- > 0 refund to tenant, < 0 tenant still pays
    'within_lock_in', p_date < lock_end, 'lock_in_ends', lock_end);
end $$;

create or replace function public.check_out_tenant(p_booking uuid, p_date date, p_extras jsonb default '[]', p_refund_mode text default null,
                                        p_refund_reference text default null, p_notes text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare b public.bookings%rowtype; q jsonb; fb uuid; cur public.bills%rowtype; e jsonb; r record; avail_dep int; avail_credit int;
  use int; pay_id uuid; deds jsonb := '[]'; refund int; dep public.security_deposits%rowtype; payable int; cyc int; used int; rentline int;
  units int;
begin
  select * into b from public.bookings where id = p_booking for update;
  if not found or b.status <> 'active' then raise exception 'Only an active stay can be checked out'; end if;
  q := public.checkout_quote(p_booking, p_date, p_extras);
  units := public.booking_units(b.id);

  -- 1. future periods: void unpaid ones, credit what was paid
  for r in select * from public.bills where booking_id = b.id and kind = 'rent' and status <> 'void' and period_start >= p_date loop
    if r.amount_paid > 0 then
      insert into public.tenant_credits (customer_id, booking_id, amount, reason, bill_id)
      values (b.customer_id, b.id, r.amount_paid, 'Unused rent ' || r.invoice_no, r.id);
    end if;
    update public.bills set status = 'void', notes = notes || ' Voided at check-out' where id = r.id;
  end loop;

  -- 2. current period: reduce to the days stayed (adjustment line on the invoice; surplus becomes credit)
  if (q ->> 'unused_rent_credit')::int > 0 then
    select * into cur from public.bills where booking_id = b.id and kind = 'rent' and status <> 'void'
      and period_start < p_date and p_date <= period_end order by period_start desc limit 1;
    insert into public.bill_lines (bill_id, kind, description, amount, reason, created_by)
    values (cur.id, 'adjustment', 'Unused days after check-out on ' || to_char(p_date, 'DD Mon'),
            -(q ->> 'unused_rent_credit')::int, 'Check-out', auth.uid());
  end if;

  -- 3. final bill: notice shortfall + extras
  if (q ->> 'notice_charge')::int > 0 or (q ->> 'extras')::int > 0 then
    insert into public.bills (booking_id, customer_id, kind, description, amount, due_date)
    values (b.id, b.customer_id, 'final', 'Final settlement', 0, p_date) returning id into fb;
    if (q ->> 'notice_charge')::int > 0 then
      insert into public.bill_lines (bill_id, kind, description, amount, created_by)
      values (fb, 'notice_shortfall', 'Notice period shortfall (' || (q ->> 'notice_shortfall_days') || ' days)', (q ->> 'notice_charge')::int, auth.uid());
    end if;
    for e in select * from jsonb_array_elements(coalesce(p_extras, '[]')) loop
      if coalesce((e ->> 'amount')::int, 0) > 0 then
        insert into public.bill_lines (bill_id, kind, description, amount, created_by)
        values (fb, coalesce(nullif(e ->> 'kind', ''), 'damage'), coalesce(nullif(e ->> 'description', ''), 'Charge'), (e ->> 'amount')::int, auth.uid());
      end if;
    end loop;
  end if;

  -- 4. settle open bills from credit first, then the deposit
  for r in select * from public.bills where booking_id = b.id and status = 'unpaid' order by due_date loop
    perform public.apply_credit(r.id);
  end loop;
  select * into dep from public.security_deposits where booking_id = b.id for update;
  avail_dep := coalesce(dep.received_amount, 0) - coalesce(dep.refund_amount, 0);
  for r in select * from public.bills where booking_id = b.id and status = 'unpaid' order by due_date loop
    exit when avail_dep <= 0;
    use := least(avail_dep, r.amount - r.amount_paid);
    insert into public.payments (bill_id, customer_id, amount, provider, notes, recorded_by)
    values (r.id, r.customer_id, use, 'deposit', 'Deducted from security deposit', auth.uid()) returning id into pay_id;
    perform public.apply_payment_result(pay_id, 'succeeded', 'deposit_' || pay_id);
    deds := deds || jsonb_build_object('description', r.description, 'amount', use, 'bill_id', r.id);
    avail_dep := avail_dep - use;
  end loop;

  -- 5. what is left: refund (deposit leftover + remaining credit) or payable
  avail_credit := public.credit_balance(b.customer_id);
  refund := avail_dep + greatest(avail_credit, 0);
  if avail_credit > 0 then
    insert into public.tenant_credits (customer_id, booking_id, amount, reason, created_by)
    values (b.customer_id, b.id, -avail_credit, 'Refunded at check-out', auth.uid());
  end if;
  payable := coalesce((select sum(amount - amount_paid) from public.bills where booking_id = b.id and status = 'unpaid'), 0);
  if dep.id is not null then
    update public.security_deposits set deductions = deds, refund_amount = refund_amount + avail_dep,
      refunded_on = case when refund > 0 then p_date end, refund_mode = p_refund_mode, refund_reference = p_refund_reference,
      notes = coalesce(p_notes, ''),
      status = case when coalesce(received_amount, 0) = 0 then status
                    when jsonb_array_length(deds) = 0 then 'refunded'
                    when avail_dep > 0 then 'partially_refunded' else 'adjusted' end
    where id = dep.id;
  end if;

  update public.bookings set status = 'completed', actual_checkout = p_date, expected_checkout = coalesce(expected_checkout, p_date)
  where id = b.id;
  update public.booking_beds set active = false where booking_id = b.id and active;
  update public.recurring_charges set active = false where booking_id = b.id;
  update public.agreements set status = 'terminated' where booking_id = b.id and status in ('sent', 'active');
  perform public.notify(b.customer_id, array['in_app', 'email'], 'checkout', 'Check-out settlement',
    'Your check-out on ' || to_char(p_date, 'DD Mon YYYY') || ' is complete. Refund: Rs ' || refund ||
    case when payable > 0 then '. Still payable: Rs ' || payable else '' end || '.', '/account', 'checkout:' || b.id, 'booking', b.id::text);
  perform public.log_activity('tenant.checked_out', 'booking', b.id::text,
    jsonb_build_object('date', p_date, 'refund', refund, 'payable', payable));
  return q || jsonb_build_object('refund', refund, 'payable', payable, 'deductions', deds);
end $$;
