import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, request } from "node:http";
import { extname, join } from "node:path";
import { pipeline } from "node:stream/promises";

const db = "crossworld_workshop";
const user = "workshop_admin";
const key = "workshop-only-synthetic-squash-signing-key";
const issuer = "crossworld-session";
const secret = "workshop-admin-synthetic";
const origin = "http://127.0.0.1:5087";
const sqlText = value => "'" + String(value).replaceAll("'", "''") + "'";

function fixtureSql(sql) {
  const psql = ["-XqAt", "-v", "ON_ERROR_STOP=1", "-U", user, "-d", db];
  const port = process.env.CROSSWORLD_FIXTURE_PG_PORT || "55432";
  assert.match(port, /^[0-9]{4,5}$/);
  const compose = process.env.SQUASH_TEST_COMPOSE;
  assert.ok(!compose || compose === "squash-browser-ci", "Expected the disposable Squash browser container project");
  const args = compose ? ["compose", "-p", compose, "exec", "-T", "workshop-db", "psql", ...psql]
    : ["-h", "127.0.0.1", "-p", port, ...psql];
  return execFileSync(compose ? "docker" : process.env.SQUASH_TEST_PSQL || "psql", args, {
    input: "\\set ON_ERROR_STOP on\nBEGIN;\nDO $$ BEGIN IF current_database() <> 'crossworld_workshop' OR session_user <> 'workshop_admin' THEN RAISE EXCEPTION 'Expected the disposable Workshop database'; END IF; END $$;\n" + sql + "\nCOMMIT;\n",
    windowsHide: true, timeout: 10000, env: {...process.env, PGPASSWORD: secret, PGCLIENTENCODING: "UTF8"}, encoding: "utf8",
  }).trim();
}

export function seedWork(projectId, itemId, change) {
  assert.match(projectId, /^[a-f0-9]{24}$/);
  assert.match(itemId, /^[a-f0-9-]{36}$/);
  const { parentId, status } = change;
  const update = [parentId && "parent_id = " + sqlText(parentId), status && "status = " + sqlText(status)].filter(Boolean);
  assert.equal(fixtureSql("UPDATE workshop.work_item SET " + update.join(", ") +
    " WHERE project_id = " + sqlText(projectId) + " AND id = " + sqlText(itemId) + " RETURNING id;\n" +
    "UPDATE workshop.project SET revision = revision + 1 WHERE id = " + sqlText(projectId) + ";"), itemId);
}

const json = (res, status, data, headers = {}) => {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(data === undefined ? undefined : JSON.stringify(data));
};

export async function startBrowserFixture(dist) {
  const ready = await fetch(origin + "/readyz");
  assert.equal(ready.status, 200, "Start the disposable Workshop API before the browser fixture");
  const accounts = new Map(), sessions = new Map();
  const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
  function issue(account) {
    const sid = randomBytes(32).toString("hex");
    const claims = encode({alg:"HS256", typ:"JWT"}) + "." + encode({
      _id: account._id, iss: issuer, aud: "api", sid, exp: Math.floor(Date.now()/1000) + 7200,
    });
    const token = claims + "." + createHmac("sha256", key).update(claims).digest("base64url");
    fixtureSql("INSERT INTO workshop.session (id, issuer, subject_id, expires_at) VALUES (" +
      sqlText(sid) + ", 'crossworld-session', " + sqlText(account._id) + ", now() + interval '2 hours');");
    const user = {_id: account._id, name: account.name, email: account.email};
    const session = {user, token};
    sessions.set(sid, session);
    return {sid, session};
  }
  async function handle(req, res) {
    const path = new URL(req.url, origin).pathname;
    if (path.startsWith("/squash/")) {
      const upstream = request(origin + req.url, {method: req.method, headers: {...req.headers, host: "127.0.0.1:5087"}}, response => {
        res.writeHead(response.statusCode, response.headers);
        void pipeline(response, res).catch(() => res.destroy());
      });
      upstream.on("error", error => res.destroy(error));
      await pipeline(req, upstream);
      return;
    }
    if (path === "/users/me") {
      const account = [...sessions.values()].find(session => "Bearer " + session.token === req.headers.authorization);
      return account ? json(res, 200, account.user) : json(res, 401, {message:"Authorization required"});
    }
    if (path.startsWith("/auth/")) {
      const parts = [];
      for await (const chunk of req) parts.push(chunk);
      const body = parts.length ? JSON.parse(Buffer.concat(parts)) : {};
      const cookie = req.headers.cookie?.match(/(?:^|; )fixture_session=([a-f0-9]{64})/)?.[1];
      if (path === "/auth/signup") {
        const { name, email, password } = body;
        if (accounts.has(email)) return json(res, 409, {message:"Account already exists"});
        const _id = randomBytes(12).toString("hex");
        fixtureSql("INSERT INTO workshop.subject (issuer, id, name, admitted, email) VALUES ('crossworld-session', " +
          [_id, name].map(sqlText).join(", ") + ", " + (email !== "unadmitted@example.com") + ", " + sqlText(email) + ");");
        accounts.set(email, {_id, name, email, password});
        return json(res, 201, {_id, name, email});
      }
      if (path === "/auth/signin") {
        const account = accounts.get(body.email);
        if (!account || account.password !== body.password) return json(res, 401, {message:"Invalid credentials"});
        const {sid, session} = issue(account);
        const headers = req.headers.origin === "https://squash.crossworldcreative.com"
          ? {"Set-Cookie": "fixture_session=" + sid + "; Path=/; HttpOnly"} : {};
        return json(res, 200, headers["Set-Cookie"] ? session : {token: session.token}, headers);
      }
      if (path === "/auth/session") return cookie && sessions.has(cookie)
        ? json(res, 200, sessions.get(cookie)) : json(res, 401, {message:"Authorization required"});
      if (path.endsWith("/logout")) {
        const authorization = req.headers.authorization;
        const sid = path.includes("/token/") ? [...sessions].find(([, value]) => "Bearer " + value.token === authorization)?.[0] : cookie;
        if (sid) {
          fixtureSql("DELETE FROM workshop.session WHERE id = " + sqlText(sid) + ";");
          sessions.delete(sid);
        }
        return json(res, 204, undefined, {"Set-Cookie":"fixture_session=; Path=/; Max-Age=0"});
      }
      return json(res, 404, {message:"Unknown fixture authentication route"});
    }
    const suffix = extname(path);
    const types = {".js":"text/javascript", ".css":"text/css", ".woff2":"font/woff2", ".webp":"image/webp", ".png":"image/png", ".svg":"image/svg+xml"};
    const asset = types[suffix] ? join(dist, path.slice(1)) : join(dist, "index.html");
    try {
      const contents = await readFile(asset);
      res.writeHead(200, {"Content-Type": types[suffix] || "text/html"});
      res.end(contents);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      res.writeHead(404).end();
    }
  }
  const server = createServer((req, res) => {
    void handle(req, res).catch(error => {
      console.error(error.message);
      if (!res.headersSent) json(res, 500, {message:"Fixture request failed"});
      else res.destroy(error);
    });
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  return server;
}
