-- Two gaps the v10.0 requirements audit found (2026-12-28).
--
--   * NOTIF-04: an owner whose monthly summary is emailed also gets an in-app
--     notification. A trigger writes it when the row turns 'sent', which
--     happens once per owner and month, so the email function is unchanged.
--   * METER-01: an e-sign send stays in the month's count when its lease is
--     deleted. The row keeps its owner and date and loses the lease.
--
-- ROLLBACK: rollbacks/20261228234353_summary_notice_and_kept_esign_sends.rollback.sql

alter table public.notifications drop constraint notifications_notification_type_check;
alter table public.notifications add constraint notifications_notification_type_check
	check (notification_type = any (array['maintenance', 'lease', 'payment', 'system', 'lease_signed', 'lease_executed', 'lease_finalize_failed', 'maintenance_created', 'maintenance_status', 'lease_renewal_reminder', 'application_received', 'rent_late', 'key_date_due', 'monthly_summary']));

create function public.notify_owner_digest_sent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
	perform public.create_notification(
		new.owner_user_id,
		'monthly_summary',
		to_char(new.month, 'FMMonth') || ' summary emailed',
		'It covers rent, occupancy, leases ending soon and open maintenance.',
		'owner_digest',
		new.id,
		'/reports'
	);
	return null;
end;
$function$;
revoke all on function public.notify_owner_digest_sent() from public, anon, authenticated;

create trigger trg_notify_owner_digest_sent
	after update of status on public.owner_digests
	for each row
	when (old.status is distinct from 'sent' and new.status = 'sent')
	execute function public.notify_owner_digest_sent();

alter table public.esign_events alter column lease_id drop not null;
alter table public.esign_events drop constraint esign_events_lease_id_fkey;
alter table public.esign_events add constraint esign_events_lease_id_fkey
	foreign key (lease_id) references public.leases (id) on delete set null;
comment on column public.esign_events.lease_id is
	'The lease sent for signature. Null once that lease is deleted: the send still counts toward its month.';
