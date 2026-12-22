import { LabError } from './domain.mjs';

function field(value, name, maximum) {
  if (typeof value !== 'string' || value.length > maximum) throw new LabError(`${name} is invalid.`);
  return value.trim().replace(/[\r\n\u0000-\u001f]/g,' ');
}
const cents = value => {
  if (!/^\d+(\.\d{1,2})?$/.test(String(value))) throw new LabError('The menu service returned an invalid price.',502);
  const amount = Math.round(Number(value)*100);
  if (!Number.isSafeInteger(amount)) throw new LabError('Order amount is too large.');
  return amount;
};
const money = value => `NPR ${(value/100).toFixed(2)}`;

export function createRealMenu({ origin='http://127.0.0.1:8010', host='crunchybag.com', fetcher=fetch } = {}) {
  const base=new URL(origin);
  if (!['http:','https:'].includes(base.protocol)) throw new Error('LAB_CATALOG_ORIGIN must be an HTTP origin.');
  async function api(path,body) {
    let response;
    try {
      response=await fetcher(new URL(`/api/v1/${path}`,base),{method:body?'POST':'GET',
        headers:{Accept:'application/json',...(host?{Host:host}:{}),...(body?{'Content-Type':'application/json'}:{})},
        ...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});
    } catch { throw new LabError('The restaurant menu service is unavailable. Please try again shortly.',503); }
    const data=await response.json();
    if (!response.ok) throw new LabError(typeof data.detail==='string'?data.detail:JSON.stringify(data),response.status>=500?503:400);
    return data;
  }
  async function context(token) {
    if (typeof token!=='string' || !token || token.length>4096) throw new LabError('Scan a valid WhatsApp table QR.');
    const resolved=await api(`tables/qr/resolve/?token=${encodeURIComponent(token)}`);
    if (!Number.isInteger(resolved.branch_id)||!Number.isInteger(resolved.table_id)) throw new LabError('Table QR context is invalid.',502);
    const menu=await api(`catalog/menu/?outlet_id=${resolved.branch_id}&channel=qr`);
    if (String(menu.branch_id)!==String(resolved.branch_id)||!Array.isArray(menu.categories)) throw new LabError('The table menu belongs to a different outlet.',502);
    return {table:{id:resolved.table_id,number:resolved.table_number,section:resolved.section,
      outletId:resolved.branch_id,outletName:resolved.branch_name,restaurantName:resolved.restaurant_name},
      categories:menu.categories.map(category=>({...category,products:category.products.filter(product=>product.is_available && product.show_on_qr!==false)})),
      validUntil:menu.valid_until};
  }
  async function quote(input) {
    if (!input || !Array.isArray(input.items)||!input.items.length||input.items.length>50) throw new LabError('Choose at least one menu item.');
    const customer=field(input.customer??'','Customer name',120);
    const phone=field(input.phone??'','Phone',32);
    const notes=field(input.notes??'','Notes',1000);
    const {table,categories}=await context(input.qrToken);
    const products=new Map(categories.flatMap(category=>category.products).map(product=>[product.id,product]));
    for (const item of input.items) if (!products.has(item.product_id)) throw new LabError('An item is no longer available at this table’s outlet.');
    const lines=await api(`catalog/quote/?outlet_id=${table.outletId}`,{channel:'qr',items:input.items});
    const totals=await api('orders/self-service/quote/',{branch_id:table.outletId,qr_token:input.qrToken,
      order_source:'TABLE_QR',fulfillment_type:'DINE_IN',customer_phone:phone,items:input.items});
    const items=lines.items.map((line,index)=>{
      const raw=input.items[index],product=products.get(line.product_id);
      const variant=product.variants?.find(row=>row.id===line.variant_id);
      const selected=new Set(raw.modifier_option_ids || []);
      const modifiers=(product.modifier_groups || []).flatMap(group=>group.options.filter(option=>selected.has(option.id)).map(option=>`${group.name}: ${option.name}`));
      return {id:product.id,name:product.name,variant:variant?.name || '',modifiers,
        quantity:line.quantity,unitAmount:cents(line.unit_price),lineAmount:cents(line.line_total),
        prepMinutes:product.prep_time_minutes || 0,components:line.combo_components || []};
    });
    return {table,customer,phone,notes,items,totalAmount:cents(totals.total_payable),subtotalAmount:cents(totals.subtotal),
      discountAmount:cents(totals.discount_amount || 0),serviceChargeAmount:cents(totals.service_charge_amount || 0),
      prepMinutes:Math.max(...items.map(item=>item.prepMinutes))};
  }
  return {context,quote,async prepare(input){
    const order=await quote(input);
    if (input.expectedTotal!==order.totalAmount) {
      const error=new LabError('Menu prices changed. Review the updated total before placing your order.',409);
      error.code='PRICE_CHANGED';throw error;
    }
    return order;
  }};
}

export function realOrderMessage(order) {
  return ['*NEW TABLE ORDER — Crunchy Bag*',`Reference: ${order.id}`,
    `Outlet: ${order.table.outletName}`,`Table: ${order.table.number}${order.table.section?' · '+order.table.section:''}`,
    ...(order.customer?[`Customer: ${order.customer}`]:[]),...(order.phone?[`Phone: ${order.phone}`]:[]),'',
    ...order.items.flatMap(item=>[`${item.quantity} × ${item.name}${item.variant?' ('+item.variant+')':''}`,
      `  ${money(item.unitAmount)} each · ${money(item.lineAmount)}`,
      ...item.modifiers.map(value=>`  ${value}`),
      ...(item.components || []).map(part=>`  Includes ${part.quantity} × ${part.product_name}${part.variant_name?' ('+part.variant_name+')':''}${part.modifiers?.length?' · '+part.modifiers.map(mod=>mod.name).join(', '):''}`)]),'',
    `Subtotal: ${money(order.subtotalAmount)}`,
    ...(order.discountAmount?[`Discount: ${money(order.discountAmount)}`]:[]),
    ...(order.serviceChargeAmount?[`Service charge: ${money(order.serviceChargeAmount)}`]:[]),
    `Total: ${money(order.totalAmount)}`,`Estimated preparation: ~${order.prepMinutes} min`,
    ...(order.notes?[`Notes: ${order.notes}`]:[]),
    `Time: ${new Date(order.createdAt).toLocaleString('en-GB',{timeZone:'Asia/Kathmandu'})} (Nepal)`,
    '', 'WhatsApp table order · Payment at restaurant · Please confirm with the customer.'].join('\n');
}
