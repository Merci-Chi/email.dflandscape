alter table public.dflandscape_email_draft_versions
  drop constraint dflandscape_email_draft_versions_status_check,
  add constraint dflandscape_email_draft_versions_status_check
  check (status in ('draft','queued','sending','delivery_unknown','sent','discarded'));
