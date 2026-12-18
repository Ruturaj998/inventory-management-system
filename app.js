import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-600.css";
import "./style.css";

const $ = (s) => document.querySelector(s),
  app = $("#app"),
  modal = $("#modal");
const escape = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (x) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        x
      ],
  );
const money = (v) =>
  (v / 100).toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
const day = (t) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(t);
const time = (t) =>
  new Date(t).toLocaleString("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    day: "numeric",
    month: "short",
  });
const pages = [
  "Overview",
  "Inventory",
  "Stock movements",
  "Suppliers",
  "Purchase orders",
  "Reports",
  "Settings",
];
const btn = (text, action, id = "", cls = "") =>
  `<button type="button" class="${cls}" data-do="${action}" data-id="${escape(id)}">${escape(text)}</button>`;
const field = (label, name, value = "", type = "text", attrs = "required") =>
  `<label>${label}<input name="${name}" value="${escape(value)}" type="${type}" ${attrs}></label>`;
const number = (label, name, v, min = 0) =>
  field(label, name, v, "number", `min="${min}" required step="1"`);
const amount = (label, name, v) =>
  field(label, name, v, "number", 'min="0" required step="0.01"');
const options = (list, value) =>
  list
    .map(
      ([id, name]) =>
        `<option value="${escape(id)}" ${String(id) === String(value) ? "selected" : ""}>${escape(name)}</option>`,
    )
    .join("");
const select = (label, name, list, value) =>
  `<label>${label}<select required name="${name}">${options(list, value)}</select></label>`;
const submit = (label) =>
  `<button class="primary" type="submit">${label}</button>`;
const badge = (s) =>
  `<span class="badge ${["Out of stock", "Low stock", "Pending", "Overdue"].includes(s) ? "warn" : ""}">${escape(s)}</span>`;
const status = (p) =>
  !p.qty ? "Out of stock" : p.qty <= p.threshold ? "Low stock" : "In stock";
const product = (id) => state.products.find((p) => p.id === +id);
const supplier = (id) => state.suppliers.find((s) => s.id === +id);
const active = () => state.products.filter((p) => !p.archived);
const admin = () => state.user.role === "admin";
const names = (list) => list.map((p) => [p.id, p.name]);
let state,
  page = 0,
  category = "",
  filter = "",
  offset = 0,
  selected = 0,
  stopCamera,
  timer;
function toast(s) {
  clearTimeout(timer);
  $("#toast").textContent = s;
  $("#toast").hidden = false;
  timer = setTimeout(() => ($("#toast").hidden = true), 5000);
}
async function api(path, data) {
  const res = await fetch(
    "/api/" + path,
    data
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      : {},
  );
  const result = await res.json();
  if (!res.ok) {
    if (res.status === 401) {
      modal.close();
      login();
    }
    throw Error(result.error);
  }
  return result;
}
async function refresh() {
  state = await api("state");
  if (!state.user) return login();
  render();
}
function login() {
  app.innerHTML = `<main class="login"><section><h2>Stockroom</h2><h1>Every item,<br><span>accounted for.</span></h1><p>Manage inventory, orders and suppliers in one place.</p></section><form data-api="login"><h1>Sign in</h1><p>Access your warehouse workspace.</p><div class="roles"><label><input type="radio" name="role" value="staff" checked>Staff</label><label><input type="radio" name="role" value="admin">Administrator</label></div>${field("Work email", "email", "", "email", 'required autocomplete="username"')}${field("Password", "password", "", "password", 'required autocomplete="current-password"')}${btn("Forgot password?", "forgot", "", "link")}${submit("Sign in to Stockroom  →")}</form></main>`;
}
function route(n, id = 0) {
  page = n;
  selected = +id;
  category = "";
  filter = "";
  offset = 0;
  modal.close();
  render();
  window.scrollTo(0, 0);
}
function render() {
  const u = state.user;
  app.innerHTML = `<div class="layout"><aside><h2>Stockroom</h2><small>WORKSPACE</small>${pages.map((name, i) => btn(name, "nav", i, i === page ? "current" : "")).join("")}<div class="profile"><b>${escape(
    u.name
      .split(" ")
      .map((w) => w[0])
      .join("")
      .slice(0, 2),
  )}</b><div>${escape(u.name)}<small>${admin() ? "Administrator" : "Staff"}</small></div></div></aside><main><header>${btn("☰", "menu", "", "mobile")}<strong>${escape(state.warehouse)}</strong><div class="search"><input id="search" placeholder="Search products, SKUs or suppliers" aria-label="Search products or suppliers"><kbd>Ctrl K</kbd><div id="results" hidden></div></div>${btn("Scan barcode", "scan", "", "soft")}</header><div class="content"><div class="title"><h1>${pages[page]}</h1>${[admin() ? btn("＋  Add product", "product", "", "primary") : btn("＋  New entry", "nav", 2, "primary"), admin() ? btn("＋  Add product", "product", "", "primary") : "", btn("＋  New entry", "nav", 2, "primary"), admin() ? btn("＋  Add supplier", "supplier", "", "primary") : "", admin() ? btn("＋  New order", "order", "", "primary") : "", btn("Export CSV", "export", "", "primary"), btn("Sign out", "logout")][page]}</div><div id="body">${[overview, inventory, movements, suppliers, orders, reports, settings][page]()}</div></div></main></div>`;
  $("#search").oninput = (e) => {
    const q = e.target.value.trim().toLowerCase(),
      el = $("#results");
    el.hidden = !q;
    el.innerHTML =
      [
        ...active()
          .filter((p) =>
            [p.name, p.sku, p.barcode].join(" ").toLowerCase().includes(q),
          )
          .map((p) => btn(p.name + " · " + p.sku, "view", p.id)),
        ...state.suppliers
          .filter((s) => s.name.toLowerCase().includes(q))
          .map((s) => btn(s.name + " · Supplier", "supplierView", s.id)),
      ]
        .slice(0, 10)
        .join("") || "No matches";
  };
  bindForms(app);
}
function table(title, headers, rows, action = "") {
  return `<section class="card table"><div class="heading"><h2>${title}</h2>${action}</div><div class="scroll"><table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>${rows.length ? "" : '<p class="empty">No matching records.</p>'}</div></section>`;
}
function productTable(list, title, action = "") {
  return table(
    title,
    ["Product", "SKU", "Category", "On hand", "Reorder at", "Status"],
    list.map((p) => [
      btn(p.name, "view", p.id, "plain"),
      escape(p.sku),
      escape(p.category),
      p.qty,
      p.threshold,
      badge(status(p)),
    ]),
    action,
  );
}
function chart() {
  const days = Array.from(
    { length: 7 },
    (_, i) => Date.now() - (6 - i) * 86400000,
  );
  const sums = days.map((d) =>
    state.movements
      .filter((m) => day(m.at) === day(d))
      .reduce(
        (a, m) => {
          a[m.delta > 0 ? 0 : 1] += Math.abs(m.delta);
          return a;
        },
        [0, 0],
      ),
  );
  const max = Math.max(4, Math.ceil(Math.max(...sums.flat()) / 4) * 4);
  return `<section class="card pad"><div class="heading"><h2>Stock movement</h2><div class="legend">● &nbsp;Stock in &nbsp; <span>● &nbsp;Stock out</span></div></div><p>Units received and dispatched · Last 7 days</p><div class="chart">${[0, 1, 2, 3, 4].map((i) => `<div class="line" style="top:${25 * i}%"><span>${max - (i * max) / 4}</span></div>`).join("")}${sums.map(([a, b], i) => `<div class="pair" aria-label="${day(days[i])}: ${a} in, ${b} out" title="${a} in, ${b} out"><i style="height:${(100 * a) / max}%"></i><i style="height:${(100 * b) / max}%"></i><span>${new Date(days[i]).toLocaleDateString("en", { weekday: "short", timeZone: "Asia/Kolkata" })}</span></div>`).join("")}</div></section>`;
}
function overview() {
  const list = active(),
    low = list.filter((p) => p.qty <= p.threshold);
  const metrics = [
    [
      "Inventory value",
      money(list.reduce((s, p) => s + p.qty * p.cost, 0)),
      "At current unit cost",
    ],
    [
      "Total products",
      list.length,
      list.reduce((s, p) => s + p.qty, 0) + " units on hand",
    ],
    ["Low stock", low.filter((p) => p.qty).length, "Review reorder levels"],
    ["Out of stock", low.filter((p) => !p.qty).length, "Requires attention"],
  ];
  return `<div class="metrics">${metrics.map(([k, v, h], i) => `<button data-do="metric" data-id="${i}">${k}<strong>${v}</strong><small>${h}</small></button>`).join("")}</div><div class="split">${chart()}<section class="card pad"><h2>Recent activity</h2>${
    state.movements
      .slice(0, 4)
      .map(
        (m) =>
          `<div class="activity"><div><b>${escape(product(m.product).name)}</b><p>${m.kind} ${Math.abs(m.delta)} units</p></div><small>${time(m.at)}</small></div>`,
      )
      .join("") || "<p>No stock movements yet.</p>"
  }</section></div>${productTable(low.slice(0, 3), "Reorder priorities", btn("View inventory →", "nav", 1, "link"))}`;
}
function inventory() {
  const list = active().filter(
    (p) =>
      (!filter || status(p) === filter) &&
      (!category || p.category === category),
  );
  if (offset >= list.length) offset = 0;
  return `<div class="tools">${["", "Low stock", "Out of stock"].map((f) => btn((f || "All products") + "   " + active().filter((p) => !f || status(p) === f).length, "filter", f, f === filter ? "dark" : "")).join("")}<select id="category" aria-label="Category">${options([["", "All categories"], ...Array.from(new Set(active().map((p) => p.category)), (v) => [v, v])], category)}</select></div>${productTable(list.slice(offset, offset + 8), "Product catalogue", btn("Export CSV", "productsCSV", "", "link"))}<div class="tools"><p>${list.length ? offset + 1 : 0}–${Math.min(offset + 8, list.length)} of ${list.length} products</p>${offset ? btn("← Previous", "offset", offset - 8) : ""}${offset + 8 < list.length ? btn("Next →", "offset", offset + 8) : ""}</div>`;
}

function movementForm(id, scan = false, kind = "Received") {
  const p = product(id) || active()[0];
  if (!p) return "<p>Add a product before recording stock.</p>";
  return `<form data-api="move"><h2>${scan ? escape(p.name) : "Record stock movement"}</h2>${scan ? `<p>${escape(p.sku)} · ${escape(p.bin)}</p>` : ""}<div class="tools">${["Received", "Sold", "Adjustment"].map((k, i) => btn(["Stock in", "Stock out", "Adjustment"][i], "kind", k, kind === k ? "primary" : "")).join("")}</div><div class="fields">${select(
    "Product or barcode",
    "product",
    active().map((x) => [x.id, x.name + " · " + x.sku]),
    p.id,
  )}${number(kind === "Adjustment" ? "New quantity" : "Quantity", "qty", kind === "Adjustment" ? p.qty : 1, kind === "Adjustment" ? 0 : 1)}${field("Reference", "ref", "", "text", 'placeholder="Optional"')}</div><input type="hidden" name="kind" value="${kind}"><input type="hidden" name="previous" value="${p.qty}"><div class="heading"><b class="projection"></b>${submit("Save movement")}</div></form>`;
}
function historyTable(list) {
  return table(
    "Movement history",
    ["Time", "Product", "Reference", "Quantity", "Type"],
    list.map((m) => [
      time(m.at),
      btn(product(m.product).name, "view", m.product, "plain"),
      escape(m.ref),
      (m.delta > 0 ? "+" : "") + m.delta,
      badge(m.kind),
    ]),
    btn("Export CSV", "export", "", "link"),
  );
}
function movements() {
  return movementForm(selected) + historyTable(state.movements);
}
function suppliers() {
  const s = supplier(selected) || state.suppliers[0];
  return (
    table(
      "Supplier directory",
      ["Supplier", "City", "Email", "Open orders"],
      state.suppliers.map((x) => [
        btn(x.name, "supplierView", x.id, "plain"),
        escape(x.city),
        escape(x.email),
        state.orders.filter((o) => o.supplier === x.id && !o.received).length,
      ]),
    ) +
    (s
      ? `<section class="card pad detail"><div class="heading"><h2>${escape(s.name)}</h2>${admin() ? btn("Edit", "supplier", s.id) + btn("Create order", "order", s.id, "primary") : ""}</div><p>${escape(s.contact)} · ${escape(s.email)} · ${s.lead} days lead time</p><h3>Supplied products</h3>${
          active()
            .filter((p) => p.supplier === s.id)
            .map((p) => btn(p.name, "view", p.id, "link"))
            .join(" ") || "No products linked"
        }</section>`
      : "")
  );
}
function orders() {
  const o = state.orders.find((x) => x.id === selected) || state.orders[0];
  return (
    table(
      "Purchase orders",
      ["Order", "Supplier", "Expected", "Total", "Status"],
      state.orders.map((x) => [
        btn("PO-" + x.id, "orderView", x.id, "plain"),
        escape(supplier(x.supplier).name),
        x.expected,
        money(x.cost * x.qty),
        badge(
          x.received
            ? "Received"
            : x.expected < day(Date.now())
              ? "Overdue"
              : "Pending",
        ),
      ]),
    ) +
    (o
      ? `<section class="card pad detail" id="receipt"><h2>PO-${o.id} &nbsp; / &nbsp; ${escape(supplier(o.supplier).name)}</h2><p>Delivery to ${escape(state.warehouse)} · Expected ${o.expected}</p>${table("Order details", ["Product", "Units", "Unit cost", "Subtotal"], [[escape(product(o.product).name), o.qty, money(o.cost), money(o.qty * o.cost)]])}<div class="heading">${btn("Print / Save PDF", "print")}${o.received ? "Received " + time(o.received) : btn("Receive stock", "receive", o.id, "primary")}</div></section>`
      : "")
  );
}
function reports() {
  const sales = state.movements.filter((m) => m.kind === "Sold");
  return (
    chart() +
    table(
      "Sales by product",
      ["Product", "Units sold", "Sales value", "Gross profit"],
      state.products.flatMap((p) => {
        const rows = sales.filter((m) => m.product === p.id);
        if (!rows.length) return [];
        return [
          [
            escape(p.name),
            rows.reduce((s, m) => s - m.delta, 0),
            money(rows.reduce((s, m) => s - m.delta * m.price, 0)),
            money(rows.reduce((s, m) => s - m.delta * (m.price - m.cost), 0)),
          ],
        ];
      }),
    ) +
    historyTable(state.movements)
  );
}
function settings() {
  return (
    (admin()
      ? `<form data-api="settings"><h2>Warehouse</h2>${field("Warehouse name", "warehouse", state.warehouse)}${submit("Save settings")}</form>` +
        table(
          "Team",
          ["Name", "Email", "Role", "Access"],
          state.users.map((u) => [
            escape(u.name),
            escape(u.email),
            u.role,
            u.id === state.user.id
              ? "You"
              : btn("Reset password", "reset", u.id),
          ]),
          btn("Add staff", "staff", "", "primary"),
        )
      : "") +
    `<form data-api="password"><h2>Change password</h2>${field("Current password", "current", "", "password")}${passwordField()}${submit("Change and sign out")}</form>`
  );
}
function passwordField() {
  return field(
    "New password",
    "password",
    "",
    "password",
    'required minlength="12" maxlength="128" autocomplete="new-password"',
  );
}
function popup(title, body) {
  modal.innerHTML = `<div class="heading"><h2>${escape(title)}</h2>${btn("Close", "close", "", "link")}</div>${body}<div id="alert" role="alert"></div>`;
  if (!modal.open) modal.showModal();
  bindForms(modal);
}
function editor(action, title, body, id = "") {
  popup(
    title,
    `<form data-api="${action}"><input type="hidden" name="id" value="${id}">${body}${submit("Save " + { product: "product", order: "order", supplier: "supplier", staff: "account", password: "password" }[action])}</form>`,
  );
}
function editProduct(id) {
  if (!state.suppliers.length)
    return popup(
      "Add a supplier first",
      btn("Add supplier", "supplier", "", "primary"),
    );
  const p = product(id) || {};
  editor(
    "product",
    id ? "Edit product" : "Add product",
    field("Product name", "name", p.name) +
      `<div class="fields">${field("SKU", "sku", p.sku)}${field("Category", "category", p.category)}</div>` +
      field("Barcode", "barcode", p.barcode, "text", 'maxlength="150"') +
      `<div class="fields">${amount("Cost per unit (₹)", "cost", (p.cost || 0) / 100)}${amount("Selling price (₹)", "price", (p.price || 0) / 100)}</div>` +
      select(
        "Preferred supplier",
        "supplier",
        names(state.suppliers),
        p.supplier,
      ) +
      `<div class="fields">${id ? "" : number("Opening quantity", "qty", 0)}${number("Reorder at", "threshold", p.threshold ?? 10)}${field("Bin location", "bin", p.bin)}</div>` +
      (id ? btn("Archive product", "archive", id) : ""),
    id,
  );
}
function editSupplier(id) {
  const s = supplier(id) || {};
  editor(
    "supplier",
    id ? "Edit supplier" : "Add supplier",
    field("Supplier name", "name", s.name) +
      field("City", "city", s.city) +
      field("Contact person", "contact", s.contact) +
      field("Email", "email", s.email, "email") +
      number("Lead time in days", "lead", s.lead ?? 3),
    id,
  );
}
function newOrder(id) {
  if (!active().length)
    return popup(
      "Add a product first",
      btn("Add product", "product", "", "primary"),
    );
  const s = supplier(id) || supplier(active()[0].supplier);
  editor(
    "order",
    "New purchase order",
    select("Supplier", "supplier", names(state.suppliers), s.id) +
      select("Product", "product", []) +
      number("Units", "qty", 1, 1) +
      amount("Unit cost (₹)", "cost", 0) +
      field("Expected delivery", "expected", "", "date"),
  );
  const f = modal.querySelector("form").elements;
  f.product.onchange = () => {
    f.cost.value = (product(f.product.value)?.cost || 0) / 100;
  };
  f.supplier.onchange = () => {
    const vendor = supplier(f.supplier.value);
    f.product.innerHTML =
      options(names(active().filter((p) => p.supplier === vendor.id))) ||
      '<option value="">No assigned products</option>';
    f.expected.value = day(Date.now() + vendor.lead * 86400000);
    f.product.onchange();
  };
  f.supplier.onchange();
}
function view(id) {
  const p = product(id);
  popup(
    p.name,
    `<p>${escape(p.sku)} · ${escape(p.category)} · ${escape(p.bin)}</p><h1>${p.qty} units ${badge(status(p))}</h1><p>Cost ${money(p.cost)} · Price ${money(p.price)} · Reorder at ${p.threshold}</p><p>${escape(supplier(p.supplier).name)} · Barcode ${escape(p.barcode || "Unassigned")}</p><div class="tools">${p.archived ? "Archived" : btn("Update stock", "stock", id, "primary") + (admin() ? btn("Edit product", "product", id) : "")}</div>`,
  );
}
function bindForms(root) {
  const f = root.querySelector("form[data-api=move]");
  if (!f) return;
  const el = f.elements;
  const kind = el.kind.value;
  function update() {
    const previous = Number(el.previous.value);
    const qty = Number(el.qty.value);
    const next =
      kind === "Adjustment" ? qty : previous + (kind === "Sold" ? -qty : qty);
    f.querySelector(".projection").textContent =
      "On hand   " + previous + " → " + next + " units";
  }
  el.product.onchange = () => {
    el.previous.value = product(el.product.value).qty;
    if (kind === "Adjustment") el.qty.value = el.previous.value;
    update();
  };
  el.qty.oninput = update;
  update();
}

let scanVersion = 0;
function stop() {
  scanVersion++;
  stopCamera?.();
  stopCamera = null;
}
modal.onclose = stop;
function match(code, camera = false) {
  const matches = active().filter(
    (p) =>
      p.barcode === code ||
      (!camera && p.sku.toLowerCase() === code.toLowerCase()),
  );
  if (!matches.length) {
    $("#alert").textContent = "No product found. Check the barcode or SKU.";
    return;
  }
  stop();
  if (matches.length > 1) {
    popup(
      "Choose a product",
      matches
        .map((p) =>
          btn(
            p.name +
              " · " +
              (p.barcode === code ? "Barcode" : "SKU") +
              " " +
              code,
            "stock",
            p.id,
          ),
        )
        .join("<br>"),
    );
    return;
  }
  popup("Barcode detected", movementForm(matches[0].id, true));
}
async function scan() {
  stop();
  const v = scanVersion;
  popup(
    "Scan barcode",
    `<video muted autoplay playsinline></video><p id="hint">Allow camera access or enter the code below.</p><form data-api="scan">${field("Barcode or SKU", "code")}${submit("Find product")}</form>`,
  );
  try {
    const { BrowserMultiFormatReader } = await import("@zxing/browser");
    if (scanVersion !== v) return;
    const controls = await new BrowserMultiFormatReader().decodeFromVideoDevice(
      undefined,
      $("video"),
      (result) => {
        if (result && scanVersion === v) match(result.getText(), true);
      },
    );
    if (v !== scanVersion) controls.stop();
    else stopCamera = () => controls.stop();
  } catch {
    if (v === scanVersion)
      $("#hint").textContent =
        "Camera unavailable. Enter a barcode or SKU manually.";
  }
}
function csv(products) {
  const rows = products
    ? [
        [
          "Product",
          "SKU",
          "Category",
          "Quantity",
          "Reorder at",
          "Unit cost (INR)",
          "Price (INR)",
        ],
        ...active().map((p) => [
          p.name,
          p.sku,
          p.category,
          p.qty,
          p.threshold,
          p.cost / 100,
          p.price / 100,
        ]),
      ]
    : [
        ["Time (UTC)", "Product", "Type", "Quantity", "Reference"],
        ...state.movements.map((m) => [
          new Date(m.at).toISOString(),
          product(m.product).name,
          m.kind,
          m.delta,
          m.ref,
        ]),
      ];
  const text = rows
    .map((row) =>
      row
        .map(
          (v) =>
            '"' +
            (typeof v === "string" && /^\s*[=+\-@]/.test(v) ? "'" : "") +
            String(v).replaceAll('"', '""') +
            '"',
        )
        .join(","),
    )
    .join("\r\n");
  const link = document.createElement("a");
  link.download = products ? "products.csv" : "movements.csv";
  link.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}
function error(e) {
  if (modal.open) $("#alert").textContent = e.message;
  else toast(e.message);
}
async function save(action, data) {
  await api(action, data);
  modal.close();
  selected = 0;
  offset = 0;
  if (action === "login") {
    page = 0;
    filter = category = "";
  }
  if (action === "order") page = 4;
  if (action === "product" || action === "archive") {
    page = 1;
    filter = category = "";
  }
  if (action === "supplier") page = 3;
  const saved = action !== "login" && action !== "logout";
  app.innerHTML =
    '<main class="content" role="status">Refreshing workspace…</main>';
  try {
    await refresh();
    if (saved) toast("Changes saved");
  } catch {
    const message = saved
      ? "Changes saved. Do not submit again."
      : "Sign-in status updated.";
    app.innerHTML =
      '<main class="content" role="alert">' +
      message +
      " Could not refresh the workspace. " +
      btn("Reload workspace", "reload", "", "primary") +
      "</main>";
  }
}
document.onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target,
    action = f.dataset.api;
  if (f.dataset.busy) return;
  const data = Object.fromEntries(new FormData(f));
  if (action === "scan") return match(data.code.trim());
  f.dataset.busy = "1";
  f.dataset.key ||= crypto.randomUUID();
  try {
    await save(action, { ...data, key: f.dataset.key });
  } catch (e) {
    error(e);
  } finally {
    delete f.dataset.busy;
  }
};
document.onchange = (e) => {
  if (e.target.id === "category") {
    category = e.target.value;
    offset = 0;
    render();
  }
};
document.onkeydown = (e) => {
  if (
    (e.ctrlKey || e.metaKey) &&
    e.key.toLowerCase() === "k" &&
    $("#search") &&
    !modal.open
  ) {
    e.preventDefault();
    $("#search").focus();
  }
  if (e.key === "Escape") {
    $("#results")?.setAttribute("hidden", "");
    $("aside")?.classList.remove("open");
  }
};
document.onclick = async (e) => {
  const drawer = $("aside.open");
  if (drawer && !e.target.closest("aside button")) {
    drawer.classList.remove("open");
    return;
  }
  const b = e.target.closest("[data-do]");
  if (!e.target.closest(".search")) $("#results")?.setAttribute("hidden", "");
  if (!b) return;
  const { do: action, id } = b.dataset;
  try {
    switch (action) {
      case "reload":
        location.reload();
        break;
      case "nav":
        route(+id);
        break;
      case "menu":
        $("aside").classList.toggle("open");
        break;
      case "close":
        modal.close();
        break;
      case "logout":
        await save("logout", {});
        break;
      case "forgot":
        popup(
          "Account recovery",
          "<p>Ask your warehouse administrator to reset your staff password from Settings → Team. The server operator can reset the administrator password using the local reset command.</p>",
        );
        break;
      case "metric":
        filter = ["", "", "Low stock", "Out of stock"][id];
        page = 1;
        offset = 0;
        category = "";
        render();
        break;
      case "filter":
        filter = id;
        offset = 0;
        render();
        break;
      case "offset":
        offset = +id;
        render();
        break;
      case "view":
        view(id);
        break;
      case "product":
        editProduct(id);
        break;
      case "stock":
        popup("Update stock", movementForm(id, true));
        break;
      case "kind": {
        const f = b.closest("form"),
          prod = f.elements.product.value;
        const inDialog = !!f.closest("dialog");
        f.outerHTML = movementForm(prod, inDialog, id);
        bindForms(inDialog ? modal : app);
        break;
      }
      case "supplierView":
        route(3, id);
        $(".detail").scrollIntoView({ block: "nearest" });
        break;
      case "supplier":
        editSupplier(id);
        break;
      case "order":
        newOrder(id);
        break;
      case "orderView":
        route(4, id);
        $(".detail").scrollIntoView({ block: "nearest" });
        break;
      case "print":
        window.print();
        break;
      case "scan":
        await scan();
        break;
      case "export":
      case "productsCSV":
        csv(action === "productsCSV");
        break;
      case "staff":
        editor(
          "staff",
          "Add staff",
          field("Full name", "name") +
            field("Work email", "email", "", "email") +
            passwordField(),
        );
        break;
      case "reset":
        editor("password", "Reset staff password", passwordField(), id);
        break;
      case "archive":
      case "receive":
        if (
          confirm(
            action === "archive"
              ? "Archive this product?"
              : "Receive all units from PO-" + id + " into stock?",
          )
        ) {
          b.disabled = true;
          await save(action, { id, key: crypto.randomUUID() });
        }
        break;
    }
  } catch (e) {
    error(e);
  } finally {
    b.disabled = false;
  }
};
refresh().catch((e) => {
  app.textContent = "Unable to open Stockroom. Refresh to retry.";
  error(e);
});
