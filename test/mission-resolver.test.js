import test from "node:test";
import assert from "node:assert/strict";
import { resolveMissionId } from "../src/index.js";

const originalFetch = globalThis.fetch;

function mockResolver(result, status = 200) {
  globalThis.fetch = async (url, init = {}) => {
    assert.match(String(url), /\/rest\/v1\/rpc\/resolve_mission_id$/);
    assert.equal(init.method, "POST");
    const body = JSON.parse(init.body);
    assert.equal(typeof body.p_identifier, "string");
    return new Response(status === 200 ? JSON.stringify(result) : JSON.stringify(result), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  };
}

test.afterEach(() => {
  globalThis.fetch = originalFetch;
});

test("resolves canonical public mission ID without UUID assumptions", async () => {
  mockResolver("15D-AB123");
  assert.equal(await resolveMissionId(
    { SUPABASE_URL: "https://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "test" },
    "15D-AB123",
  ), "15D-AB123");
});

test("resolves UUID alias to canonical TEXT mission ID", async () => {
  mockResolver("15D-AB123");
  assert.equal(await resolveMissionId(
    { SUPABASE_URL: "https://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "test" },
    "9c8a8c9b-1c2d-4f4a-8a11-123456789abc",
  ), "15D-AB123");
});

test("rejects unknown mission references as 404", async () => {
  mockResolver({ code: "22023", message: "AUTHORITY_INVALID_MISSION_ID" }, 400);
  await assert.rejects(
    resolveMissionId(
      { SUPABASE_URL: "https://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "test" },
      "not-a-real-mission",
    ),
    (error) => error.code === "AUTHORITY_MISSION_NOT_FOUND" && error.status === 404,
  );
});

test("rejects empty and malformed identifiers before database access", async () => {
  await assert.rejects(
    resolveMissionId(
      { SUPABASE_URL: "https://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "test" },
      "   ",
    ),
    (error) => error.code === "AUTHORITY_INVALID_MISSION_ID",
  );
});
