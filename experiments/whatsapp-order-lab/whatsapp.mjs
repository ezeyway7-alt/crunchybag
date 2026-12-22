import { mkdir } from 'node:fs/promises';
import { recipientNumber } from './domain.mjs';
import { createDeliveryTracker } from './delivery.mjs';

export function createTransport({ mode, recipient, authDirectory }) {
  if (!['dry-run', 'whatsapp'].includes(mode)) throw new Error('LAB_MODE must be dry-run or whatsapp.');
  let socket, qrImage = null, status = mode === 'dry-run' ? 'dry-run' : 'not-connected';
  let retry, attempts = 0, stopped = false, connecting = false;
  let lastSendError = null, recipientRegistered = null;
  const delivery = createDeliveryTracker();
  const messageStore = new Map();
  const destination = recipient ? recipientNumber(recipient) : null;
  const publicStatus = () => ({ mode, status, ready: mode === 'dry-run' || status === 'connected',
    receiverConfigured: !!destination, receiverHint: destination ? `…${destination.slice(-4)}` : '' });
  async function connect() {
    if (mode === 'dry-run' || connecting || status === 'connected' || status === 'pairing') return;
    if (!destination) throw new Error('Set LAB_RECIPIENT before connecting WhatsApp.');
    clearTimeout(retry);
    stopped = false;
    connecting = true;
    status = 'connecting';
    try {
      const [{ default: makeWASocket, useMultiFileAuthState, DisconnectReason }, { default: QRCode }, { default: pino }] =
        await Promise.all([import('@whiskeysockets/baileys'), import('qrcode'), import('pino')]);
      await mkdir(authDirectory, { recursive: true, mode: 0o700 });
      const { state, saveCreds } = await useMultiFileAuthState(authDirectory);
      socket = makeWASocket({ auth: state, logger: pino({ level: 'silent' }),
        getMessage: async key => messageStore.get(key.id),
        markOnlineOnConnect: false, syncFullHistory: false });
      const current = socket;
      current.ev.on('messages.update', updates => delivery.messageUpdates(updates));
      current.ev.on('message-receipt.update', updates => delivery.receiptUpdates(updates));
      current.ev.on('creds.update', async () => {
        try { await saveCreds(); } catch { status = 'session-save-error'; current.end(new Error('Session save failed')); }
      });
      current.ev.on('connection.update', async update => {
        if (stopped || socket !== current) return;
        if (update.qr) {
          const image = await QRCode.toDataURL(update.qr, { width: 300, margin: 2 });
          if (socket === current && !stopped && status !== 'connected') { qrImage = image; status = 'pairing'; }
        }
        if (update.connection === 'open') { status = 'connected'; qrImage = null; attempts = 0; }
        if (update.connection === 'close') {
          qrImage = null;
          const code = update.lastDisconnect?.error?.output?.statusCode;
          status = code === DisconnectReason.loggedOut ? 'logged-out' : 'reconnecting';
          if (code !== DisconnectReason.loggedOut && !stopped && attempts < 8)
            retry = setTimeout(() => { void connect().catch(() => { status = 'connection-error'; }); }, Math.min(30000, 1500 * 2 ** attempts++));
        }
      });
    } catch (error) { status = 'connection-error'; throw error; }
    finally { connecting = false; }
  }
  return {
    ready: () => mode === 'dry-run' || status === 'connected',
    status: publicStatus,
    adminStatus: () => {
      const sender = socket?.user?.id?.split('@')[0]?.split(':')[0] || null;
      return { ...publicStatus(), qrImage, receiver:destination, sender,
        sameAccount:!!sender && sender === destination, recipientRegistered, lastSendError,
        recentMessages:delivery.recent() };
    },
    onDelivery: listener => delivery.subscribe(listener),
    deliveryStatus: id => delivery.get(id),
    connect,
    async send(text) {
      if (mode === 'dry-run') return { simulated: true };
      if (status !== 'connected' || !socket) throw new Error('WhatsApp is disconnected.');
      try {
        lastSendError = null;
        const matches = await socket.onWhatsApp(destination);
        const receiver = matches?.find(row=>row.exists);
        recipientRegistered = !!receiver;
        if (!receiver) {
          const error = new Error('The configured receiving number was not found on WhatsApp. Check LAB_RECIPIENT and its country code.');
          error.definitelyNotSent = true;
          throw error;
        }
        const result = await socket.sendMessage(receiver.jid, { text });
        if (!result?.key?.id) throw new Error('Baileys did not return a message ID.');
        messageStore.set(result.key.id,result.message);
        if (messageStore.size > 100) messageStore.delete(messageStore.keys().next().value);
        delivery.update(result.key.id,'pending');
        if (Number.isInteger(result.status)) delivery.messageUpdates([{key:result.key,update:{status:result.status}}]);
        return { simulated:false, messageId:result.key.id, deliveryStatus:delivery.get(result.key.id)?.deliveryStatus || 'pending' };
      } catch (error) {
        lastSendError = {message:error.definitelyNotSent ? error.message : 'Send failed or timed out. Check the linked sender account, recipient, and service runtime.',
          code:error.output?.statusCode || null,at:new Date().toISOString()};
        throw error;
      }
    },
    close() { stopped = true; clearTimeout(retry); qrImage = null; socket?.end(new Error('Lab stopped')); }
  };
}
