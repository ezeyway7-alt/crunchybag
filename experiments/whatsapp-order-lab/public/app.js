const $ = id => document.getElementById(id);
let menu = [], pending = null, ready = false, submitting = false;
try { pending = JSON.parse(sessionStorage.getItem('whatsapp-lab-pending') || 'null'); } catch { pending = null; }
const money = cents => `NPR ${(cents / 100).toFixed(2)}`;
const quantities = () => menu.map(item => ({id:item.id,quantity:Number(document.querySelector(`[data-item="${item.id}"]`).value)})).filter(row => row.quantity > 0);
function updateTotal() {
  const total = quantities().reduce((sum,row)=>sum+Math.round(menu.find(item=>item.id===row.id).price*100)*row.quantity,0);
  $('total').textContent = money(total);
  $('submit').disabled = submitting || !ready || total === 0;
}
async function status() {
  try {
    const response = await fetch('./api/status');
    if (!response.ok) throw new Error();
    const data = await response.json();
    ready = data.ready;
    $('access-code-field').hidden = !data.requiresAccessCode;
    $('access-code').required = !!data.requiresAccessCode;
    $('connection').textContent = data.mode === 'dry-run' ? 'Dry run · message preview only, nothing is sent.' : data.ready ? `WhatsApp connected · fixed receiver ${data.receiverHint}` : 'Waiting for the owner to pair WhatsApp on the setup page.';
    updateTotal();
  } catch { ready = false; $('connection').textContent = 'Test service is offline.'; $('submit').disabled = true; }
}
async function start() {
  try {
    const response = await fetch('./api/menu');
    if (!response.ok) throw new Error('Unable to load the dummy menu.');
    menu = (await response.json()).items;
    for (const item of menu) {
      const card = document.createElement('article');
      const heading = document.createElement('h3'); heading.textContent = item.name;
      const category = document.createElement('span'); category.className = 'category'; category.textContent = item.category;
      const info = document.createElement('p'); info.textContent = `${money(Math.round(item.price*100))} · ~${item.prepMinutes} min`;
      const label = document.createElement('label'); label.textContent = 'Quantity';
      const input = document.createElement('input'); Object.assign(input,{type:'number',min:'0',max:'20',step:'1',value:'0'});
      input.dataset.item = item.id; input.setAttribute('aria-label', `${item.name} quantity`); input.addEventListener('input',updateTotal);
      label.append(input); card.append(category,heading,info,label); $('menu').append(card);
    }
    const table = new URLSearchParams(location.search).get('table');
    if (table) $('table').value = table.slice(0,32);
    if (pending?.body) {
      const saved = JSON.parse(pending.body);
      $('table').value = saved.table; $('customer').value = saved.customer; $('notes').value = saved.notes;
      for (const row of saved.items) {
        const input = Array.from(document.querySelectorAll('[data-item]')).find(input=>input.dataset.item===row.id);
        if (input) input.value = String(row.quantity);
      }
    }
    await status();
    setInterval(status, 5000);
  } catch (error) { $('error').hidden = false; $('error').textContent = error.message; $('submit').disabled = true; }
}
$('order-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (submitting) return;
  $('error').hidden = true;
  const body = {table:$('table').value, customer:$('customer').value, notes:$('notes').value, items:quantities()};
  const serialized = JSON.stringify(body);
  if (pending && pending.body !== serialized) {
    $('error').hidden = false; $('error').textContent = 'A previous submission needs checking. Restore its details before retrying to avoid duplicate messages.'; return;
  }
  pending ||= {key:crypto.randomUUID(),body:serialized};
  sessionStorage.setItem('whatsapp-lab-pending',JSON.stringify(pending));
  submitting = true;
  $('submit').disabled = true;
  $('submit').textContent = 'Submitting…';
  try {
    const response = await fetch('./api/orders',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':pending.key,'X-Lab-Test-Token':$('access-code').value},body:pending.body});
    const data = await response.json();
    if (!response.ok) {
      if (response.status === 400) { pending = null; sessionStorage.removeItem('whatsapp-lab-pending'); }
      throw new Error(data.error || 'Unable to submit the test order.');
    }
    $('order-form').hidden = true; $('receipt').hidden = false;
    $('result-title').textContent = data.status === 'simulated' ? 'Preview ready. Nothing was sent.' : data.status === 'submitted' ? 'Submitted to WhatsApp.' : 'Delivery needs checking.';
    $('result-detail').textContent = data.status === 'unknown' ? 'The connection ended before confirmation. Check the receiving WhatsApp before making another test order. This submission will not be resent automatically.' : data.status === 'submitted' ? 'WhatsApp returned a message ID. Confirm receipt on the owner’s phone; this is not a delivery or read confirmation.' : 'Switch the separate test service to WhatsApp mode and pair a device to try a real message.';
    $('message').textContent = data.message;
  } catch (error) { $('error').hidden = false; $('error').textContent = error.message + ' Retry with the same details to keep the same submission key.'; }
  finally { submitting=false; $('submit').textContent = 'Submit test order'; updateTotal(); }
});
$('another').addEventListener('click',()=>{pending=null;sessionStorage.removeItem('whatsapp-lab-pending');$('receipt').hidden=true;$('order-form').hidden=false;$('order-form').reset();updateTotal();});
void start();
