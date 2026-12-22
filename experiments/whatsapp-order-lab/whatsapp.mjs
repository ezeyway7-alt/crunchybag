import { mkdir } from 'node:fs/promises';
import { recipientNumber } from './domain.mjs';

export function createTransport({ mode, recipient, authDirectory }) {
  if (!['dry-run', 'whatsapp'].includes(mode)) throw new Error('LAB_MODE must be dry-run or whatsapp.');
  let socket, qrImage = null, status = mode === 'dry-run' ? 'dry-run' : 'not-connected';
  let retry, attempts = 0, stopped = false, connecting = false;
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
        markOnlineOnConnect: false, syncFullHistory: false });
      const current = socket;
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
    adminStatus: () => ({ ...publicStatus(), qrImage }),
    connect,
    async send(text) {
      if (mode === 'dry-run') return { simulated: true };
      if (status !== 'connected' || !socket) throw new Error('WhatsApp is disconnected.');
      const result = await socket.sendMessage(`${destination}@s.whatsapp.net`, { text });
      if (!result?.key?.id) throw new Error('WhatsApp did not return a message ID.');
      return { simulated: false, messageId: result.key.id };
    },
    close() { stopped = true; clearTimeout(retry); qrImage = null; socket?.end(new Error('Lab stopped')); }
  };
}
