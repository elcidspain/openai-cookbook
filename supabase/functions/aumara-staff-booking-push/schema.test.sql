-- Run only against an ephemeral test database.
insert into public.aumara_staff_push_devices(device_id,endpoint,p256dh,auth,lease_until)
values ('synthetic-active','https://fcm.googleapis.com/test-active','test','test',now()+interval '1 day'),
       ('synthetic-expired','https://fcm.googleapis.com/test-expired','test','test',now()-interval '1 day');
do $$
declare event jsonb:='{"booking_id":12345,"property_id":324882,"room_id":674465,"arrival":"2030-01-02","departure":"2030-01-03","guests":2,"booked_at":"2026-11-27T12:01:00Z","status":"confirmed"}';
begin
  if not public.aumara_staff_push_ingest(event) then raise exception 'first ingest failed'; end if;
  if public.aumara_staff_push_ingest(event) then raise exception 'duplicate event created'; end if;
  if (select count(*) from public.aumara_staff_push_outbox)<>1 then raise exception 'duplicate or expired device included'; end if;
  if (select count(*) from public.aumara_staff_push_claim(12345,'00000000-0000-0000-0000-000000000001'))<>1 then raise exception 'claim failed'; end if;
  if (select count(*) from public.aumara_staff_push_claim(12345,'00000000-0000-0000-0000-000000000002'))<>0 then raise exception 'double claim'; end if;
  if has_table_privilege('anon','public.aumara_staff_push_devices','select') then raise exception 'anonymous subscription access'; end if;
  if has_table_privilege('authenticated','public.aumara_staff_push_config','select') then raise exception 'private config exposed'; end if;
  if has_function_privilege('authenticated','public.aumara_staff_push_ingest(jsonb)','execute') then raise exception 'ingestion RPC exposed'; end if;
end $$;

-- Cancellations, reinstatement and several devices. Same ephemeral database as above.
do $$
declare lease uuid:='00000000-0000-0000-0000-00000000000a'; claimed jsonb;
  event jsonb:='{"booking_id":777,"property_id":324882,"room_id":674466,"arrival":"2030-02-02","departure":"2030-02-05","guests":4,"booked_at":"2026-12-01T10:00:00Z","status":"confirmed"}';
begin
  -- Two phones of the team are subscribed at once.
  perform public.aumara_staff_push_subscribe('phone-a','https://fcm.googleapis.com/a','k','a',now()+interval '7 days');
  perform public.aumara_staff_push_subscribe('phone-b','https://web.push.apple.com/b','k','a',now()+interval '7 days');
  if (select count(*) from public.aumara_staff_push_devices where lease_until>now())<>3 then raise exception 'two new devices must sit beside the first'; end if;
  -- The same phone signs in again under a new device id: it takes its endpoint with it instead of failing as a duplicate.
  perform public.aumara_staff_push_subscribe('phone-a2','https://fcm.googleapis.com/a','k2','a2',now()+interval '7 days');
  if exists(select 1 from public.aumara_staff_push_devices where device_id='phone-a') then raise exception 'old row kept the endpoint'; end if;
  if (select p256dh from public.aumara_staff_push_devices where endpoint='https://fcm.googleapis.com/a')<>'k2' then raise exception 'endpoint not moved'; end if;
  -- Renewing a device keeps one row and extends its lease.
  perform public.aumara_staff_push_subscribe('phone-b','https://web.push.apple.com/b','k','a',now()+interval '6 days');
  if (select count(*) from public.aumara_staff_push_devices where device_id='phone-b')<>1 then raise exception 'renewal duplicated a device'; end if;

  if not public.aumara_staff_push_ingest(event) then raise exception 'ingest failed'; end if;
  if (select count(*) from public.aumara_staff_push_outbox where booking_id=777 and kind='booking')<>3 then raise exception 'each live device gets the booking'; end if;
  -- One device already received the booking; the others are still waiting.
  update public.aumara_staff_push_outbox set state='sent',sent_at=now() where booking_id=777 and device_id='phone-b';

  -- A cancellation of a booking Staff never heard of changes nothing.
  if public.aumara_staff_push_cancel(999999) then raise exception 'unknown booking cancelled'; end if;
  if not public.aumara_staff_push_cancel(777) then raise exception 'cancel failed'; end if;
  if public.aumara_staff_push_cancel(777) then raise exception 'cancelled twice'; end if;
  if (select status||':'||(cancelled_at is not null) from public.aumara_staff_booking_events where booking_id=777)<>'cancelled:true' then raise exception 'event not marked cancelled'; end if;
  -- Every live device gets exactly one cancellation, including the one that had the booking; nobody still gets "new booking".
  if (select count(*) from public.aumara_staff_push_outbox where booking_id=777 and kind='cancel' and state='pending' and attempts=0)<>3 then raise exception 'cancellation not queued once per device'; end if;
  if exists(select 1 from public.aumara_staff_push_outbox where booking_id=777 and kind='booking') then raise exception 'stale new-booking delivery left'; end if;
  select public.aumara_staff_push_claim(777,lease) into claimed;
  if claimed->>'kind'<>'cancel' then raise exception 'claim does not say it is a cancellation'; end if;
  -- The untouched booking from the first test is still active.
  if (select status from public.aumara_staff_booking_events where booking_id=12345)<>'confirmed' then raise exception 'another booking was touched'; end if;

  -- The guest books again under the same id with new dates: active again, announced again, once.
  if not public.aumara_staff_push_ingest(jsonb_set(jsonb_set(event,'{arrival}','"2030-03-01"'),'{departure}','"2030-03-04"')) then raise exception 'reinstatement refused'; end if;
  if (select status||':'||arrival||':'||(cancelled_at is null) from public.aumara_staff_booking_events where booking_id=777)<>'confirmed:2030-03-01:true' then raise exception 'reinstatement not stored'; end if;
  if (select count(*) from public.aumara_staff_push_outbox where booking_id=777 and kind='booking' and state='pending')<>3 then raise exception 'reinstatement not announced'; end if;
  if public.aumara_staff_push_ingest(event) then raise exception 'active booking ingested twice'; end if;

  if has_function_privilege('authenticated','public.aumara_staff_push_cancel(bigint)','execute') then raise exception 'cancel RPC exposed'; end if;
  if has_function_privilege('anon','public.aumara_staff_push_subscribe(text,text,text,text,timestamptz)','execute') then raise exception 'subscribe RPC exposed'; end if;
end $$;
