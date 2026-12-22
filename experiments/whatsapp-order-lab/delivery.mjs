const names = ['failed', 'pending', 'server-ack', 'delivered', 'read', 'read'];
const rank = {pending:1,'server-ack':2,delivered:3,read:4};

export function createDeliveryTracker() {
  const records = new Map(), listeners = new Set();
  return {
    update(messageId, deliveryStatus) {
      if (!messageId || !['pending','server-ack','delivered','read','failed'].includes(deliveryStatus)) return;
      const previous = records.get(messageId);
      if (previous) {
        if (deliveryStatus === 'failed' && (rank[previous.deliveryStatus] || 0) >= 3) return;
        if (deliveryStatus !== 'failed' && (rank[previous.deliveryStatus] || 0) > (rank[deliveryStatus] || 0)) return;
        if (previous.deliveryStatus === 'failed' && ['pending','server-ack'].includes(deliveryStatus)) return;
      }
      const row = {messageId, deliveryStatus, updatedAt:new Date().toISOString()};
      records.set(messageId,row);
      if (records.size > 500) records.delete(records.keys().next().value);
      for (const listener of listeners) listener(row);
    },
    messageUpdates(updates) {
      for (const {key,update} of updates) {
        if (key?.fromMe === false || !Number.isInteger(update?.status)) continue;
        this.update(key?.id,names[update.status]);
      }
    },
    receiptUpdates(updates) {
      for (const {key,receipt} of updates) {
        if (key?.fromMe === false) continue;
        if (receipt?.readTimestamp || receipt?.playedTimestamp) this.update(key?.id,'read');
        else if (receipt?.receiptTimestamp) this.update(key?.id,'delivered');
      }
    },
    get: id => records.get(id),
    recent: () => [...records.values()].slice(-10).reverse(),
    subscribe(listener) {listeners.add(listener);return()=>listeners.delete(listener);},
  };
}
