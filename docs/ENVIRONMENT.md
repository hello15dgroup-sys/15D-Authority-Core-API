# Environment and secrets

## Required Worker configuration

| Name | Type | Purpose |
|---|---|---|
| SUPABASE_URL | Variable | Supabase project URL |
| SUPABASE_SERVICE_ROLE_KEY | Secret | Service-role key; never commit |
| ALLOWED_ORIGINS | Variable | Comma-separated exact frontend origins |

## Existing service bindings / settings to inventory

Before production cutover, compare the old Worker configuration for any additional bindings, routes, compatibility flags, cron triggers, custom domains, observability settings, or secrets. The new Worker must not assume these are recreated automatically.

## Assist API

Configure AUTHORITY_CORE_URL on the Assist Worker to the deployed Core API URL. Keep its existing Supabase settings and allowed-origin configuration unless the Assist API contract review identifies a required change.

Do not paste secrets into chat or commit them to Git.
