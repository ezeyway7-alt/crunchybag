import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOrderService, buildOrder, recipientNumber } from '../domain.mjs';
import { createLabServer } from '../server.mjs';
import { createDeliveryTracker } from '../delivery.mjs';

const menu = [{id:'burger',name:'Burger',price:250,prepMinutes:15}];
const input = {table:'T-04',customer:'Test customer',notes:'No onion',items:[{id:'burger',quantity:2,price:1}]};

test('server uses its menu prices and includes table, quantity, prep time and notes', async () => {
  let message;
  const service = createOrderService({menu,transport:{ready:()=>true,send:async text=>{message=text;return {simulated:true};}}});
  const result = await service.submit(input,'test-message-key-12345');
  assert.equal(result.totalAmount,50000);
  assert.equal(result.status,'simulated');
  for(const expected of ['Table: T-04','2 × Burger','NPR 500.00','prep ~15 min','Notes: No onion','TEST ORDER'])
    assert.ok(message.includes(expected),expected);
});

test('simultaneous duplicate submissions send one message and reject key reuse with changed content', async () => {
  let sent = 0;
  const service = createOrderService({menu,transport:{ready:()=>true,send:async()=>{sent++;return {messageId:'one'};}}});
  const [a,b] = await Promise.all([service.submit(input,'test-duplicate-key-123'),service.submit(input,'test-duplicate-key-123')]);
  assert.equal(sent,1); assert.equal(a.id,b.id);
  await assert.rejects(service.submit({...input,table:'Other'},'test-duplicate-key-123'),{status:409});
});

test('ambiguous sends are never automatically repeated, including after process restart', async () => {
  let rows=[],sent=0;
  const transport = {ready:()=>true,send:async()=>{sent++;throw new Error('Connection lost');}};
  const service = createOrderService({menu,transport,save:value=>{rows=structuredClone(value);}});
  assert.equal((await service.submit(input,'test-ambiguous-key-123')).status,'unknown');
  const restarted = createOrderService({menu,transport,load:()=>rows});
  assert.equal((await restarted.submit(input,'test-ambiguous-key-123')).status,'unknown');
  assert.equal(sent,1);
});

test('invalid products and quantities are rejected before sending',()=>{
  for(const quantity of [0,-1,1.5,21]) assert.throws(()=>buildOrder({...input,items:[{id:'burger',quantity}]},menu));
  assert.throws(()=>buildOrder({...input,items:[{id:'forged',quantity:1}]},menu));
  assert.throws(()=>buildOrder({...input,items:[{id:'burger',quantity:1},{id:'burger',quantity:1}]},menu));
  assert.equal(recipientNumber('+977 9800000000'),'9779800000000');
  assert.throws(()=>recipientNumber('not-a-number'));
});

test('delivery receipts distinguish a pending message ID from delivery and reading',()=>{
  const tracker=createDeliveryTracker();
  tracker.update('one','pending');
  assert.equal(tracker.get('one').deliveryStatus,'pending');
  tracker.messageUpdates([{key:{id:'one',fromMe:true},update:{status:2}}]);
  assert.equal(tracker.get('one').deliveryStatus,'server-ack');
  tracker.receiptUpdates([{key:{id:'one',fromMe:true},receipt:{receiptTimestamp:123}}]);
  assert.equal(tracker.get('one').deliveryStatus,'delivered');
  tracker.messageUpdates([{key:{id:'one',fromMe:true},update:{status:1}}]);
  assert.equal(tracker.get('one').deliveryStatus,'delivered');
  tracker.receiptUpdates([{key:{id:'one',fromMe:true},receipt:{readTimestamp:124}}]);
  assert.equal(tracker.get('one').deliveryStatus,'read');
  tracker.update('two','pending');
  tracker.messageUpdates([{key:{id:'two',fromMe:true},update:{status:0}}]);
  assert.equal(tracker.get('two').deliveryStatus,'failed');
});

test('receipt updates are saved against the correct order without sending again',async()=>{
  let listener, saved;
  const transport={ready:()=>true,send:async()=>({messageId:'message-1'}),onDelivery:callback=>{listener=callback;}};
  const service=createOrderService({menu,transport,save:rows=>{saved=structuredClone(rows);}});
  const row=await service.submit(input,'delivery-key-123456789');
  assert.equal(row.deliveryStatus,'pending');
  listener({messageId:'message-1',deliveryStatus:'delivered',updatedAt:new Date().toISOString()});
  assert.equal(saved[0].deliveryStatus,'delivered');
  assert.equal(service.find(row.id,'delivery-key-123456789').deliveryStatus,'delivered');
  assert.equal(service.find(row.id,'another-key-123456789'),null);
});

test('HTTP flow is isolated, setup is protected, and JSON ledger survives restart', async t => {
  const directory=mkdtempSync(join(tmpdir(),'crunchy-wa-lab-'));
  const transport={ready:()=>true,status:()=>({mode:'dry-run',ready:true}),adminStatus:()=>({qrImage:'private-qr'}),
    send:async()=>({simulated:true}),connect:async()=>{},close:()=>{}};
  const instances=[];
  t.after(async()=>{for(const {server} of instances) await new Promise(resolve=>server.close(resolve));rmSync(directory,{recursive:true,force:true});});
  async function start(){
    const instance=createLabServer({dataDirectory:directory,adminToken:'private-test-token',transport});
    instances.push(instance);
    await new Promise(resolve=>instance.server.listen(0,'127.0.0.1',resolve));
    return `http://127.0.0.1:${instance.server.address().port}`;
  }
  let base=await start();
  assert.equal((await fetch(base+'/table-qr')).status,404);
  assert.equal((await fetch(base+'/api/admin/status')).status,401);
  assert.equal((await fetch(base+'/api/admin/status',{headers:{Authorization:'Bearer private-test-token'}})).status,200);
  assert.equal((await fetch(base+'/api/status')).status,200);
  const publicStatus=await (await fetch(base+'/api/status')).json(); assert.equal(publicStatus.qrImage,undefined);
  const body={table:'T-04',items:[{id:'test-burger',quantity:2}],recipient:'someone-else',price:1};
  const options={method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':'http-order-key-12345'},body:JSON.stringify(body)};
  const response=await fetch(base+'/api/orders',options);
  assert.equal(response.status,200); const order=await response.json(); assert.equal(order.totalAmount,50000);
  assert.equal((await fetch(base+'/api/orders',{...options,headers:{...options.headers,Origin:'https://other.example'}})).status,403);
  await new Promise(resolve=>instances[0].server.close(resolve));
  base=await start();
  assert.equal((await (await fetch(base+'/api/orders',options)).json()).id,order.id);
});

test('public deployment requires private test code and accepts only its configured origin',async t=>{
  const directory=mkdtempSync(join(tmpdir(),'crunchy-wa-public-'));
  let sends=0;
  const transport={ready:()=>true,status:()=>({mode:'dry-run',ready:true}),adminStatus:()=>({qrImage:'private'}),
    send:async()=>{sends++;return {simulated:true};},connect:async()=>{},close:()=>{}};
  const options={publicOrigin:'https://crunchybag.com',adminToken:'owner-token-at-least-24-chars',
    testToken:'tester-token-at-least-24-chars',dataDirectory:directory,transport};
  assert.throws(()=>createLabServer({...options,testToken:''}),/requires/);
  const {server}=createLabServer(options);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));rmSync(directory,{recursive:true,force:true});});
  const base=`http://127.0.0.1:${server.address().port}`;
  const status=await(await fetch(base+'/api/status')).json();
  assert.equal(status.requiresAccessCode,true);
  const request={method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':'public-test-key-12345',Origin:'https://crunchybag.com'},
    body:JSON.stringify({table:'T-04',items:[{id:'test-burger',quantity:1}]})};
  assert.equal((await fetch(base+'/api/orders',request)).status,401);
  assert.equal(sends,0);
  request.headers['X-Lab-Test-Token']=options.testToken;
  assert.equal((await fetch(base+'/api/orders',{...request,headers:{...request.headers,Origin:'https://other.example'}})).status,403);
  assert.equal((await fetch(base+'/api/orders',request)).status,200);
  assert.equal(sends,1);
  const page=await fetch(base+'/setup');
  assert.equal(page.status,200);
  assert.match(await page.text(),/src="\.\/setup.js"/);
  assert.equal((await fetch(base+'/setup',{method:'HEAD'})).status,200);
});
