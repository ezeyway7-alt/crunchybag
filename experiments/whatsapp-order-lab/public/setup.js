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
  $('receiver').textContent = data.receiverConfigured ? `Fixed receiver: ${data.receiverHint}` : 'Set LAB_RECIPIENT in .env before connecting.';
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
