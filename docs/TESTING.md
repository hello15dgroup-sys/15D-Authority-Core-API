# Verification checklist

- [ ] `GET /health` returns the deployed API version and request ID.
- [ ] CORS permits only configured frontend origins.
- [ ] Login rejects invalid credentials and creates a hashed-token session on success.
- [ ] Logout revokes the active session.
- [ ] Expired/revoked sessions are rejected consistently.
- [ ] Every mission endpoint accepts the agreed external mission identifier and resolves it to the canonical UUID.
- [ ] Settlement verification and manual settlement invoke the existing, verified RPC contracts.
- [ ] Assurance writes are audited exactly once.
- [ ] Readiness remains advisory and never activates a mission.
- [ ] Database/dependency failures return 5xx, not client 4xx.
- [ ] Request ID in response matches request ID in logs.
- [ ] Assist API validates Core sessions and preserves legacy frontend compatibility.
- [ ] Existing frontend routes and response shapes pass contract tests.
