# Verification checklist

## Automated tests
- [ ] `npm run typecheck` passes.
- [ ] `npm test` passes the canonical mission resolver tests for text IDs, UUID aliases, unknown IDs, and malformed IDs.

## API contract and live staging checks
- [ ] `GET /health` returns the deployed API version and one consistent request ID.
- [ ] CORS permits only configured frontend origins.
- [ ] Login rejects invalid credentials and creates a lowercase hexadecimal SHA-256 token hash.
- [ ] The new Core token is accepted by Authority Assist session validation.
- [ ] Logout writes `revoked_at` and `revoke_reason` and the revoked token is rejected.
- [ ] Expired/revoked sessions are rejected consistently.
- [ ] Mission detail, payments, manual settlement, settlement verification, assurance, readiness, and audit accept either `missions.id` TEXT or `missions.mission_uuid` UUID.
- [ ] Every mission-scoped operation calls `resolve_mission_id(p_identifier)` and uses only its canonical TEXT `missions.id` downstream.
- [ ] Unknown mission references return 404; database outages return 5xx.
- [ ] Settlement queue retains bank evidence and unverified missions, and also joins every transaction-linked mission through the canonical resolver.
- [ ] Settlement verification and manual settlement invoke the existing RPCs; those RPCs own their own audit records and are not double-audited by the Worker.
- [ ] Assurance inserts into the live `mission_assurance_evidence` table and creates one `strategic_authority_audit` row with the actual audit schema.
- [ ] Readiness returns `NOT_COMPUTED` while no authoritative readiness RPC exists; it never activates a mission.
- [ ] Request ID in the response matches the request ID in logs.

## Authority Assist / ICC integration
- [ ] Assist validates Core-issued sessions and preserves existing Authority frontend contracts.
- [ ] Assist rejects non-founder callers for Operations Lead appointment.
- [ ] Assist signs the ICC provisioning request with HMAC-SHA256, timestamp and single-use nonce.
- [ ] ICC Worker validates the signature/replay nonce and provisions the Supabase Auth identity, ICC staff record and one-time invitation.
- [ ] Invitation email is sent through the existing ICC GAS mail engine.
- [ ] Operations Lead permissions remain constrained by the live ICC role catalog; Assist does not grant staff appointment permissions.
- [ ] No production cutover occurs until the existing frontend response contracts and staging checks pass.
