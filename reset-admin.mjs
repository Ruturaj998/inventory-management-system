import { existsSync } from "node:fs";
const password = process.env.NEW_ADMIN_PASSWORD;
if (!password || password.trim().length < 12 || password.length > 128)
  throw Error("Set NEW_ADMIN_PASSWORD (12–128 characters).");
if (!existsSync(process.env.STOCK_DB || "stockroom.sqlite"))
  throw Error("Select an existing Stockroom database.");
const { one, run, passwordHash, atomic, check } = await import("./db.mjs");
atomic(() => {
  const admin = one(
    "SELECT id FROM users WHERE role='admin' AND email=?",
    process.argv[2] || "",
  );
  check(admin, "Provide an existing admin email.");
  run(
    "UPDATE users SET password=? WHERE id=?",
    passwordHash(password),
    admin.id,
  );
  run("DELETE FROM sessions WHERE user=?", admin.id);
});
console.log("Password updated. Sign in again.");
