# Stockroom

A single-warehouse inventory application built with JavaScript, Vite, Node.js 26 and SQLite. Prices use Indian rupees stored as integer paise. Reporting dates use Asia/Kolkata.

## Local setup

Run these commands in the project directory with Node.js 26 and npm installed.

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd start
```

Open http://127.0.0.1:5183/ using that exact host. First startup creates stockroom.sqlite, eight demo products, sample movements, suppliers, orders and two random local logins in .local-access.txt. Select Administrator or Staff as appropriate. Keep the initial access file private and remove it after saving or changing the passwords. Changes persist across restarts. Use npm.cmd run dev to rebuild before starting after edits.

For a clean warehouse, stop the server and set $env:STOCK_DB = 'warehouse.sqlite' and $env:DEMO = '0' before starting with a new database. Set ADMIN_EMAIL and ADMIN_PASSWORD for an explicit first administrator. ACCESS_FILE overrides the initial local password file location. Back up the selected SQLite file while stopped. The application serves only compiled web assets and API endpoints.

## Workflows

Administrators manage products, suppliers, staff, warehouse settings and purchase orders. Add a supplier before creating its first product. Each purchase order covers one product and is received in full. Print an order to save a PDF. Both roles can record sales, receipts and stock corrections. Adjustment sets an absolute count. Archive requires zero stock and no open purchase orders. Search with Ctrl K. Camera scanning uses ZXing in a secure browser context with camera permission. Enter a barcode or SKU manually when a camera is unavailable.

Use Settings to change passwords or reset a staff member's password. To reset an administrator locally, use the same STOCK_DB as the running app.

```powershell
$secret = Read-Host 'New admin password' -AsSecureString
$env:NEW_ADMIN_PASSWORD = [System.Net.NetworkCredential]::new('', $secret).Password
try { npm.cmd run reset-admin -- admin@stockroom.example } finally { Remove-Item Env:NEW_ADMIN_PASSWORD }
```

PORT defaults to 5183. PUBLIC_ORIGIN must match the browser origin exactly. For HTTPS hosting set NODE_ENV to production, set PUBLIC_ORIGIN to the HTTPS origin and use a reverse proxy to the loopback listener. Supply first-admin credentials and a fresh database for a production setup. Sessions expire after eight hours. Failed sign-ins are limited by client address and account. For a trusted local reverse proxy, set TRUSTED_PROXY_IPS to its exact IP address (comma-separated for multiple peers). Configure the proxy to overwrite X-Real-IP with a single verified client IP. Leave the setting empty for direct connections.

## Checks

Run npm.cmd run lint, npm.cmd run build and npm.cmd test. The formatting check uses Prettier. The pretest script builds the browser assets automatically, so npm test also works directly after npm ci. Tests require installed Chrome and run against a temporary database on a separate port.
