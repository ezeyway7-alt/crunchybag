# Publish the separate WhatsApp lab on the existing VPS

The main frontend build serves `dist`. It does not start the lab's Node server,
so uploading/building the main site alone leaves `/setup` as a website 404.
The lab needs its own process plus an Nginx proxy location.

These instructions assume the repository is `/opt/crunchybag`, as in the existing
frontend deployment guide. Adjust the paths and the systemd `ExecStart` if your
checkout or system Node binary is elsewhere. Node 22 or newer is required.
Do not replace your complete Nginx config with this folder's location fragment.

## 1. Install the lab's separate dependencies

Deploy the whole `experiments/whatsapp-order-lab` directory, including its own
package-lock.json. On the VPS:

```sh
cd /opt/crunchybag/experiments/whatsapp-order-lab
node --version
npm ci --omit=dev
```

Create `.env` on the VPS; it is intentionally not included in Git. Do not copy
your local WhatsApp session folder onto the server. Use the following values,
replacing both token placeholders with different randomly generated values:

```dotenv
LAB_MODE=whatsapp
LAB_PORT=3199
LAB_RECIPIENT=9779805996874
LAB_PUBLIC_ORIGIN=https://crunchybag.com
LAB_ADMIN_TOKEN=REPLACE_WITH_RANDOM_OWNER_TOKEN
LAB_TEST_TOKEN=REPLACE_WITH_DIFFERENT_RANDOM_CUSTOMER_CODE
```

Generate each token separately with `openssl rand -hex 24`. The owner token
protects pairing; the customer code limits real test sends to invited testers.
Never put these tokens into public frontend files. A public configuration will
refuse to start without two distinct tokens of at least 24 characters.

## 2. Start its own service

The supplied service uses the standard `www-data` account and `/usr/bin/node`.
Confirm the system Node path with `command -v node`. If Node is installed only
under a root user's nvm directory, install a supported system Node or adjust
the service to an executable accessible by its user.

```sh
cd /opt/crunchybag/experiments/whatsapp-order-lab
sudo install -d -o www-data -g www-data -m 700 .local
sudo chown root:www-data .env
sudo chmod 640 .env
sudo install -m 644 deploy/crunchy-whatsapp-lab.service /etc/systemd/system/crunchy-whatsapp-lab.service
sudo systemctl daemon-reload
sudo systemctl enable --now crunchy-whatsapp-lab
sudo systemctl status crunchy-whatsapp-lab --no-pager
curl -f http://127.0.0.1:3199/api/status
```

If already installed, deploy the changed files and run
`sudo systemctl restart crunchy-whatsapp-lab` instead. The session and test ledger
remain in `.local`. Logs: `sudo journalctl -u crunchy-whatsapp-lab -n 50 --no-pager`.
With the configured owner token, startup logs point to `.env` without printing it.

## 3. Add only the lab's Nginx locations

Open the existing HTTPS server block for `crunchybag.com`, usually in
`/etc/nginx/sites-available/crunchybag.com`. Add the contents of
`deploy/nginx-location.conf` inside that block, or include its absolute path:

```nginx
include /opt/crunchybag/experiments/whatsapp-order-lab/deploy/nginx-location.conf;
```

Keep the existing production API, WebSocket, checkout, table QR, static assets,
and frontend locations intact. Do not add another `location /` or override the
existing `/api/` block. Then validate and reload:

```sh
sudo nginx -t
sudo systemctl reload nginx
curl -I https://crunchybag.com/setup
curl -I https://crunchybag.com/whatsapp-lab/setup
curl https://crunchybag.com/whatsapp-lab/api/status
```

`/setup` should redirect to `/whatsapp-lab/setup`. The setup page should return
200. Its scripts, styles and `/whatsapp-lab/api/status` must also return 200.
If Cloudflare cached the old `/setup` 404, purge just that URL and the lab paths,
or check with browser caching disabled. Bypass CDN cache for `/whatsapp-lab/*`.

## 4. Pair and test

- Owner: https://crunchybag.com/whatsapp-lab/setup. Enter `LAB_ADMIN_TOKEN`, click
  Connect WhatsApp, and scan the QR from the sending phone's Linked devices.
- Customer test: https://crunchybag.com/whatsapp-lab/?table=T-04. Enter
  `LAB_TEST_TOKEN`, choose items and submit. Check the saved receiving number.
- Verify an existing table QR link, checkout, POS and website menu still work.

The existing table-order flow has no integration with the lab. These are dummy
orders and text messages only. None of these changes are deployed by editing
local files; the service and Nginx steps above must run on the VPS.
