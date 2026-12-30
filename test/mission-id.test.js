import test from "node:test";
import assert from "node:assert/strict";
import { resolveMissionId } from "../src/index.js";

const env = {
  SUPABASE_URL: "https://unit-test.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "unit-test-service-role",
};

const originalFetch = globalThis.fetch;

test.afterEach(() => {
  globalThis.fetch = originalFetch;
});

test("resolves a public 15D mission ID to the canonical text mission ID", async () => {
  let sentIdentifier = null;
  globalThis.fetch = async (input, init) => {
    assert.match(String(input), /\/rest\/v1\/rpc\/resolve_mission_id$/);
    assert.equal(init.method, "POST");
    sentIdentifier = JSON.parse(init.body).p_identifier;
    return new Response(JSON.stringify("15D-SUB72-D60YW"), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  const result = await resolveMissionId(env, "15D-SUB72-D60YW");
  assert.equal(sentIdentifier, "15D-SUB72-D60YW");
  assert.equal(result, "15D-SUB72-D60YW");
});

test("resolves a mission UUID to the same canonical text mission ID", async () => {
  let sentIdentifier = null;
  globalThis.fetch = async (_input, init) => {
    sentIdentifier = JSON.parse(init.body).p_identifier;
    return new Response(JSON.stringify("15D-SUB72-D60YW"), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  const result = await resolveMissionId(env, "664ed678-647f-4908-8939-4be4e6ece590");
  assert.equal(sentIdentifier, "664ed678-647f-4908-8939-4be4e6ece590");
  assert.equal(result, "15D-SUB72-D60YW");
});

test("returns a 404 for an unknown mission identifier", async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({
    code: "22023",
    message: "AUTHORITY_INVALID_MISSION_ID",
  }), {
    status: 400,
    headers: { "Content-Type": "application/json" },
  });

  await assert.rejects(
    resolveMissionId(env, "15D-NOT-FOUND"),
    (error) => error.code === "AUTHORITY_MISSION_NOT_FOUND" && error.status === 404,
  );
});

test("rejects empty and unsafe mission identifiers before querying Supabase", async () => {
  let called = false;
  globalThis.fetch = async () => {
    called = true;
    return new Response("null", { status: 200 });
  };

  await assert.rejects(resolveMissionId(env, "  "));
  await assert.rejects(resolveMissionId(env, "bad\u0000mission"));
  assert.equal(called, false);
});
