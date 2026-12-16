alter table public.dflandscape_email_send_attempts add column if not exists raw_mime text;
alter table public.dflandscape_mail_cache add column if not exists hostinger_synced_at timestamptz;
create table if not exists public.dflandscape_imap_draft_sync (
 user_id uuid not null references auth.users(id) on delete cascade,
 draft_id uuid not null,
 mailbox_email text not null,
 synced_version uuid,
 mirror_message_id text,
 mirror_hash text,
 lock_token uuid,
 lock_until timestamptz,
 updated_at timestamptz not null default now(),
 primary key(user_id,draft_id,mailbox_email)
);
alter table public.dflandscape_imap_draft_sync enable row level security;
revoke all on public.dflandscape_imap_draft_sync from public,anon,authenticated;
grant select,insert,update on public.dflandscape_imap_draft_sync to service_role;
create or replace function public.dfl_claim_imap_draft_sync(p_user uuid,p_draft uuid,p_mailbox text,p_token uuid)
returns boolean language sql security invoker set search_path='' as $$
 with claimed as (
 insert into public.dflandscape_imap_draft_sync(user_id,draft_id,mailbox_email,lock_token,lock_until)
 values(p_user,p_draft,p_mailbox,p_token,now()+interval '3 minutes')
 on conflict(user_id,draft_id,mailbox_email) do update set lock_token=p_token,lock_until=now()+interval '3 minutes'
 where public.dflandscape_imap_draft_sync.lock_until is null or public.dflandscape_imap_draft_sync.lock_until<now()
 returning 1
 ) select exists(select 1 from claimed);
$$;
revoke all on function public.dfl_claim_imap_draft_sync(uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.dfl_claim_imap_draft_sync(uuid,uuid,text,uuid) to service_role;
