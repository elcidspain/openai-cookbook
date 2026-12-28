-- Additive, service-role-only storage. No guest names, contacts or payment data.
begin;
create table if not exists public.aumara_staff_push_config (
  id integer primary key check (id=1),
  vapid_public text not null,
  vapid_private text not null,
  webhook_secret text not null,
  active_from timestamptz not null default now()
);
create table if not exists public.aumara_staff_push_devices (
  device_id text primary key,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  lease_until timestamptz not null,
  last_test_at timestamptz
);
create table if not exists public.aumara_staff_booking_events (
  booking_id bigint primary key,
  property_id integer not null check (property_id=324882),
  room_id integer not null check (room_id in (674465,674466)),
  arrival date not null,
  departure date not null check (departure>arrival),
  guests integer not null check (guests between 1 and 24),
  booked_at timestamptz not null,
  status text not null check (status in ('new','confirmed')),
  received_at timestamptz not null default now()
);
create table if not exists public.aumara_staff_push_outbox (
  booking_id bigint not null references public.aumara_staff_booking_events on delete cascade,
  device_id text not null references public.aumara_staff_push_devices on delete cascade,
  state text not null default 'pending' check (state in ('pending','sending','sent','failed')),
  attempts integer not null default 0,
  lease_id uuid,
  lease_until timestamptz,
  next_attempt_at timestamptz not null default now(),
  sent_at timestamptz,
  primary key (booking_id,device_id)
);
alter table public.aumara_staff_push_config enable row level security;
alter table public.aumara_staff_push_devices enable row level security;
alter table public.aumara_staff_booking_events enable row level security;
alter table public.aumara_staff_push_outbox enable row level security;
revoke all on public.aumara_staff_push_config,public.aumara_staff_push_devices,public.aumara_staff_booking_events,public.aumara_staff_push_outbox from public,anon,authenticated;
grant select,insert,update,delete on public.aumara_staff_push_config,public.aumara_staff_push_devices,public.aumara_staff_booking_events,public.aumara_staff_push_outbox to service_role;
-- Upgrade of an existing install (all statements are repeatable).
alter table public.aumara_staff_booking_events drop constraint if exists aumara_staff_booking_events_status_check;
alter table public.aumara_staff_booking_events add constraint aumara_staff_booking_events_status_check check (status in ('new','confirmed','cancelled'));
alter table public.aumara_staff_booking_events add column if not exists cancelled_at timestamptz;
alter table public.aumara_staff_push_outbox add column if not exists kind text not null default 'booking';
alter table public.aumara_staff_push_outbox drop constraint if exists aumara_staff_push_outbox_kind_check;
alter table public.aumara_staff_push_outbox add constraint aumara_staff_push_outbox_kind_check check (kind in ('booking','cancel'));
create or replace function public.aumara_staff_push_ingest(p_event jsonb)
returns boolean language plpgsql security invoker set search_path=public as $$
declare inserted bigint; v_id bigint:=(p_event->>'booking_id')::bigint;
begin
  insert into aumara_staff_booking_events(booking_id,property_id,room_id,arrival,departure,guests,booked_at,status)
  select v_id,(p_event->>'property_id')::int,(p_event->>'room_id')::int,
         (p_event->>'arrival')::date,(p_event->>'departure')::date,(p_event->>'guests')::int,
         (p_event->>'booked_at')::timestamptz,p_event->>'status'
  on conflict (booking_id) do nothing returning booking_id into inserted;
  if inserted is null then
    -- A booking that was cancelled and is active again comes back with its current dates and is announced again.
    update aumara_staff_booking_events set status=p_event->>'status',cancelled_at=null,
      room_id=(p_event->>'room_id')::int,arrival=(p_event->>'arrival')::date,departure=(p_event->>'departure')::date,guests=(p_event->>'guests')::int
    where booking_id=v_id and status='cancelled' returning booking_id into inserted;
    if inserted is null then return false; end if;
  end if;
  insert into aumara_staff_push_outbox(booking_id,device_id)
  select inserted,device_id from aumara_staff_push_devices where lease_until>now()
  on conflict (booking_id,device_id) do update set kind='booking',state='pending',attempts=0,
    lease_id=null,lease_until=null,next_attempt_at=now(),sent_at=null;
  return true;
end; $$;
-- Marks a known booking cancelled, once, and queues one cancellation notice per subscribed device.
-- False: the booking is not known here or is already cancelled, and nothing is queued.
create or replace function public.aumara_staff_push_cancel(p_booking bigint)
returns boolean language plpgsql security invoker set search_path=public as $$
declare changed bigint;
begin
  update aumara_staff_booking_events set status='cancelled',cancelled_at=now()
  where booking_id=p_booking and status<>'cancelled' returning booking_id into changed;
  if changed is null then return false; end if;
  insert into aumara_staff_push_outbox(booking_id,device_id,kind)
  select changed,device_id,'cancel' from aumara_staff_push_devices where lease_until>now()
  on conflict (booking_id,device_id) do update set kind='cancel',state='pending',attempts=0,
    lease_id=null,lease_until=null,next_attempt_at=now(),sent_at=null;
  -- A device whose subscription has lapsed is not told about a booking that no longer exists.
  delete from aumara_staff_push_outbox o where o.booking_id=changed and o.kind='booking' and o.state in ('pending','sending');
  return true;
end; $$;
-- Registers or renews one device. The push endpoint is unique: any other device row that still holds
-- it (the same phone under an earlier device id or another login) gives it up in the same transaction.
create or replace function public.aumara_staff_push_subscribe(p_device text,p_endpoint text,p_p256dh text,p_auth text,p_lease timestamptz)
returns void language plpgsql security invoker set search_path=public as $$
begin
  delete from aumara_staff_push_devices where endpoint=p_endpoint and device_id<>p_device;
  insert into aumara_staff_push_devices(device_id,endpoint,p256dh,auth,lease_until)
  values (p_device,p_endpoint,p_p256dh,p_auth,p_lease)
  on conflict (device_id) do update set endpoint=excluded.endpoint,p256dh=excluded.p256dh,auth=excluded.auth,lease_until=excluded.lease_until;
end; $$;
create or replace function public.aumara_staff_push_claim(p_booking bigint,p_lease uuid)
returns setof jsonb language sql security invoker set search_path=public as $$
  with picked as (
    select o.booking_id,o.device_id
    from aumara_staff_push_outbox o
    join aumara_staff_push_devices d using(device_id)
    where o.booking_id=p_booking and d.lease_until>now() and o.attempts<6
      and ((o.state='pending' and o.next_attempt_at<=now()) or (o.state='sending' and o.lease_until<=now()))
    order by o.device_id limit 20 for update of o skip locked
  ), claimed as (
    update aumara_staff_push_outbox o set state='sending',attempts=o.attempts+1,
      lease_id=p_lease,lease_until=now()+interval '60 seconds'
    from picked p where o.booking_id=p.booking_id and o.device_id=p.device_id returning o.*
  )
  select jsonb_build_object('booking_id',c.booking_id,'device_id',c.device_id,'attempts',c.attempts,'kind',c.kind,
    'endpoint',d.endpoint,'p256dh',d.p256dh,'auth',d.auth)
  from claimed c join aumara_staff_push_devices d using(device_id);
$$;
revoke all on function public.aumara_staff_push_ingest(jsonb),public.aumara_staff_push_claim(bigint,uuid),public.aumara_staff_push_cancel(bigint),public.aumara_staff_push_subscribe(text,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.aumara_staff_push_ingest(jsonb),public.aumara_staff_push_claim(bigint,uuid),public.aumara_staff_push_cancel(bigint),public.aumara_staff_push_subscribe(text,text,text,text,timestamptz) to service_role;
commit;
