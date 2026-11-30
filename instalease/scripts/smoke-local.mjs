import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import path from "node:path";
const port = Number(process.env.SMOKE_TEST_PORT || 3179);
const origin = `http://127.0.0.1:${port}`;
// Synthetic configuration: anonymous requests have no tokens and must never query a database.
const child = spawn(process.execPath, [
  path.resolve("node_modules/next/dist/bin/next"),
  "start", "--hostname", "127.0.0.1", "--port", String(port),
], {
  env: {
    ...process.env,
    NODE_ENV: "production",
    NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "synthetic-test-key",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let started = false;
let running = false;
let startupOutput = "";
const timeout = setTimeout(() => {
  console.error("Smoke test deadline exceeded");
  child.kill();
  process.exitCode = 1;
}, 90000);
child.stderr.on("data", data => process.stderr.write(data));
child.stdout.on("data", async data => {
  startupOutput = (startupOutput + data.toString()).slice(-20000);
  if (!startupOutput.includes("Ready") || running) return;
  running = true;
  started = true;
  try {
    for (const route of ["/auth/login", "/privacy", "/terms", "/support"]) {
      const response = await fetch(origin + route, { redirect: "manual", signal: AbortSignal.timeout(10000) });
      assert.equal(response.status, 200, `${route} remains public`);
      console.log(`PASS public ${route}: 200`);
    }
    for (const route of ["/dashboard", "/customers", "/super-admin", "/auth/login-extra"]) {
      const response = await fetch(origin + route, { redirect: "manual", signal: AbortSignal.timeout(10000) });
      assert.equal(response.status, 307, `${route} requires sign-in`);
      const location = response.headers.get("location");
      assert.ok(location, `${route} includes a login redirect`);
      const redirect = new URL(location, origin);
      assert.equal(redirect.origin, origin, `${route} stays on the application origin`);
      assert.equal(redirect.pathname, "/auth/login");
      assert.equal(redirect.searchParams.get("redirect"), route, `${route} preserves the destination`);
      console.log(`PASS protected ${route}: login redirect`);
    }
    const response = await fetch(origin + "/api/reminders/send", { method: "POST", signal: AbortSignal.timeout(10000) });
    assert.equal(response.status, 401, "Anonymous reminders must be denied");
    console.log("PASS anonymous reminder API: 401");
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    clearTimeout(timeout);
    child.kill();
  }
});
child.on("error", error => {
  console.error(error);
  clearTimeout(timeout);
  process.exitCode = 1;
});
child.on("exit", () => {
  clearTimeout(timeout);
  if (!started) process.exitCode = 1;
});
