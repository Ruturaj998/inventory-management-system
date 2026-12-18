import { isIP } from "node:net";
import http from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { extname } from "node:path";
import { randomBytes, createHash } from "node:crypto";
import {
  initialize,
  one,
  run,
  check,
  verify,
  snapshot,
  mutate,
} from "./db.mjs";
const port = Number(process.env.PORT || 5183),
  production = process.env.NODE_ENV === "production";
const origin = process.env.PUBLIC_ORIGIN || "http://127.0.0.1:" + port;
if (production && !origin.startsWith("https://"))
  throw Error("Set HTTPS PUBLIC_ORIGIN");
const hash = (s) => createHash("sha256").update(s).digest("hex");
const attempts = new Map();
function normalizeIP(ip) {
  if (!isIP(ip) || ip.includes("%")) return null;
  return isIP(ip) === 4 ? ip : new URL("http://[" + ip + "]").hostname;
}
const proxies = new Set(
  (process.env.TRUSTED_PROXY_IPS || "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean)
    .map((ip) => {
      const address = normalizeIP(ip);
      if (!address) throw Error("Invalid TRUSTED_PROXY_IPS address");
      return address;
    }),
);
function clientIP(req) {
  const peer = normalizeIP(req.socket.remoteAddress);
  if (!proxies.has(peer)) return peer;
  return normalizeIP(req.headers["x-real-ip"] || "") || peer;
}
setInterval(() => {
  for (const [key, values] of attempts)
    if (values.at(-1) <= Date.now() - 600000) attempts.delete(key);
}, 600000).unref();
initialize();
const types = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
};
const server = http.createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'",
  );
  function json(data, status = 200) {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(data));
  }
  try {
    const path = new URL(req.url, origin).pathname;
    if (!path.startsWith("/api/")) {
      const file = path === "/" ? "/index.html" : path;
      check(
        (file === "/index.html" || /^\/assets\/[\w.-]+$/.test(file)) &&
          types[extname(file)] &&
          existsSync("dist" + file),
        "File unavailable.",
        404,
      );
      res.setHeader("Content-Type", types[extname(file)]);
      return res.end(readFileSync("dist" + file));
    }
    const sid = hash(
      req.headers.cookie?.match(/(?:^|; *)stockroom=([a-f0-9]{64})/)?.[1] || "",
    );
    const user = one(
      "SELECT id,name,email,role FROM users JOIN sessions ON users.id=sessions.user WHERE token=? AND expires>?",
      sid,
      Date.now(),
    );
    if (req.method === "GET" && path === "/api/state")
      return json(user ? snapshot(user) : { user: null });
    check(
      req.method === "POST" &&
        req.headers.origin === origin &&
        req.headers["content-type"] === "application/json",
      "Invalid request origin.",
      403,
    );
    let body = "";
    req.setEncoding("utf8");
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      if (body.length + chunk.length >= 16000) {
        res.setHeader("Connection", "close");
        req.resume();
        return json({ error: "Request too large." }, 413);
      }
      body += chunk;
    }
    let p;
    try {
      p = JSON.parse(body);
    } catch {
      check(false);
    }
    check(p && typeof p === "object");
    const cookie = (token, age) =>
      res.setHeader(
        "Set-Cookie",
        "stockroom=" +
          token +
          "; HttpOnly; SameSite=Strict; Path=/; Max-Age=" +
          age +
          (production ? "; Secure" : ""),
      );
    if (path === "/api/login") {
      const email = String(p.email).trim().toLowerCase();
      const key = clientIP(req) + ":" + hash(email);
      const now = Date.now();
      const recent = (attempts.get(key) || []).filter((t) => t > now - 600000);
      check(recent.length < 20, "Too many sign-in attempts. Try later.", 429);
      const account = one("SELECT * FROM users WHERE email=?", email);
      if (
        !account ||
        account.role !== p.role ||
        typeof p.password !== "string" ||
        !verify(p.password, account.password)
      ) {
        attempts.set(key, [...recent, now]);
        return json({ error: "Check your role, email and password." }, 401);
      }
      attempts.delete(key);
      const token = randomBytes(32).toString("hex");
      run("DELETE FROM sessions WHERE token=? OR expires<=?", sid, now);
      run(
        "INSERT INTO sessions VALUES(?,?,?)",
        hash(token),
        account.id,
        now + 28800000,
      );
      cookie(token, 28800);
      return json({ ok: true });
    }
    check(user, "Sign in again.", 401);
    if (path === "/api/logout") {
      run("DELETE FROM sessions WHERE token=?", sid);
      cookie("", 0);
    } else mutate(path.slice(5), p, user);
    json({ ok: true });
  } catch (e) {
    json(
      {
        error: e.status
          ? e.message
          : e.code === "ERR_SQLITE_ERROR"
            ? "Check for duplicate SKU, barcode, email or supplier."
            : "Unable to save changes.",
      },
      e.status || (e.code === "ERR_SQLITE_ERROR" ? 409 : 500),
    );
  }
});
server.listen(port, "127.0.0.1", () =>
  console.log("Stockroom running at " + origin),
);
