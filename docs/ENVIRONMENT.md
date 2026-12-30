# Environment and secrets

## Authority Core Worker

Variables:
- `SUPABASE_URL`
- `ALLOWED_ORIGINS` — comma-separated exact browser origins
- `AUTHORITY_ADMIN_ROLE` — defaults to the existing DB role `strategic_lead` for backward compatibility

Secrets:
- `SUPABASE_SERVICE_ROLE_KEY`
- `AUTHORITY_OPERATIONAL_PASSWORD_HASH` — PBKDF2 SHA-256 hash in the existing format `pbkdf2$iterations$saltBase64$hashBase64`

Never paste secrets into chat, commit them, or expose them in frontend variables.

## Authority Assist Worker

Keep its existing `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `AUTHORITY_CORE_URL`, and `ALLOWED_ORIGINS` configuration. Point `AUTHORITY_CORE_URL` to the deployed Core Worker after staging verification. Assist validates Core-issued session hashes; it does not own the Strategic Authority session lifecycle.

ICC staff provisioning requires a separately authorised Operations Lead identity and must not be enabled until the ICC staff table / Supabase Auth provisioning contract is verified against the live schema.
