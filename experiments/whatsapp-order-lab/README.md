# WhatsApp order lab

A separate test server and dummy customer page. This folder does not import the
Crunchy Bag frontend, Django backend, menu API, table links, checkout, payments,
POS or kitchen. It has its own package.json, port, menu and local state.

**Deploying the main site alone will not publish `/setup`.** To run this lab on
crunchybag.com, follow [the separate VPS deployment steps](deploy/DEPLOYMENT.md).
They add its own Node service and `/whatsapp-lab/` Nginx location, with an optional
`/setup` redirect. No production ordering routes are replaced.

## Run a preview

Requires Node.js 22 or newer. In PowerShell:

```powershell
cd C:\Users\Suraj\Desktop\crunchy\crunchybag\experiments\whatsapp-order-lab
npm.cmd install
# If .env does not already exist, copy .env.example to .env first.
npm.cmd start
```

Open http://127.0.0.1:3199/ or http://127.0.0.1:3199/?table=T-04.
Choose quantities, enter a table and optional notes, then submit. In `dry-run`
mode, you receive an exact message preview, and nothing goes to WhatsApp.
Set `LAB_MODE=dry-run` in `.env` and restart if you want this preview mode.
The prepared local `.env` is set to `whatsapp` for your real pairing test.

The supplied local `.env` contains the requested fixed recipient with Nepal's
country code. That file, pairing sessions and test receipts are ignored by Git.
The recipient cannot be changed from a customer form or API payload.

## Send a real test order with Baileys

1. Set `LAB_RECIPIENT` in `.env` to the receiver's full international number.
   Set `LAB_MODE=whatsapp`. Stop and restart `npm.cmd start`.
2. Open http://127.0.0.1:3199/setup. Enter the owner setup token printed in the
   service terminal. The token is generated on startup unless `LAB_ADMIN_TOKEN`
   is configured in `.env`.
   The prepared local `.env` already contains that private setup token.
3. Click **Connect WhatsApp**. On the **sending** WhatsApp account, open
   **Linked devices → Link a device** and scan the pairing QR. Use a test sender
   account for this experiment. The sending account and fixed recipient can be
   separate accounts; pair the account you want to send from.
4. Wait for `connected`, open the customer test page, and submit. The customer
   stays on the page. The service sends the text order to the saved receiver.
5. Check the receiver's WhatsApp. A message ID alone stays **Delivery pending**.
   The page checks receipts for up to a minute and distinguishes server acceptance,
   device delivery, read receipts and reported failure. Keep the Node process running.
   The authenticated owner page shows the full receiver, linked sender, recent
   receipt states and recipient validation errors. Check both numbers carefully.
   If sender and receiver are the same account, inspect its Message yourself chat;
   use a separate sending account when testing incoming order notifications.

Each message includes a TEST label, reference, table, customer name when entered,
items, quantities, per-item preparation times, totals and notes. Prices are
computed from this folder's `menu.json`; the preparation estimate is a simple
maximum of sample item times, not a real kitchen promise.

QR pairing and credential storage use Baileys' established APIs. There is no
Chrome, Selenium, Puppeteer, paid messaging service or official Business API.
Baileys is an unofficial WhatsApp Web client; account restrictions and future
protocol changes remain possible. The multi-file session store is appropriate
for this local experiment, not a production session architecture.

## Isolation and delivery behavior

- Listens only on `127.0.0.1`. It is not automatically deployed by the main site
  build. The optional Nginx configuration exposes only `/whatsapp-lab/` over
  HTTPS; that mode requires `LAB_PUBLIC_ORIGIN`, an owner token and a separate
  customer test code. Keep the Node port private.
- The private pairing QR requires the setup token. It is not the existing table
  QR, and customers never see or need it. Do not share `.env` or `.local`.
- Test orders are stored in `.local/orders.json` only. No real restaurant order
  is created and no WhatsApp account is contacted in dry-run mode.
- Submissions use durable idempotency keys. A retry or reload reuses the key in
  that browser tab. If a connection fails after a send might have happened, the
  result is marked unknown and is not resent automatically. Check the receiving
  phone before explicitly starting another order.
- A receiver is checked through Baileys before sending. Receipt states are saved
  with the local order ledger. The last 100 outgoing payloads are kept in memory
  for Baileys' standard message retry callback; that retry cache does not survive
  a restart. Historical messages sent before receipt tracking was installed do
  not gain a reliable delivery status automatically.
- Each service allows ten submission requests per minute for local testing.
- To disconnect the linked sender, stop the service and remove its linked device
  from WhatsApp on the sending phone. Keep the session folder private.

## Verify

```powershell
npm.cmd test
```

Tests use a fake sender and never contact WhatsApp. They cover message content,
server-side totals, invalid items, duplicate sends, ambiguous results, saved
idempotency keys, setup protection, and isolation from `/table-qr`.

References: https://baileys.wiki/introduction and
https://baileys.wiki/authentication/qr-code.
