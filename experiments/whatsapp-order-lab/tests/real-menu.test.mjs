import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRealMenu,realOrderMessage} from '../real-menu.mjs';
import {createOrderService} from '../domain.mjs';

function fixture() {
  const calls=[];
  const catalog=createRealMenu({fetcher:async(url,options)=>{
    const path=new URL(url).pathname;calls.push({path,method:options.method,body:options.body?JSON.parse(options.body):null});
    let data;
    if(path.endsWith('/tables/qr/resolve/')) {
      if(new URL(url).searchParams.get('token')!=='signed-table-a')return Response.json({detail:'Invalid table QR.'},{status:400});
      data={table_id:7,table_number:'T-7',section:'Patio',branch_id:2,branch_name:'Outlet A',restaurant_name:'Crunchy Bag'};
    } else if(path.endsWith('/catalog/menu/')) data={branch_id:2,categories:[{id:'a-food',name:'Food',products:[
      {id:'a-burger',name:'Outlet A Burger',is_available:true,show_on_qr:true,prep_time_minutes:15,
        variants:[{id:'large',name:'Large'}],modifier_groups:[{name:'Sauce',options:[{id:'hot',name:'Hot sauce'}]}]},
      {id:'sold-out',is_available:false},{id:'hidden',is_available:true,show_on_qr:false}]}]};
    else if(path.endsWith('/catalog/quote/')) data={items:[{product_id:'a-burger',variant_id:'large',quantity:2,unit_price:'325.00',line_total:'650.00',combo_components:[]}]};
    else if(path.endsWith('/orders/self-service/quote/'))data={subtotal:'650.00',discount_amount:'0.00',service_charge_amount:'65.00',total_payable:'715.00'};
    else throw new Error('Unexpected endpoint: '+path);
    return Response.json(data);
  }});
  const input={qrToken:'signed-table-a',table:'Fake table',outlet_id:999,customer:'Suraj',phone:'9800000000',notes:'No onion',
    items:[{product_id:'a-burger',variant_id:'large',modifier_option_ids:['hot'],quantity:2,price:1}],expectedTotal:71500};
  return {catalog,calls,input};
}

test('real context exposes only available QR-visible products from the verified outlet',async()=>{
  const {catalog}=fixture();
  const context=await catalog.context('signed-table-a');
  assert.equal(context.table.outletId,2);assert.equal(context.table.number,'T-7');
  assert.deepEqual(context.categories[0].products.map(product=>product.id),['a-burger']);
  await assert.rejects(catalog.context('fake-token'),/Invalid table QR/);
});

test('real order quotes authoritative variants, modifiers, totals and verified table without checkout',async()=>{
  const {catalog,calls,input}=fixture();
  const order=await catalog.prepare(input);
  assert.equal(order.totalAmount,71500);assert.equal(order.table.number,'T-7');
  assert.equal(order.items[0].unitAmount,32500);
  const message=realOrderMessage({...order,id:'WA-REAL-123',createdAt:new Date().toISOString()});
  for(const text of ['NEW TABLE ORDER','Outlet: Outlet A','Table: T-7','2 × Outlet A Burger (Large)','Sauce: Hot sauce','NPR 715.00','No onion'])
    assert.ok(message.includes(text),text);
  assert.ok(!message.includes('Dummy test'));
  assert.deepEqual(calls.map(call=>call.path),['/api/v1/tables/qr/resolve/','/api/v1/catalog/menu/','/api/v1/catalog/quote/','/api/v1/orders/self-service/quote/']);
  assert.equal(calls[2].body.channel,'qr');assert.equal(calls[3].body.branch_id,2);
});

test('foreign or unavailable products and stale totals cannot be sent',async()=>{
  const {catalog,input}=fixture();
  for(const id of ['other-outlet-item','sold-out','hidden'])
    await assert.rejects(catalog.prepare({...input,items:[{product_id:id,quantity:1}]}),/no longer available/);
  await assert.rejects(catalog.prepare({...input,expectedTotal:1}),{status:409,code:'PRICE_CHANGED'});
});

test('real submissions send once and replays do not re-quote or create another message',async()=>{
  const {catalog,calls,input}=fixture();let sends=0;
  const service=createOrderService({prepare:catalog.prepare,format:realOrderMessage,referencePrefix:'WA',
    transport:{ready:()=>true,send:async()=>{sends++;return {messageId:'real-message'};}}});
  const first=await service.submit(input,'real-order-key-123456');
  const second=await service.submit(input,'real-order-key-123456');
  assert.equal(first.id,second.id);assert.ok(first.id.startsWith('WA-'));assert.equal(sends,1);assert.equal(calls.length,4);
});
