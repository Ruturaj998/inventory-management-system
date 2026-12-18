import { DatabaseSync } from "node:sqlite";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { readFileSync, writeFileSync, renameSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
const db = new DatabaseSync(process.env.STOCK_DB || "stockroom.sqlite");
db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");

export const one = (sql, ...args) => db.prepare(sql).get(...args);
export const all = (sql, ...args) => db.prepare(sql).all(...args);
export const run = (sql, ...args) => db.prepare(sql).run(...args);
export function atomic(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export function check(ok, message = "Check your entries.", status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status });
}
export const passwordHash = (
  password,
  salt = randomBytes(16).toString("hex"),
) => salt + ":" + scryptSync(password, salt, 64).toString("hex");
export function verify(password, hash) {
  return timingSafeEqual(
    Buffer.from(passwordHash(password, hash.split(":")[0])),
    Buffer.from(hash),
  );
}
const str = (v, label) => {
  check(
    typeof v === "string" && v.trim() && v.length <= 150,
    "Enter a valid " + label + ".",
  );
  return v.trim();
};
const num = (v, min = 0, max = 1000000) => {
  check(
    (typeof v === "number" || (typeof v === "string" && v.trim())) &&
      Number.isInteger(+v) &&
      +v >= min &&
      +v <= max,
    "Enter a whole number between " + min + " and " + max + ".",
  );
  return +v;
};
function money(v) {
  check(
    /^\d{1,7}(\.\d{1,2})?$/.test(String(v)),
    "Enter a valid amount with up to two decimal places.",
  );
  return Math.round(Number(v) * 100);
}
function email(v) {
  check(
    typeof v === "string" &&
      /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) &&
      v.length <= 254,
    "Enter a valid email.",
  );
  return v.toLowerCase();
}
function addUser(name, address, role, password) {
  check(
    typeof password === "string" &&
      password.trim().length >= 12 &&
      password.length <= 128,
    "Use 12–128 characters for the password.",
  );
  run(
    "INSERT INTO users(name,email,role,password) VALUES(?,?,?,?)",
    str(name, "name"),
    email(address),
    role,
    passwordHash(password),
  );
}
function writeCredentials(file, contents) {
  // Secure a fresh file before writing, including when replacing a previous seed.
  const temp = resolve(file) + "." + randomBytes(12).toString("hex") + ".tmp";
  writeFileSync(temp, "", { flag: "wx", mode: 0o600 });
  try {
    if (process.platform === "win32") {
      const identity = execFileSync(
        "whoami.exe",
        ["/user", "/fo", "csv", "/nh"],
        { encoding: "utf8", windowsHide: true },
      );
      const sid = identity.match(/S-1-[0-9-]+/)?.[0];
      check(sid, "Cannot identify the local account.");
      execFileSync(
        "icacls.exe",
        [temp, "/inheritance:r", "/grant:r", "*" + sid + ":F"],
        { windowsHide: true },
      );
    }
    writeFileSync(temp, contents);
    renameSync(temp, file);
  } finally {
    rmSync(temp, { force: true });
  }
}
function seed() {
  const demo =
    process.env.DEMO !== "0" && process.env.NODE_ENV !== "production";
  const password =
    process.env.ADMIN_PASSWORD || randomBytes(12).toString("base64url");
  const admin = process.env.ADMIN_EMAIL || "admin@stockroom.example";
  if (process.env.NODE_ENV === "production")
    check(
      process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD,
      "Supply ADMIN_EMAIL and ADMIN_PASSWORD for first setup.",
    );
  addUser("Ruturaj Padhy", admin, "admin", password);
  const staff = randomBytes(12).toString("base64url");
  if (demo)
    addUser("Warehouse Staff", "staff@stockroom.example", "staff", staff);
  if (!process.env.ADMIN_PASSWORD || demo)
    writeCredentials(
      process.env.ACCESS_FILE || ".local-access.txt",
      [
        !process.env.ADMIN_PASSWORD ? admin + " " + password : "",
        demo ? "staff@stockroom.example " + staff : "",
      ]
        .filter(Boolean)
        .join("\n"),
    );
  if (!demo) return;
  const suppliers = [
    ["Atlas Electronics", "Pune", "orders@atlas.example", "Aarav Shah", 4],
    ["Oak Office Supply", "Mumbai", "sales@oak.example", "Priya Rao", 3],
    ["Beam Lighting", "Delhi", "hello@beam.example", "Karan Roy", 5],
    ["Northline Tech", "Bengaluru", "sales@north.example", "Ria Das", 2],
  ];
  for (const s of suppliers)
    run(
      "INSERT INTO suppliers(name,city,email,contact,lead) VALUES(?,?,?,?,?)",
      ...s,
    );
  const products = [
    ["Wireless mouse", "MS-204", "Accessories", 6, 20, 480, 799, 1],
    ["USB-C hub", "HB-101", "Accessories", 0, 12, 1200, 1599, 1],
    ["Desk lamp", "DL-305", "Lighting", 4, 10, 820, 1099, 3],
    ["Laptop stand", "LS-207", "Office", 8, 15, 620, 950, 2],
    ["Mechanical keyboard", "KB-120", "Accessories", 82, 25, 2200, 3000, 1],
    ["Monitor arm", "MA-601", "Office", 32, 10, 2400, 3200, 2],
    ["USB-C cable", "CB-002", "Cables", 164, 40, 150, 299, 1],
    ["Webcam HD", "WC-208", "Video", 36, 12, 1590, 2100, 4],
  ];
  for (const [
    i,
    [name, sku, category, qty, min, cost, price, supplier],
  ] of products.entries()) {
    run(
      "INSERT INTO products(name,sku,barcode,category,cost,price,qty,threshold,bin,supplier) VALUES(?,?,?,?,?,?,?,?,?,?)",
      name,
      sku,
      String(8901234567890 + i),
      category,
      cost * 100,
      price * 100,
      0,
      min,
      "Aisle 2 / B-" + (14 + i),
      supplier,
    );
    const days = [6, 3, 5, 0, 4, 1, 0, 2],
      sold = [12, 15, 24, 4, 36, 12, 42, 25][i];
    const at = Date.now() - days[i] * 86400000 - i * 10000;
    move(i + 1, qty + sold, "Received", "Opening stock", 1, at - 3600000);
    move(i + 1, -sold, "Sold", "SO-" + (150 + i), 2, at);
  }
  for (const [id, product, qty, days] of [
    [1046, 3, 10, -2],
    [1047, 4, 20, 3],
    [1048, 2, 24, 5],
  ]) {
    const p = productById(product);
    run(
      "INSERT INTO orders(id,supplier,product,qty,cost,expected,created) VALUES(?,?,?,?,?,?,?)",
      id,
      p.supplier,
      product,
      qty,
      p.cost,
      Temporal.Now.plainDateISO("Asia/Kolkata").add({ days }).toString(),
      Date.now(),
    );
  }
}
const productById = (id) => {
  const p = one("SELECT * FROM products WHERE id=? AND archived=0", num(id, 1));
  check(p, "Product unavailable.", 404);
  return p;
};
function move(id, delta, kind, ref, user, at = Date.now()) {
  const p = productById(id);
  check(delta !== 0, "Quantity has not changed.");
  check(
    p.qty + delta >= 0 && p.qty + delta <= 1000000,
    "Stock must stay between 0 and 1,000,000 units.",
    409,
  );
  run("UPDATE products SET qty=qty+? WHERE id=?", delta, id);
  run(
    "INSERT INTO movements(product,delta,kind,ref,at,actor,cost,price) VALUES(?,?,?,?,?,?,?,?)",
    id,
    delta,
    kind,
    ref,
    at,
    user,
    p.cost,
    p.price,
  );
}
export function initialize() {
  atomic(() => {
    db.exec(readFileSync("schema.sql", "utf8"));
    if (!one("SELECT id FROM users LIMIT 1")) seed();
  });
}
export function snapshot(user) {
  return {
    user,
    warehouse: one("SELECT warehouse FROM settings").warehouse,
    products: all("SELECT * FROM products ORDER BY id"),
    suppliers: all("SELECT * FROM suppliers"),
    orders: all("SELECT * FROM orders ORDER BY id DESC"),
    movements: all("SELECT * FROM movements ORDER BY at DESC,id DESC"),
    users:
      user.role === "admin" ? all("SELECT id,name,email,role FROM users") : [],
  };
}

export function mutate(action, p, user) {
  return atomic(() => {
    check(
      user.role === "admin" || ["move", "receive", "password"].includes(action),
      "Administrator access required.",
      403,
    );
    check(
      typeof p.key === "string" && /^[a-f0-9-]{36}$/.test(p.key),
      "Invalid submission.",
    );
    check(
      run("INSERT OR IGNORE INTO requests VALUES(?,?)", p.key, user.id).changes,
      "Already submitted. Refresh to see current stock.",
      409,
    );
    if (action === "move") {
      const product = productById(p.product);
      check(["Received", "Sold", "Adjustment"].includes(p.kind));
      const count = num(p.qty, p.kind === "Adjustment" ? 0 : 1);
      if (p.kind === "Adjustment")
        check(
          product.qty === num(p.previous),
          "Stock changed. Refresh before adjusting.",
          409,
        );
      move(
        product.id,
        p.kind === "Adjustment"
          ? count - product.qty
          : p.kind === "Sold"
            ? -count
            : count,
        p.kind,
        p.ref ? str(p.ref, "reference") : "Manual",
        user.id,
      );
    } else if (action === "product") {
      const data = [
        str(p.name, "product"),
        str(p.sku, "SKU"),
        p.barcode ? str(p.barcode, "barcode") : null,
        str(p.category, "category"),
        money(p.cost),
        money(p.price),
        num(p.threshold),
        str(p.bin, "bin location"),
        num(p.supplier, 1),
      ];
      if (p.id) {
        productById(p.id);
        run(
          "UPDATE products SET name=?,sku=?,barcode=?,category=?,cost=?,price=?,threshold=?,bin=?,supplier=? WHERE id=?",
          ...data,
          p.id,
        );
      } else {
        const id = run(
          "INSERT INTO products(name,sku,barcode,category,cost,price,threshold,bin,supplier,qty) VALUES(?,?,?,?,?,?,?,?,?,0)",
          ...data,
        ).lastInsertRowid;
        if (num(p.qty)) move(id, +p.qty, "Received", "Opening stock", user.id);
      }
    } else if (action === "archive") {
      const product = productById(p.id);
      check(
        !product.qty &&
          !one(
            "SELECT id FROM orders WHERE product=? AND received IS NULL",
            product.id,
          ),
        "Clear stock and receive pending orders before archiving.",
      );
      run("UPDATE products SET archived=1 WHERE id=?", product.id);
    } else if (action === "supplier") {
      const data = [
        str(p.name, "supplier"),
        str(p.city, "city"),
        email(p.email),
        str(p.contact, "contact"),
        num(p.lead, 0, 365),
      ];
      if (p.id)
        check(
          run(
            "UPDATE suppliers SET name=?,city=?,email=?,contact=?,lead=? WHERE id=?",
            ...data,
            num(p.id, 1),
          ).changes,
        );
      else
        run(
          "INSERT INTO suppliers(name,city,email,contact,lead) VALUES(?,?,?,?,?)",
          ...data,
        );
    } else if (action === "order") {
      const product = productById(p.product);
      check(
        product.supplier === num(p.supplier, 1),
        "Select a product from this supplier.",
      );
      check(
        /^\d{4}-\d\d-\d\d$/.test(p.expected) &&
          Number.isFinite(Date.parse(p.expected)) &&
          new Date(p.expected).toISOString().startsWith(p.expected),
        "Choose a valid date.",
      );
      run(
        "INSERT INTO orders(supplier,product,qty,cost,expected,created) VALUES(?,?,?,?,?,?)",
        product.supplier,
        product.id,
        num(p.qty, 1),
        money(p.cost),
        p.expected,
        Date.now(),
      );
    } else if (action === "receive") {
      const order = one(
        "SELECT * FROM orders WHERE id=? AND received IS NULL",
        num(p.id, 1),
      );
      check(order, "Order already received or unavailable.", 409);
      move(order.product, order.qty, "Received", "PO-" + order.id, user.id);
      run("UPDATE orders SET received=? WHERE id=?", Date.now(), order.id);
    } else if (action === "settings") {
      run("UPDATE settings SET warehouse=?", str(p.warehouse, "warehouse"));
    } else if (action === "staff")
      addUser(p.name, p.email, "staff", p.password);
    else if (action === "password") {
      const id = user.role === "admin" && p.id ? num(p.id, 1) : user.id;
      check(
        typeof p.password === "string" &&
          p.password.trim().length >= 12 &&
          p.password.length <= 128,
        "Use 12–128 characters.",
      );
      if (id === user.id)
        check(
          verify(
            String(p.current),
            one("SELECT password FROM users WHERE id=?", id).password,
          ),
          "Incorrect current password.",
        );
      check(
        run(
          "UPDATE users SET password=? WHERE id=?",
          passwordHash(p.password),
          id,
        ).changes,
      );
      run("DELETE FROM sessions WHERE user=?", id);
    } else check(false, "Unknown action.", 404);
  });
}
