-- Applied to Client Sites; retained here for future recovery and maintenance.
create table public.dflandscape_email_draft_versions (
  version_id uuid primary key,
  draft_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  mailbox_email text not null check (mailbox_email ~* '^[^@]+@dflandscape\.com$'),
  status text not null check (status in ('draft','queued','sending','delivery_unknown','sent')),
  saved_at timestamptz not null,
  payload jsonb not null check (jsonb_typeof(payload)='object'),
  received_at timestamptz not null default now()
);
create index dfl_draft_versions_owner_latest on public.dflandscape_email_draft_versions(user_id,draft_id,saved_at desc,received_at desc);
create table public.dflandscape_email_draft_attachment_chunks (
  user_id uuid not null references auth.users(id) on delete cascade,
  attachment_id uuid not null,
  part integer not null check (part >= 0 and part < 128),
  base64 text not null check (length(base64) <= 262144),
  created_at timestamptz not null default now(),
  primary key(user_id,attachment_id,part)
);
alter table public.dflandscape_email_draft_versions enable row level security;
alter table public.dflandscape_email_draft_attachment_chunks enable row level security;
revoke all on public.dflandscape_email_draft_versions, public.dflandscape_email_draft_attachment_chunks from public, anon, authenticated;
grant select,insert on public.dflandscape_email_draft_versions, public.dflandscape_email_draft_attachment_chunks to authenticated;
grant select,insert on public.dflandscape_email_draft_versions, public.dflandscape_email_draft_attachment_chunks to service_role;
create policy draft_versions_read_own on public.dflandscape_email_draft_versions for select to authenticated using ((select auth.uid())=user_id and exists (select 1 from public.dflandscape_mail_access a where a.user_id=(select auth.uid()) and a.active));
create policy draft_versions_insert_own on public.dflandscape_email_draft_versions for insert to authenticated with check ((select auth.uid())=user_id and exists (select 1 from public.dflandscape_mail_access a where a.user_id=(select auth.uid()) and a.active));
create policy draft_chunks_read_own on public.dflandscape_email_draft_attachment_chunks for select to authenticated using ((select auth.uid())=user_id and exists (select 1 from public.dflandscape_mail_access a where a.user_id=(select auth.uid()) and a.active));
create policy draft_chunks_insert_own on public.dflandscape_email_draft_attachment_chunks for insert to authenticated with check ((select auth.uid())=user_id and exists (select 1 from public.dflandscape_mail_access a where a.user_id=(select auth.uid()) and a.active));
create view public.dflandscape_email_drafts with (security_invoker=true) as
select distinct on (user_id,draft_id) version_id,draft_id,user_id,mailbox_email,status,saved_at,payload,received_at
from public.dflandscape_email_draft_versions
order by user_id,draft_id,saved_at desc,received_at desc,version_id desc;
revoke all on public.dflandscape_email_drafts from public,anon,authenticated;
grant select on public.dflandscape_email_drafts to authenticated,service_role;
