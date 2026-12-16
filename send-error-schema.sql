alter table public.dflandscape_email_send_attempts add column if not exists failure_code text, add column if not exists failure_smtp_status smallint;
