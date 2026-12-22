const $ = id => document.getElementById(id);
let token = '', timer;
async function request(path, method='GET') {
  const response = await fetch(`.${path}`,{method,headers:{Authorization:`Bearer ${token}`,...(method==='POST'?{'Content-Type':'application/json'}:{})},...(method==='POST'?{body:'{}'}:{})});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Connection request failed.');
  return data;
}
function render(data) {
  $('status').textContent = `Mode: ${data.mode} · Connection: ${data.status}`;
  $('receiver').textContent = data.receiverConfigured ? `Fixed receiver: +${data.receiver || data.receiverHint} · Linked sender: ${data.sender ? '+' + data.sender : 'not connected'}` : 'Set LAB_RECIPIENT in .env before connecting.';
  const diagnostics = document.getElementById('diagnostics');
  diagnostics.textContent = [data.sameAccount ? 'Sender and receiver are the same account. Check its Message yourself chat; use a different sender to test incoming order notifications.' : '',
    data.recipientRegistered === false ? 'The saved receiver could not be verified on WhatsApp.' : '',
    data.lastSendError ? `Last send error: ${data.lastSendError.message}` : '',
    ...(data.recentMessages || []).map(row=>`${row.messageId}: ${row.deliveryStatus}`)].filter(Boolean).join('\n') || 'No delivery receipts recorded in this service session yet.';
  $('connect').disabled = data.mode === 'dry-run' || !data.receiverConfigured || ['connected','connecting','pairing','reconnecting'].includes(data.status);
  $('qr').hidden = !data.qrImage;
  if (data.qrImage) $('qr').src = data.qrImage; else $('qr').removeAttribute('src');
  $('instructions').hidden = data.mode === 'dry-run' || data.status === 'connected';
}
async function refresh() {
  try { render(await request('/api/admin/status')); $('error').hidden = true; }
  catch(error) { $('error').hidden=false; $('error').textContent=error.message; clearInterval(timer); }
}
$('unlock').addEventListener('submit',async event=>{
  event.preventDefault(); token=$('token').value;
  try {
    render(await request('/api/admin/status'));
    $('controls').hidden=false; $('unlock').hidden=true; $('token').value=''; $('error').hidden=true;
    clearInterval(timer); timer=setInterval(refresh,2000);
  } catch(error) { $('error').hidden=false; $('error').textContent=error.message; }
});
$('connect').addEventListener('click',async()=>{
  $('connect').disabled=true;
  try { render(await request('/api/admin/connect','POST')); }
  catch(error) { $('error').hidden=false; $('error').textContent=error.message; $('connect').disabled=false; }
});
