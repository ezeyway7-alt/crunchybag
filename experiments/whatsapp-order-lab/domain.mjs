import { randomUUID, createHash } from 'node:crypto';

export class LabError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

export function recipientNumber(value) {
  const number = String(value || '').replace(/[+\s()-]/g, '');
  if (!/^[1-9]\d{7,14}$/.test(number)) throw new LabError('Set LAB_RECIPIENT with its international country code.', 503);
  return number;
}

function text(value, label, maximum, required = false) {
  if (typeof value !== 'string' || value.length > maximum || (required && !value.trim()))
    throw new LabError(`${label} must be ${required ? 'nonempty and ' : ''}at most ${maximum} characters.`);
  return value.trim().replace(/[\r\n\t\u0000-\u001f]/g, ' ');
}

export function buildOrder(input, menu) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new LabError('Invalid order.');
  const table = text(input.table, 'Table', 32, true);
  const customer = text(input.customer ?? '', 'Name', 80);
  const notes = text(input.notes ?? '', 'Notes', 400);
  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 20)
    throw new LabError('Choose between 1 and 20 different menu items.');
  const used = new Set();
  const items = input.items.map(row => {
    const item = menu.find(item => item.id === row?.id);
    if (!item || used.has(item.id)) throw new LabError('Choose unique items from the dummy menu.');
    if (!Number.isInteger(row.quantity) || row.quantity < 1 || row.quantity > 20)
      throw new LabError('Each quantity must be a whole number from 1 to 20.');
    used.add(item.id);
    const unitAmount = Math.round(item.price * 100);
    return { id: item.id, name: item.name, quantity: row.quantity, unitAmount,
      lineAmount: unitAmount * row.quantity, prepMinutes: item.prepMinutes };
  });
  return { table, customer, notes, items, totalAmount: items.reduce((sum, row) => sum + row.lineAmount, 0),
    prepMinutes: Math.max(...items.map(row => row.prepMinutes)) };
}

const money = amount => `NPR ${(amount / 100).toFixed(2)}`;
export function messageText(order) {
  return ['*TEST ORDER — Crunchy Bag Lab*', `Reference: ${order.id}`, `Table: ${order.table}`,
    ...(order.customer ? [`Customer: ${order.customer}`] : []), '',
    ...order.items.map(row => `${row.quantity} × ${row.name}\n  ${money(row.unitAmount)} each · ${money(row.lineAmount)} · prep ~${row.prepMinutes} min`),
    '', `Total: ${money(order.totalAmount)}`, `Estimated preparation: ~${order.prepMinutes} min`,
    ...(order.notes ? [`Notes: ${order.notes}`] : []),
    `Time: ${new Date(order.createdAt).toLocaleString('en-GB', { timeZone: 'Asia/Kathmandu' })} (Nepal)`,
    '', 'Dummy test only. No POS ticket, kitchen order, payment or table session was created.'].join('\n');
}

export function createOrderService({ menu, transport, load = () => [], save = () => {}, prepare,
  format = messageText, referencePrefix = 'TEST' }) {
  const orders = new Map(load().map(row => [row.key, row]));
  // A process may have stopped after WhatsApp accepted the message. Never resend it automatically.
  for (const row of orders.values()) if (row.status === 'sending') row.status = 'unknown';
  transport.onDelivery?.(receipt => {
    const row = [...orders.values()].find(row=>row.messageId === receipt.messageId);
    if (!row) return;
    row.deliveryStatus = receipt.deliveryStatus;
    row.deliveryUpdatedAt = receipt.updatedAt;
    save([...orders.values()]);
  });
  let queue = Promise.resolve();
  return {
    find(id,key) {
      const row = orders.get(key);
      return row?.id === id ? row : null;
    },
    submit(input, key) {
      const task = queue.then(async () => {
        if (!/^[a-zA-Z0-9-]{16,80}$/.test(key || '')) throw new LabError('A valid Idempotency-Key is required.');
        const identity = prepare ? input : buildOrder(input, menu);
        const fingerprint = createHash('sha256').update(JSON.stringify(identity)).digest('hex');
        const previous = orders.get(key);
        if (previous) {
          if (previous.fingerprint !== fingerprint) throw new LabError('This submission key was used for a different order.', 409);
          return previous;
        }
        if (!transport.ready()) throw new LabError('The owner must connect WhatsApp on the setup page before sending.', 503);
        const order = prepare ? await prepare(input) : identity;
        const row = { ...order, id: `${referencePrefix}-${randomUUID().slice(0, 8).toUpperCase()}`, createdAt: new Date().toISOString(),
          key, fingerprint, status: 'sending' };
        row.message = format(row);
        orders.set(key, row);
        save([...orders.values()]);
        let timeout;
        try {
          const result = await Promise.race([transport.send(row.message), new Promise((_,reject) => {
            timeout = setTimeout(() => reject(new Error('Send confirmation timed out')), 25000);
          })]);
          row.status = result.simulated ? 'simulated' : 'submitted';
          row.messageId = result.messageId ?? null;
          row.deliveryStatus = result.simulated ? 'simulated' : transport.deliveryStatus?.(row.messageId)?.deliveryStatus || result.deliveryStatus || 'pending';
        } catch (error) {
          row.status = error.definitelyNotSent ? 'failed' : 'unknown';
          row.deliveryStatus = row.status;
        } finally { clearTimeout(timeout); }
        save([...orders.values()]);
        return row;
      });
      queue = task.catch(() => {});
      return task;
    }
  };
}
