-- Durable server-side receipt, with one unresolved/accepted send per draft.
create table if not exists public.dflandscape_email_send_attempts (
 attempt_id uuid primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 mailbox_email text not null,
 draft_id uuid,
 status text not null check (status in ('connecting','transmitting','accepted','rejected','delivery_unknown','failed_before_data')),
 payload jsonb not null,
 message_id text not null,
 sent_cached boolean not null default false,
 sent_saved boolean not null default false,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 accepted_at timestamptz
);
create index if not exists dfl_send_attempts_lookup on public.dflandscape_email_send_attempts(user_id,mailbox_email,created_at desc);
create unique index if not exists dfl_send_attempts_one_per_draft on public.dflandscape_email_send_attempts(user_id,draft_id) where draft_id is not null and status in ('connecting','transmitting','accepted','delivery_unknown');
alter table public.dflandscape_email_send_attempts enable row level security;
revoke all on public.dflandscape_email_send_attempts from public, anon, authenticated;
grant select, insert, update on public.dflandscape_email_send_attempts to service_role;
