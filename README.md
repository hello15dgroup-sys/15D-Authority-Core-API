# 15D Authority Core API

Cloudflare Worker for the 15D Wings Strategic Authority system.

## Scope

The Core API is the single authority for:
- Strategic Authority authentication and session lifecycle
- Authority identity and role enforcement
- Mission inspection and mission-linked records
- Settlement verification and manual settlement workflows
- Assurance evidence review
- Mission readiness (advisory only; this API does not activate missions)
- Authority audit history

The companion Authority Assist API remains a compatibility/recovery layer. It must validate sessions against this Core API and must not create a second identity or session authority.

## Deployment

1. Create a Cloudflare Worker named `authority` from this repository.
2. Set the Worker entry point to `src/index.js`.
3. Configure the non-secret variables and secrets listed in `docs/ENVIRONMENT.md`.
4. Deploy to a staging Worker first.
5. Run the smoke tests in `docs/TESTING.md` before production cutover.

Never commit Supabase service-role credentials or other secrets.

## Current status

Initial repository scaffold. The uploaded v3.0.2 source is the migration baseline and must be ported and verified against the existing Supabase schema/RPC definitions before production deployment.
