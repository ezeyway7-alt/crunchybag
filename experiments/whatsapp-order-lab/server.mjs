import { createServer } from 'node:http';
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createOrderService, LabError } from './domain.mjs';
import { createTransport } from './whatsapp.mjs';
import { createRealMenu, realOrderMessage } from './real-menu.mjs';

const directory = dirname(fileURLToPath(import.meta.url));
export function createLabServer({ mode = 'dry-run', recipient = '', dataDirectory = join(directory, '.local'),
  adminToken = randomBytes(24).toString('hex'), publicOrigin = '', testToken = '', transport: suppliedTransport,
  catalog: suppliedCatalog, catalogOrigin = 'http://127.0.0.1:8010', catalogHost = 'crunchybag.com' } = {}) {
  if (publicOrigin && (new URL(publicOrigin).origin !== publicOrigin || !publicOrigin.startsWith('https://')))
    throw new Error('LAB_PUBLIC_ORIGIN must be an HTTPS origin without a trailing slash.');
  if (publicOrigin && (adminToken.length < 24 || testToken.length < 24))
    throw new Error('Public testing requires distinct LAB_ADMIN_TOKEN and LAB_TEST_TOKEN values of at least 24 characters.');
  if (publicOrigin && adminToken === testToken) throw new Error('Owner and customer test tokens must be different.');
  const menu = JSON.parse(readFileSync(join(directory, 'menu.json'), 'utf8'));
  const transport = suppliedTransport ?? createTransport({mode, recipient, authDirectory:join(dataDirectory, 'whatsapp-session')});
  mkdirSync(dataDirectory, {recursive:true, mode:0o700});
  const ledger = join(dataDirectory, 'orders.json');
  const service = createOrderService({menu, transport,
    load: () => existsSync(ledger) ? JSON.parse(readFileSync(ledger, 'utf8')) : [],
    save: rows => {
      writeFileSync(ledger + '.tmp', JSON.stringify(rows, null, 2), {mode:0o600});
      renameSync(ledger + '.tmp', ledger);
    }});
  const catalog = suppliedCatalog || createRealMenu({origin:catalogOrigin,host:catalogHost});
  const realLedger = join(dataDirectory,'whatsapp-table-orders.json');
  const realService = createOrderService({transport,prepare:input=>catalog.prepare(input),format:realOrderMessage,referencePrefix:'WA',
    load:()=>existsSync(realLedger)?JSON.parse(readFileSync(realLedger,'utf8')):[],
    save:rows=>{writeFileSync(realLedger+'.tmp',JSON.stringify(rows,null,2),{mode:0o600});renameSync(realLedger+'.tmp',realLedger);}});
  let windowStarted = Date.now(), submissions = 0, quotes = 0;
  const receiptData = row => ({id:row.id,status:row.status,message:row.message,totalAmount:row.totalAmount,
    deliveryStatus:row.deliveryStatus || (row.status === 'simulated' ? 'simulated' : 'pending')});
  const server = createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Robots-Tag', 'noindex, nofollow');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    const json = (status, data) => { response.writeHead(status, {'Content-Type':'application/json'}); response.end(JSON.stringify(data)); };
    try {
      const host = request.headers.host || '';
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) throw new LabError('This test service only accepts localhost requests.', 403);
      const url = new URL(request.url, `http://${host}`);
      const allowedOrigin = publicOrigin || url.origin;
      if (request.headers.origin && request.headers.origin !== allowedOrigin) throw new LabError('Cross-origin requests are disabled.', 403);
      if (url.pathname.startsWith('/api/admin/')) {
        const token = Buffer.from((request.headers.authorization || '').replace(/^Bearer /, ''));
        const expected = Buffer.from(adminToken);
        if (token.length !== expected.length || !timingSafeEqual(token, expected)) throw new LabError('Enter the setup token printed in the terminal.', 401);
      }
      if (request.method === 'GET' && url.pathname === '/api/menu') return json(200, {items:menu});
      if (request.method === 'GET' && url.pathname === '/api/status') return json(200, {...transport.status(),requiresAccessCode:!!publicOrigin});
      if (request.method === 'GET' && url.pathname === '/api/admin/status') return json(200, transport.adminStatus());
      if (request.method === 'GET' && url.pathname === '/api/table-context') return json(200,await catalog.context(url.searchParams.get('token')));
      if (request.method === 'GET' && url.pathname.startsWith('/api/table-orders/')) {
        const row = realService.find(url.pathname.slice('/api/table-orders/'.length),request.headers['idempotency-key']);
        if (!row) throw new LabError('Order not found for this submission.',404);
        return json(200,receiptData(row));
      }
      if (url.pathname === '/api/orders' || url.pathname.startsWith('/api/orders/')) {
        if (publicOrigin) {
          const supplied = Buffer.from(request.headers['x-lab-test-token'] || '');
          const expected = Buffer.from(testToken);
          if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected))
            throw new LabError('Enter the test access code supplied by the restaurant owner.', 401);
        }
        if (request.method === 'GET' && url.pathname.startsWith('/api/orders/')) {
          const row = service.find(url.pathname.slice('/api/orders/'.length),request.headers['idempotency-key']);
          if (!row) throw new LabError('Test order not found for this submission key.',404);
          return json(200,receiptData(row));
        }
      }
      if (request.method === 'POST') {
        if (!String(request.headers['content-type']).startsWith('application/json')) throw new LabError('Use a JSON request.', 415);
        if (url.pathname === '/api/admin/connect') { await transport.connect(); return json(202, transport.adminStatus()); }
        if (['/api/orders','/api/table-quote','/api/table-orders'].includes(url.pathname)) {
          if (Date.now() - windowStarted > 60000) { windowStarted = Date.now(); submissions = 0; quotes = 0; }
          if (url.pathname==='/api/table-quote' ? ++quotes>120 : ++submissions>20) throw new LabError('Please wait one minute before trying again.', 429);
          const chunks = []; let size = 0;
          for await (const chunk of request) {
            size += chunk.length;
            if (size > 32768) throw new LabError('Order is too large.', 413);
            chunks.push(chunk);
          }
          let input;
          try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
          catch { throw new LabError('Invalid JSON.'); }
          if (url.pathname === '/api/table-quote') return json(200,await catalog.quote(input));
          const row = await (url.pathname === '/api/table-orders' ? realService : service).submit(input, request.headers['idempotency-key']);
          return json(200, receiptData(row));
        }
      }
      const assets = {'/':'index.html', '/setup':'setup.html', '/app.js':'app.js', '/setup.js':'setup.js', '/style.css':'style.css'};
      if (['GET','HEAD'].includes(request.method) && assets[url.pathname]) {
        const name = assets[url.pathname];
        response.writeHead(200, {'Content-Type':name.endsWith('.html')?'text/html; charset=utf-8':name.endsWith('.css')?'text/css':'text/javascript'});
        return response.end(request.method === 'HEAD' ? undefined : readFileSync(join(directory, 'public', name)));
      }
      json(404, {error:'Test route not found.'});
    } catch (error) {
      if (!response.headersSent) json(error.status || 500, {error:error instanceof LabError ? error.message : 'The test service could not complete this request. Check its configuration and connection.',...(error.code?{code:error.code}:{})});
      else response.end();
    }
  });
  server.on('close', () => transport.close());
  return {server, adminToken};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(process.env.LAB_PORT || 3199);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('LAB_PORT must be between 1024 and 65535.');
  const {server, adminToken} = createLabServer({mode:process.env.LAB_MODE || 'dry-run', recipient:process.env.LAB_RECIPIENT || '',
    publicOrigin:process.env.LAB_PUBLIC_ORIGIN || '', testToken:process.env.LAB_TEST_TOKEN || '',
    catalogOrigin:process.env.LAB_CATALOG_ORIGIN || 'http://127.0.0.1:8010', catalogHost:process.env.LAB_CATALOG_HOST || 'crunchybag.com',
    ...(process.env.LAB_DATA_DIR ? {dataDirectory:process.env.LAB_DATA_DIR} : {}),
    ...(process.env.LAB_ADMIN_TOKEN ? {adminToken:process.env.LAB_ADMIN_TOKEN} : {})});
  server.listen(port, '127.0.0.1', () => {
    console.log(`\nCustomer test page: http://127.0.0.1:${port}/\nOwner pairing page: http://127.0.0.1:${port}/setup`);
    console.log(`Owner setup token: ${process.env.LAB_ADMIN_TOKEN ? 'see LAB_ADMIN_TOKEN in the private .env file' : adminToken}\nMode: ${process.env.LAB_MODE || 'dry-run'}\nExisting Crunchy Bag order routes are not connected to this service.\n`);
  });
  for (const signal of ['SIGINT','SIGTERM']) process.on(signal, () => {
    server.close(() => process.exit(0));
    server.closeAllConnections();
  });
}
