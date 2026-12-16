# Desert Forest Landscape Email Portal

Static GitHub Pages frontend for `email.dflandscape.com`.

## Current setup

- Supabase Auth handles website login.
- Users and mailboxes are separate concepts.
- `dflandscape_mail_access` controls whether a login is active and whether it is an admin.
- Admins (including Don and Kiara) can access every active mailbox.
- `dflandscape_mailboxes` is the canonical list of real mailboxes.
- `dflandscape_mailbox_permissions` assigns specific mailboxes to non-admin users.
- Hostinger mailbox credentials are never stored in this repo.
- Hostinger IMAP/SMTP passwords stay in Supabase Edge Function Secrets using names like `DF_MAIL_PASSWORD_ESTIMATES`.

## Mail backend

The `dflandscape-mail` Edge Function handles IMAP/SMTP server-side and only permits active mailboxes registered in `dflandscape_mailboxes`.


## Releases
When deploying changes, bump the version in version.json, the dfl-app-version meta tag on every HTML page, versioned asset URLs and the service-worker cache name together. The app checks only version.json; a network failure is not a release. Updates require explicit confirmation and are blocked while composing or sending.

## Regression checks
- `node --test test-update-manager.mjs test-draft-backup.mjs`
- Browser checks: install Python Playwright and Chromium, then run `python test-email-renderer.py` and `python test-mail-browser.py` (set `CHROMIUM_PATH` for an existing Chromium executable). Nested, fixed-width estimates, responsive media rules, image privacy, original-size/fit modes, mobile and desktop controls, drafts and Undo Send are tested with synthetic messages. No live email is sent.

## Reader layout
Email formatting is isolated from application styles. The renderer preserves safe sender CSS, including media rules, widths and table layouts; it fits an oversized document as a whole instead of collapsing its cells. A simple one-column oversized presentation table can reflow safely. Original size and plain-text modes remain available. External images are blocked until enabled per message. The inbox/reader styles live in `mail-reader.css` and the phone-specific mail layout in `mobile.css`.
