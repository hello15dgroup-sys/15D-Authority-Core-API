# 15D Wings™ Strategic Authority Core API

Canonical Strategic Authority API. This Worker owns Strategic Authority login/logout sessions and core authority operations. Authority Assist remains a separate supplemental compatibility and ICC operations service.

## Mission identity contract

The connected database contract is `missions.id` TEXT and `missions.mission_uuid` UUID. Every mission-scoped route accepts either identifier as an opaque string, calls `rpc/resolve_mission_id` with `{ "p_identifier": "<supplied-id>" }`, and then uses only the returned canonical TEXT `missions.id` for every query and RPC. No endpoint casts a path parameter to UUID or assumes `missions.id` is a UUID.

This resolver is applied consistently to mission detail, payment history, manual settlement, bank settlement verification, assurance, readiness, audit, and settlement queue joins. The settlement queue also retains the unverified mission list and includes linked missions even if their payment flag is already verified.

## Core routes

- `GET /health`
- `POST /v1/authority/login`
- `POST /v1/authority/logout`
- `GET /v1/authority/settlements`
- `GET /v1/authority/missions`
- `GET /v1/authority/missions/:missionRef`
- `GET /v1/authority/missions/:missionRef/payments`
- `POST /v1/authority/missions/:missionRef/payments/manual-settlement`
- `POST /v1/authority/settlements/verify`
- `GET|POST /v1/authority/missions/:missionRef/assurance`
- `GET /v1/authority/missions/:missionRef/readiness`
- `GET /v1/authority/missions/:missionRef/audit`

Readiness is advisory only. No endpoint activates a mission.

## Authentication

Core issues opaque random bearer tokens, stores only lowercase hexadecimal SHA-256 token hashes in `strategic_authority_sessions`, and validates revocation/expiry on every protected request. The existing database role defaults to `strategic_lead` for compatibility and is configurable with `AUTHORITY_ADMIN_ROLE`. This legacy database role value is not the ICC Operations Lead role.

## Authority Assist boundary

Authority Assist stays separate. It validates Core-issued sessions and owns supplemental compatibility/recovery routes. ICC Operations Lead creation and ICC staff lifecycle belong in Assist, with role-gated provisioning and ICC session validation. Assist must not issue or replace Strategic Authority Core sessions. Core does not create ICC staff accounts.

## Deployment safety

Wrangler deploys this repository as the separate Worker script `authority-core-api`, not the existing production `authority` Worker. Keep Authority Assist pointed at the existing Core API until this replacement passes staging checks. Only then update `AUTHORITY_CORE_URL` in Assist and the Authority app API base as part of a controlled cutover.

## Configuration

Variables: `SUPABASE_URL`, `ALLOWED_ORIGINS`, optional `AUTHORITY_ADMIN_ROLE`.

Secrets: `SUPABASE_SERVICE_ROLE_KEY`, `AUTHORITY_OPERATIONAL_PASSWORD_HASH`.

Do not expose service-role credentials or password hashes to browser code. This Worker does not alter Supabase schema or existing records.
