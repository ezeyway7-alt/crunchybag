import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Clock, LayoutGrid, Minus, Plus, Search, ShoppingBag, Utensils, X, CheckCircle2, Send, Phone, User} from 'lucide-react';
import {Product, ProductVariant, SelectedModifier} from '../../types';
import {fromCategory, fromProduct, menuSocket} from '../../lib/catalogApi';
import {CrunchyLogo} from '../common/CrunchyLogo';
import {ProductConfiguratorModal} from './ProductConfiguratorModal';
import {Modal} from '../common/Modal';

type Line = {key:string;productId:string;name:string;variant:ProductVariant;modifiers:SelectedModifier[];quantity:number};
type Context = {table:{id:number;number:string;section:string;outletId:number;outletName:string};categories:any[];validUntil?:number};
const money = (amount:number) => `Rs. ${(amount/100).toLocaleString('en-NP',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
async function request(path:string, body?:any, key?:string, signal?:AbortSignal) {
  const response=await fetch(`/whatsapp-lab/api/${path}`,{method:body?'POST':'GET',credentials:'omit',signal,
    headers:{...(body?{'Content-Type':'application/json'}:{}),...(key?{'Idempotency-Key':key}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const data=await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error || 'The restaurant is temporarily unavailable.'),{code:data.code,status:response.status});
  return data;
}

export function WhatsAppTablePortal() {
  const token=new URLSearchParams(window.location.search).get('token') || '';
  const storageKey=`whatsapp-table:${token}`;
  const initial=useMemo(()=>{try{return JSON.parse(sessionStorage.getItem(storageKey)||'{}');}catch{return {};}},[storageKey]);
  const [context,setContext]=useState<Context|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
  const [cart,setCart]=useState<Line[]>(initial.cart || []),[customer,setCustomer]=useState(initial.customer || ''),[phone,setPhone]=useState(initial.phone || ''),[notes,setNotes]=useState(initial.notes || '');
  const [active,setActive]=useState('all'),[search,setSearch]=useState(''),[configured,setConfigured]=useState<Product|null>(null),[review,setReview]=useState(false);
  const [quote,setQuote]=useState<{key:string;data:any}|null>(null),[quoteError,setQuoteError]=useState(''),[revision,setRevision]=useState(0);
  const [receipt,setReceipt]=useState<any>(initial.receipt || null),[sending,setSending]=useState(false),[connected,setConnected]=useState(false);
  const pending=useRef<{body:string;key:string}|null>(initial.pending || null),lock=useRef(false);
  const items=useMemo(()=>cart.map(line=>({product_id:line.productId,variant_id:line.variant.id || null,
    modifier_option_ids:line.modifiers.map(mod=>mod.optionId),quantity:line.quantity})),[cart]);
  const body={qrToken:token,items,customer,phone,notes};
  const quoteKey=JSON.stringify(body);
  const quoteReady=quote?.key===quoteKey ? quote.data : null;
  const products=useMemo(()=>context?.categories.flatMap(category=>category.products).map(fromProduct)||[],[context]);
  const categories=useMemo(()=>context?.categories.map(fromCategory)||[],[context]);
  const visible=products.filter(product=>(active==='all'||product.categoryId===active||(active==='special'&&product.isComboPackage))&&`${product.name} ${product.description}`.toLowerCase().includes(search.toLowerCase()));
  const count=cart.reduce((sum,line)=>sum+line.quantity,0);

  useEffect(()=>{
    document.documentElement.classList.add('dark'); document.title='Order from your table | Crunchy Bag';
    let meta=document.querySelector('meta[name="robots"]');
    if(!meta){meta=document.createElement('meta');meta.setAttribute('name','robots');document.head.append(meta);}
    meta.setAttribute('content','noindex,nofollow');
  },[]);
  useEffect(()=>{
    const controller=new AbortController();let live=true;
    if(!token){setError('Scan the WhatsApp ordering QR on your table to open its menu.');setLoading(false);return;}
    request(`table-context?token=${encodeURIComponent(token)}`,undefined,undefined,controller.signal)
      .then(data=>{if(live){setContext(data);setError('');}}).catch(err=>{if(live)setError(err.message);})
      .finally(()=>{if(live)setLoading(false);});
    return()=>{live=false;controller.abort();};
  },[token,revision]);
  useEffect(()=>{
    if(!context)return;
    let stopped=false,socket:WebSocket|undefined,retry:ReturnType<typeof setTimeout>,attempt=0;
    const connect=()=>{
      socket=new WebSocket(menuSocket(String(context.table.outletId)));
      socket.onopen=()=>{if(attempt)setRevision(value=>value+1);attempt=0;};
      socket.onmessage=event=>{try{const data=JSON.parse(event.data);if(data.event==='MENU_UPDATED'||data.event_type==='MENU_UPDATED')setRevision(value=>value+1);}catch{}};
      socket.onclose=()=>{if(!stopped)retry=setTimeout(connect,Math.min(30000,1000*2**attempt++));};
      socket.onerror=()=>socket?.close();
    };
    connect();
    const timer=typeof context.validUntil==='number'?setTimeout(()=>setRevision(value=>value+1),Math.max(1000,context.validUntil*1000-Date.now()+100)):undefined;
    return()=>{stopped=true;clearTimeout(retry);clearTimeout(timer);socket?.close();};
  },[context?.table.outletId,context?.validUntil]);
  useEffect(()=>{
    const controller=new AbortController();let live=true;
    setQuote(null);
    const timer=setTimeout(()=>{
      if(!items.length||!context||receipt)return;
      request('table-quote',JSON.parse(quoteKey),undefined,controller.signal)
        .then(data=>{if(live){setQuote({key:quoteKey,data});setQuoteError('');}})
        .catch(err=>{if(live)setQuoteError(err.message);});
    },250);
    return()=>{live=false;controller.abort();clearTimeout(timer);};
  },[quoteKey,revision,!!context,!!receipt]);
  useEffect(()=>{
    let live=true;
    const load=()=>request('status').then(data=>{if(live)setConnected(data.ready&&data.mode==='whatsapp');}).catch(()=>{if(live)setConnected(false);});
    void load();const timer=setInterval(load,15000);return()=>{live=false;clearInterval(timer);};
  },[]);
  useEffect(()=>{
    try{sessionStorage.setItem(storageKey,JSON.stringify({cart,customer,phone,notes,pending:pending.current,receipt}));}catch{}
  },[cart,customer,phone,notes,receipt,sending,storageKey]);
  useEffect(()=>{
    if(!receipt||!pending.current||receipt.status!=='submitted'||['read','delivered','failed'].includes(receipt.deliveryStatus))return;
    let live=true,checks=0;
    const timer=setInterval(async()=>{
      try{const data=await request(`table-orders/${encodeURIComponent(receipt.id)}`,undefined,pending.current?.key);if(live)setReceipt(data);}catch{}
      if(++checks>=20)clearInterval(timer);
    },3000);
    return()=>{live=false;clearInterval(timer);};
  },[receipt?.id,receipt?.deliveryStatus]);

  function add(product:Product,variant:ProductVariant,modifiers:SelectedModifier[],quantity:number) {
    const key=JSON.stringify([product.id,variant.id,modifiers.map(mod=>mod.optionId).sort()]);
    setCart(previous=>previous.some(line=>line.key===key)?previous.map(line=>line.key===key?{...line,quantity:Math.min(100,line.quantity+quantity)}:line)
      :[...previous,{key,productId:product.id,name:product.name,variant,modifiers,quantity}]);
    setConfigured(null);
  }
  function quantity(key:string,delta:number){setCart(previous=>previous.map(line=>line.key===key?{...line,quantity:Math.min(100,line.quantity+delta)}:line).filter(line=>line.quantity>0));}
  async function submit() {
    if(lock.current||!quoteReady||!connected)return;
    const payload=JSON.stringify({...body,expectedTotal:quoteReady.totalAmount});
    if(pending.current&&pending.current.body!==payload){setError('An earlier submission needs checking. Restore its details and retry before creating another order.');return;}
    pending.current ||= {body:payload,key:crypto.randomUUID()};
    lock.current=true;setSending(true);setError('');
    try{
      const result=await request('table-orders',JSON.parse(payload),pending.current.key);
      setReceipt(result);setReview(false);
    }catch(err:any){
      setError(err.message);
      if(err.code==='PRICE_CHANGED'||err.status===400){pending.current=null;setQuote(null);setRevision(value=>value+1);}
    }finally{lock.current=false;setSending(false);}
  }
  const activeTotal=quoteReady?.totalAmount;
  const statusText=receipt?.status==='failed'||receipt?.deliveryStatus==='failed'?'The message could not be delivered. Please speak to staff.'
    :receipt?.status==='unknown'?'The sending result is uncertain. Please check with staff before placing it again.'
    :['delivered','read'].includes(receipt?.deliveryStatus)?'Your order details reached the restaurant’s WhatsApp. Please wait for staff to confirm.'
    :receipt?.deliveryStatus==='server-ack'?'WhatsApp accepted your message. Waiting for delivery to the restaurant.'
    :'Your order details were submitted. Waiting for WhatsApp delivery confirmation.';

  return <div className="min-h-screen bg-[#09090C] text-white pb-28 font-sans">
    <header className="sticky top-0 z-30 bg-[#0D0D11]/95 backdrop-blur border-b border-zinc-800 px-3 py-2">
      <div className="max-w-md mx-auto flex items-center justify-between gap-2"><CrunchyLogo size="xs"/><div className="text-right text-xs"><strong>{context?.table.outletName || 'Crunchy Bag'}</strong><div className="text-amber-400 flex items-center justify-end gap-1"><Utensils size={12}/>{context?`Table ${context.table.number}`:'Table ordering'}</div></div></div>
    </header>
    <main className="max-w-md mx-auto">
      {error&&<div role="alert" className="m-3 p-3 bg-red-950/40 border border-red-800 text-red-200 text-sm">{error}</div>}
      {loading?<p role="status" className="p-6 text-zinc-400">Loading your table’s menu…</p>:!context?<div className="p-6"><h1 className="text-xl font-bold">Scan your table QR</h1><p className="mt-2 text-zinc-400">Use the WhatsApp ordering QR provided by staff for your table.</p></div>:receipt?<section className="p-5 space-y-4">
        <CheckCircle2 className="text-amber-400" size={36}/><h1 className="text-xl font-bold">Order {receipt.id}</h1><p role="status" className="text-zinc-300">{statusText}</p>
        <p className="text-sm text-zinc-400">{context.table.outletName} · Table {context.table.number} · Payment at restaurant</p>
        <pre className="whitespace-pre-wrap break-words bg-zinc-900 p-4 text-xs leading-6 border border-zinc-800">{receipt.message}</pre>
        <button className="w-full bg-amber-500 text-black font-bold p-3" onClick={()=>{pending.current=null;setReceipt(null);setCart([]);setQuote(null);setError('');}}>Start another order</button>
      </section>:<>
        <section className="px-3 py-3 border-b border-zinc-800 space-y-2"><div className="flex items-center justify-between"><h1 className="text-sm font-black">Order from your table</h1><span className="text-[10px] uppercase font-bold text-amber-400">Dine-in</span></div>
          <p className="text-xs text-zinc-400">{context.table.section} · Order details go directly to the restaurant on WhatsApp.</p>
          <div className="grid grid-cols-2 gap-2"><label className="flex items-center gap-2 border border-zinc-800 bg-[#141418] px-2"><User size={14}/><input aria-label="Your name" maxLength={120} value={customer} onChange={event=>setCustomer(event.target.value)} placeholder="Name (optional)" className="w-full min-w-0 bg-transparent py-2 text-base outline-none"/></label>
            <label className="flex items-center gap-2 border border-zinc-800 bg-[#141418] px-2"><Phone size={14}/><input aria-label="Your phone number" type="tel" maxLength={32} value={phone} onChange={event=>setPhone(event.target.value)} placeholder="Phone (optional)" className="w-full min-w-0 bg-transparent py-2 text-base outline-none"/></label></div>
          <label className="flex items-center gap-2 border border-zinc-800 bg-[#141418] px-2"><Search size={14}/><input aria-label="Search menu" value={search} onChange={event=>setSearch(event.target.value)} placeholder="Search burgers, drinks…" className="w-full bg-transparent py-2 text-base outline-none"/></label>
        </section>
        <nav aria-label="Menu categories" className="sticky top-[49px] z-20 bg-[#09090C]/95 px-3 py-2 flex gap-2 overflow-x-auto border-b border-zinc-800">
          {[{id:'all',name:'All Menu'},{id:'special',name:'Specials'},...categories].map(category=><button key={category.id} onClick={()=>setActive(category.id)} className={`whitespace-nowrap border px-3 py-1.5 text-xs font-bold ${active===category.id?'bg-amber-500 border-amber-500 text-black':'bg-[#141418] border-zinc-800 text-zinc-300'}`}>{category.id==='all'&&<LayoutGrid size={12} className="inline mr-1"/>}{category.name}</button>)}
        </nav>
        <section aria-label="Available menu" className="p-3 grid grid-cols-2 gap-2">
          {visible.map(product=><article key={product.id} className="bg-[#141418] border border-zinc-800 overflow-hidden">
            <button className="w-full text-left" aria-label={`Customize ${product.name}`} onClick={()=>setConfigured(product)}><div className="aspect-[4/3] bg-zinc-900 flex items-center justify-center overflow-hidden">{product.images.length?<img src={product.images[product.mainImageIndex || 0]} alt={product.name} loading="lazy" className="w-full h-full object-cover"/>:<Utensils className="text-zinc-700" size={32}/>}</div><div className="px-2 pt-2"><h2 className="text-xs font-bold line-clamp-2">{product.name}</h2><p className="text-[10px] text-zinc-400 line-clamp-1 mt-1">{product.description}</p></div></button>
            <div className="px-2 pb-2 mt-2 flex items-center justify-between gap-1"><span className="text-xs font-black text-amber-400">{money(Math.round(product.basePrice*100))}</span><button aria-label={`Add ${product.name}`} onClick={()=>setConfigured(product)} className="flex items-center gap-1 border border-amber-500/60 text-amber-400 px-2 py-1 text-xs font-bold"><Plus size={12}/>Add</button></div>
            <p className="px-2 pb-2 text-[10px] text-zinc-500"><Clock size={10} className="inline mr-1"/>~{product.prepTimeMinutes} min{product.isComboPackage?' · Combo':''}</p>
          </article>)}
        </section>
        {!visible.length&&<p className="px-3 py-6 text-sm text-zinc-400">No available items match this selection.</p>}
        {!connected&&<p className="px-3 text-xs text-amber-300">The restaurant’s WhatsApp connection is offline. Please ask staff before ordering.</p>}
        {count>0&&<footer className="fixed bottom-0 inset-x-0 z-30 bg-[#0D0D11] border-t border-zinc-800 p-3"><button onClick={()=>setReview(true)} className="max-w-md mx-auto w-full flex items-center justify-between bg-amber-500 text-black p-3 font-black text-sm"><span><ShoppingBag size={16} className="inline mr-2"/>{count} items · View order</span><span>{activeTotal!==undefined?money(activeTotal):'Checking total…'}</span></button></footer>}
      </>}
    </main>
    <ProductConfiguratorModal product={configured} isOpen={!!configured} onClose={()=>setConfigured(null)} onAddToCart={add}/>
    <Modal isOpen={review} onClose={()=>{if(!sending)setReview(false);}} title={`Your order · Table ${context?.table.number || ''}`} maxWidth="md">
      <div className="space-y-4">{cart.map(line=><div key={line.key} className="border-b border-zinc-800 pb-3"><strong className="text-sm">{line.name}</strong><p className="text-xs text-zinc-400">{line.variant.name}{line.modifiers.length?' · '+line.modifiers.map(mod=>mod.optionName).join(', '):''}</p><div className="flex items-center gap-3 mt-2"><button aria-label={`Remove one ${line.name}`} disabled={sending} onClick={()=>quantity(line.key,-1)} className="p-2 border border-zinc-700"><Minus size={14}/></button><span>{line.quantity}</span><button aria-label={`Add one ${line.name}`} disabled={sending} onClick={()=>quantity(line.key,1)} className="p-2 border border-zinc-700"><Plus size={14}/></button></div></div>)}
        <label className="block text-sm">Order notes<textarea aria-label="Order notes" value={notes} maxLength={1000} onChange={event=>setNotes(event.target.value)} className="w-full bg-zinc-900 border border-zinc-700 p-2 mt-2" placeholder="Less spicy, allergies, special requests…"/></label>
        {quoteError&&<p role="alert" className="text-sm text-red-300">{quoteError}</p>}{error&&<p role="alert" className="text-sm text-red-300">{error}</p>}
        {quoteReady&&<div className="text-sm space-y-1"><p className="flex justify-between"><span>Subtotal</span><span>{money(quoteReady.subtotalAmount)}</span></p>{quoteReady.discountAmount>0&&<p className="flex justify-between text-emerald-400"><span>Discount</span><span>−{money(quoteReady.discountAmount)}</span></p>}{quoteReady.serviceChargeAmount>0&&<p className="flex justify-between"><span>Service charge</span><span>{money(quoteReady.serviceChargeAmount)}</span></p>}<p className="flex justify-between text-lg font-black text-amber-400 pt-2"><span>Total</span><span>{money(quoteReady.totalAmount)}</span></p></div>}
        <p className="text-xs text-zinc-400">Payment at the restaurant. Please wait for staff to confirm your order.</p>
        <button disabled={sending||!quoteReady||!connected||!cart.length} onClick={submit} className="w-full bg-amber-500 text-black p-3 font-black text-sm disabled:opacity-40"><Send size={14} className="inline mr-2"/>{sending?'Sending your order…':'Place order on WhatsApp'}</button>
      </div>
    </Modal>
  </div>;
}
