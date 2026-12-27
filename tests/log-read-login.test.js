// Run with: npm test   (builds first, then starts the real server on a spare port with throwaway logs)
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const jwt = require("jsonwebtoken");

const SECRET = require("node:crypto").randomBytes(32).toString("hex");
const root = path.join(__dirname, "..");
const outDir = require("typescript").parseConfigFileTextToJson("", fs.readFileSync(path.join(root, "tsconfig.json"), "utf8")).config.compilerOptions.outDir;
const logs = fs.mkdtempSync(path.join(os.tmpdir(), "logread-"));
const servers = {};

for (const id of [5, 6, 998]) {
  for (const [folder, file] of [["application", "applog_user_"], ["mftsccs", "mftsccslog_user_"], ["application", "app_route_user_"]]) {
    const dir = path.join(logs, folder, `user_${id}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${file}${id}.log`), JSON.stringify({ owner: id, level: "ROUTE", timestamp: "2026-12-01T00:00:00Z", data: { url: `/u${id}`, sessionId: 1 } }) + "\n");
  }
}

async function start(name, port, mode) {
  const child = spawn(process.execPath, [path.join(root, outDir, "server.js")], {
    cwd: logs,
    env: { ...process.env, PORT: String(port), LOGPATH: logs, JWT_SECRET: SECRET, LOG_ADMIN_USER_IDS: "7, 8", LOG_READ_AUTH: mode, MFTSCCS_BASE_URL: "http://127.0.0.1:9", MFTSCCS_AI_URL: "http://127.0.0.1:9" },
  });
  servers[name] = { child, base: `http://127.0.0.1:${port}/api`, out: "" };
  child.stdout.on("data", (d) => (servers[name].out += d));
  child.stderr.on("data", (d) => (servers[name].out += d));
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${servers[name].base}/check`)).ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`server did not start: ${servers[name].out}`);
}

const token = (id, options = {}, secret = SECRET) => jwt.sign({ unique_name: String(id) }, secret, { expiresIn: "5m", ...options });
async function call(name, url, auth, init = {}) {
  const res = await fetch(servers[name].base + url, { ...init, headers: { "Content-Type": "application/json", ...(auth ? { Authorization: `Bearer ${auth}` } : {}), ...init.headers } });
  return { status: res.status, text: await res.text() };
}

before(() => Promise.all([start("enforce", 39471, ""), start("report", 39472, "report")]));
after(() => { Object.values(servers).forEach((s) => s.child.kill()); });

const OWN = ["/package-logs", "/application-logs", "/analytics/activity"];

test("no token, or a bad one, is refused on every read route", async () => {
  const bad = [undefined, "a.b.c", token(5, {}, "wrong-".repeat(8)), token(5, { expiresIn: -10 }), jwt.sign({ unique_name: "5" }, null, { algorithm: "none" }), token(998), token(999), token("x")];
  for (const t of bad) {
    for (const url of [...OWN.map((u) => `${u}?userId=5`), "/analytics/page?url=/u5"]) assert.equal((await call("enforce", url, t)).status, 401, url);
    assert.equal((await call("enforce", "/analytics/routes-table", t, { method: "POST", body: "{}" })).status, 401);
  }
});

test("a user reads only their own logs", async () => {
  for (const url of OWN) {
    for (const query of ["?userId=5", "", "?userId=null"]) {
      const r = await call("enforce", url + query, token(5));
      assert.equal(r.status, 200, url + query);
      assert.match(r.text, /u5/);
      assert.doesNotMatch(r.text, /u6|u998/);
    }
    for (const query of ["?userId=6", "?userId=998", "?userId=5&userId=6", "?userId[]=6", "?userId=../user_6"]) {
      const r = await call("enforce", url + query, token(5));
      assert.equal(r.status, 403, url + query);
      assert.doesNotMatch(r.text, /u6|u998/);
    }
  }
});

test("only an admin reads other users and the all-user reports", async () => {
  assert.equal((await call("enforce", "/analytics/routes-table", token(5), { method: "POST", body: "{}" })).status, 403);
  assert.equal((await call("enforce", "/analytics/page?url=/u5", token(5))).status, 403);
  assert.match((await call("enforce", "/application-logs?userId=6", token(7))).text, /u6/);
  const table = await call("enforce", "/analytics/routes-table", token(8), { method: "POST", body: "{}" });
  assert.equal(table.status, 200);
  assert.match(table.text, /u6/);
});

test("writing logs still works without a login", async () => {
  const r = await call("enforce", "/logger", undefined, { method: "POST", body: JSON.stringify({ logType: "app", logData: [{ message: "hello" }] }) });
  assert.equal(r.status, 200);
});

test("report mode lets callers through and names the site, not the token or user", async () => {
  const r = await call("report", "/application-logs?userId=6", token(5), { headers: { Origin: "https://example.test" } });
  assert.equal(r.status, 200);
  assert.match(servers.report.out, /would refuse 403 GET \/application-logs origin=https:\/\/example\.test/);
  assert.ok(!servers.report.out.includes(token(5).split(".")[0] + "."));
});
