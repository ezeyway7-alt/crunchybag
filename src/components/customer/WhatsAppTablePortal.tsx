import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Coffee,
  Drumstick,
  Flame,
  LayoutGrid,
  Loader2,
  Minus,
  Phone,
  Plus,
  Search,
  Sparkles,
  User,
  Utensils,
  X,
} from 'lucide-react';
import { Product, ProductVariant, SelectedModifier } from '../../types';
import { fromCategory, fromProduct, menuSocket } from '../../lib/catalogApi';
import { CrunchyLogo } from '../common/CrunchyLogo';
import { ProductConfiguratorModal } from './ProductConfiguratorModal';
import { SkeletonProductGrid } from '../common/Skeleton';
import { forceUnlockScroll, useScrollLock } from '../../lib/scrollLock';

type Line = {
  key: string;
  productId: string;
  name: string;
  variant: ProductVariant;
  modifiers: SelectedModifier[];
  quantity: number;
};

type Context = {
  table: {
    id: number;
    number: string;
    section: string;
    outletId: number;
    outletName: string;
  };
  categories: any[];
  validUntil?: number;
};

const money = (amount: number) =>
  `Rs. ${(amount / 100).toLocaleString('en-NP', {
    minimumFractionDigits: amount % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;

async function request(path: string, body?: any, key?: string, signal?: AbortSignal) {
  const response = await fetch(`/whatsapp-lab/api/${path}`, {
    method: body ? 'POST' : 'GET',
    credentials: 'omit',
    signal,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json();
  if (!response.ok) {
    throw Object.assign(
      new Error(data.error || 'The restaurant is temporarily unavailable.'),
      { code: data.code, status: response.status }
    );
  }
  return data;
}

const getCategoryIcon = (iconName: string) => {
  switch (iconName) {
    case 'Flame':
      return <Flame className="w-3.5 h-3.5" />;
    case 'Drumstick':
      return <Drumstick className="w-3.5 h-3.5" />;
    case 'Coffee':
      return <Coffee className="w-3.5 h-3.5" />;
    case 'Sparkles':
      return <Sparkles className="w-3.5 h-3.5" />;
    default:
      return <Utensils className="w-3.5 h-3.5" />;
  }
};

export function WhatsAppTablePortal() {
  const token = new URLSearchParams(window.location.search).get('token') || '';
  const storageKey = `whatsapp-table:${token}`;
  const initial = useMemo(() => {
    try {
      return JSON.parse(sessionStorage.getItem(storageKey) || '{}');
    } catch {
      return {};
    }
  }, [storageKey]);

  const [context, setContext] = useState<Context | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [cart, setCart] = useState<Line[]>(initial.cart || []);
  const [customer, setCustomer] = useState(initial.customer || '');
  const [phone, setPhone] = useState(initial.phone || '');
  const [notes, setNotes] = useState(initial.notes || '');
  const [active, setActive] = useState('all');
  const [isCategoryLoading, setIsCategoryLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [configured, setConfigured] = useState<Product | null>(null);
  const [review, setReview] = useState(false);
  const [quote, setQuote] = useState<{ key: string; data: any } | null>(null);
  const [quoteError, setQuoteError] = useState('');
  const [revision, setRevision] = useState(0);
  const [receipt, setReceipt] = useState<any>(initial.receipt || null);
  const [sending, setSending] = useState(false);
  const [connected, setConnected] = useState(false);

  const pending = useRef<{ body: string; key: string } | null>(initial.pending || null);
  const lock = useRef(false);

  useEffect(() => {
    forceUnlockScroll();
    return () => {
      forceUnlockScroll();
    };
  }, []);

  useScrollLock(review || !!configured);

  const items = useMemo(
    () =>
      cart.map((line) => ({
        product_id: line.productId,
        variant_id: line.variant.id || null,
        modifier_option_ids: line.modifiers.map((mod) => mod.optionId),
        quantity: line.quantity,
      })),
    [cart]
  );

  const body = { qrToken: token, items, customer, phone, notes };
  const quoteKey = JSON.stringify(body);
  const quoteReady = quote?.key === quoteKey ? quote.data : null;

  const products = useMemo(
    () => context?.categories.flatMap((category) => category.products).map(fromProduct) || [],
    [context]
  );
  const categories = useMemo(
    () => context?.categories.map(fromCategory).filter((c) => !c.isArchived) || [],
    [context]
  );

  const visible = useMemo(() => {
    return products.filter((product) => {
      if (product.showOnQr === false) return false;
      const matchCat =
        active === 'all' ||
        (active === 'special' &&
          (product.isComboPackage ||
            product.dietary.includes("Chef's Choice") ||
            product.dietary.includes('Popular'))) ||
        product.categoryId === active;

      const matchSearch =
        !search ||
        `${product.name} ${product.description}`.toLowerCase().includes(search.toLowerCase());

      return matchCat && matchSearch;
    });
  }, [products, active, search]);

  const count = cart.reduce((sum, line) => sum + line.quantity, 0);
  const localCartTotal = useMemo(
    () =>
      cart.reduce((sum, line) => {
        const modsTotal = line.modifiers.reduce((mSum, m) => mSum + (m.priceDelta || 0), 0);
        return sum + (line.variant.price + modsTotal) * line.quantity;
      }, 0),
    [cart]
  );

  useEffect(() => {
    document.documentElement.classList.add('dark');
    document.title = 'Order from your table | Crunchy Bag';
    let meta = document.querySelector('meta[name="robots"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'robots');
      document.head.append(meta);
    }
    meta.setAttribute('content', 'noindex,nofollow');
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let live = true;
    if (!token) {
      setError('Scan the WhatsApp ordering QR on your table to open its menu.');
      setLoading(false);
      return;
    }
    request(`table-context?token=${encodeURIComponent(token)}`, undefined, undefined, controller.signal)
      .then((data) => {
        if (live) {
          setContext(data);
          setError('');
        }
      })
      .catch((err) => {
        if (live) setError(err.message);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
      controller.abort();
    };
  }, [token, revision]);

  useEffect(() => {
    if (!context) return;
    let stopped = false;
    let socket: WebSocket | undefined;
    let retry: ReturnType<typeof setTimeout>;
    let attempt = 0;
    const connect = () => {
      socket = new WebSocket(menuSocket(String(context.table.outletId)));
      socket.onopen = () => {
        if (attempt) setRevision((value) => value + 1);
        attempt = 0;
      };
      socket.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.event === 'MENU_UPDATED' || data.event_type === 'MENU_UPDATED') {
            setRevision((value) => value + 1);
          }
        } catch {}
      };
      socket.onclose = () => {
        if (!stopped) retry = setTimeout(connect, Math.min(30000, 1000 * 2 ** attempt++));
      };
      socket.onerror = () => socket?.close();
    };
    connect();
    const timer =
      typeof context.validUntil === 'number'
        ? setTimeout(
            () => setRevision((value) => value + 1),
            Math.max(1000, context.validUntil * 1000 - Date.now() + 100)
          )
        : undefined;
    return () => {
      stopped = true;
      clearTimeout(retry);
      clearTimeout(timer);
      socket?.close();
    };
  }, [context?.table.outletId, context?.validUntil]);

  useEffect(() => {
    const controller = new AbortController();
    let live = true;
    setQuote(null);
    const timer = setTimeout(() => {
      if (!items.length || !context || receipt) return;
      request('table-quote', JSON.parse(quoteKey), undefined, controller.signal)
        .then((data) => {
          if (live) {
            setQuote({ key: quoteKey, data });
            setQuoteError('');
          }
        })
        .catch((err) => {
          if (live) setQuoteError(err.message);
        });
    }, 250);
    return () => {
      live = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [quoteKey, revision, !!context, !!receipt]);

  useEffect(() => {
    let live = true;
    const load = () =>
      request('status')
        .then((data) => {
          if (live) setConnected(data.ready && data.mode === 'whatsapp');
        })
        .catch(() => {
          if (live) setConnected(false);
        });
    void load();
    const timer = setInterval(load, 15000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({ cart, customer, phone, notes, pending: pending.current, receipt })
      );
    } catch {}
  }, [cart, customer, phone, notes, receipt, sending, storageKey]);

  useEffect(() => {
    if (
      !receipt ||
      !pending.current ||
      receipt.status !== 'submitted' ||
      ['read', 'delivered', 'failed'].includes(receipt.deliveryStatus)
    ) {
      return;
    }
    let live = true;
    let checks = 0;
    const timer = setInterval(async () => {
      try {
        const data = await request(
          `table-orders/${encodeURIComponent(receipt.id)}`,
          undefined,
          pending.current?.key
        );
        if (live) setReceipt(data);
      } catch {}
      if (++checks >= 20) clearInterval(timer);
    }, 3000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [receipt?.id, receipt?.deliveryStatus]);

  function handleCategorySelect(cat: string) {
    if (cat === active) return;
    setIsCategoryLoading(true);
    setActive(cat);
    setTimeout(() => setIsCategoryLoading(false), 180);
  }

  function add(
    product: Product,
    variant: ProductVariant,
    modifiers: SelectedModifier[],
    quantity: number
  ) {
    const key = JSON.stringify([
      product.id,
      variant.id,
      modifiers.map((mod) => mod.optionId).sort(),
    ]);
    setCart((previous) =>
      previous.some((line) => line.key === key)
        ? previous.map((line) =>
            line.key === key ? { ...line, quantity: Math.min(100, line.quantity + quantity) } : line
          )
        : [...previous, { key, productId: product.id, name: product.name, variant, modifiers, quantity }]
    );
    setConfigured(null);
  }

  function handleQuickAdd(product: Product) {
    if (product.variants.length > 1 || product.modifierGroups.some((g) => g.required)) {
      setConfigured(product);
      return;
    }
    const defaultVariant = product.variants[0] || {
      id: '',
      name: 'Standard',
      price: product.basePrice,
    };
    add(product, defaultVariant, [], 1);
  }

  function getCartQuantityForProduct(productId: string) {
    return cart.filter((line) => line.productId === productId).reduce((sum, l) => sum + l.quantity, 0);
  }

  function adjustProductQty(productId: string, delta: number) {
    const matching = cart.find((line) => line.productId === productId);
    if (!matching) return;
    quantity(matching.key, delta);
  }

  function quantity(key: string, delta: number) {
    setCart((previous) =>
      previous
        .map((line) =>
          line.key === key ? { ...line, quantity: Math.min(100, line.quantity + delta) } : line
        )
        .filter((line) => line.quantity > 0)
    );
  }

  async function submit() {
    if (lock.current || !quoteReady || !connected) return;
    const payload = JSON.stringify({ ...body, expectedTotal: quoteReady.totalAmount });
    if (pending.current && pending.current.body !== payload) {
      setError(
        'An earlier submission needs checking. Restore its details and retry before creating another order.'
      );
      return;
    }
    pending.current ||= { body: payload, key: crypto.randomUUID() };
    lock.current = true;
    setSending(true);
    setError('');
    try {
      const result = await request('table-orders', JSON.parse(payload), pending.current.key);
      setReceipt(result);
      setReview(false);
    } catch (err: any) {
      setError(err.message);
      if (err.code === 'PRICE_CHANGED' || err.status === 400) {
        pending.current = null;
        setQuote(null);
        setRevision((value) => value + 1);
      }
    } finally {
      lock.current = false;
      setSending(false);
    }
  }

  const activeTotal = quoteReady?.totalAmount;
  const statusText =
    receipt?.status === 'failed' || receipt?.deliveryStatus === 'failed'
      ? 'The message could not be delivered. Please speak to staff.'
      : receipt?.status === 'unknown'
        ? 'The sending result is uncertain. Please check with staff before placing it again.'
        : ['delivered', 'read'].includes(receipt?.deliveryStatus)
          ? 'Your order details reached the restaurant’s WhatsApp. Please wait for staff to confirm.'
          : receipt?.deliveryStatus === 'server-ack'
            ? 'WhatsApp accepted your message. Waiting for delivery to the restaurant.'
            : 'Your order details were submitted. Waiting for WhatsApp delivery confirmation.';

  return (
    <div className="min-h-screen w-full max-w-full bg-[#09090C] text-zinc-100 flex flex-col font-sans pb-28 antialiased">
      {error && (
        <p role="alert" className="p-3 text-xs text-rose-400 break-words bg-rose-950/30 border-b border-rose-900/50">
          {error}
        </p>
      )}

      {/* TOP BAR: BRAND, TABLE CHIP, DINING MODE */}
      <header className="sticky top-0 z-40 bg-[#0E0E12]/95 backdrop-blur-md border-b border-zinc-800/80 px-2.5 sm:px-3.5 py-2 sm:py-2.5 shadow-sm w-full max-w-full">
        <div className="max-w-md mx-auto flex items-center justify-between gap-1.5 sm:gap-2 w-full min-w-0">
          <div className="flex items-center shrink-0">
            <CrunchyLogo size="sm" className="h-6 sm:h-7 w-auto" />
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink min-w-0 justify-end">
            <div className="flex items-center gap-1 px-2 py-1 bg-zinc-900 border border-zinc-700/70 text-amber-400 text-[11px] font-bold shrink-0 max-w-[130px] sm:max-w-none">
              <Utensils className="w-3 h-3 text-amber-400 shrink-0" />
              <span className="truncate">
                {context ? `Table ${context.table.number}` : 'Table Ordering'}
              </span>
            </div>

            <div className="flex bg-zinc-900 border border-zinc-800 p-0.5 text-[9.5px] font-bold shrink-0">
              <span className="px-1.5 sm:px-2 py-0.5 bg-amber-500 text-black font-black">
                Dine-In
              </span>
            </div>
          </div>
        </div>
      </header>

      {!context && !loading ? (
        <main className="max-w-md mx-auto px-3.5 py-8 w-full flex-1">
          <div className="bg-[#121217] border border-zinc-800 p-5 space-y-2 text-center">
            <Utensils className="w-8 h-8 text-amber-400 mx-auto" />
            <h1 className="text-base font-black text-white uppercase">Scan your table QR</h1>
            <p className="text-xs text-zinc-400">
              Use the WhatsApp ordering QR provided by staff for your table.
            </p>
          </div>
        </main>
      ) : receipt && context ? (
        <main className="max-w-md mx-auto px-3 sm:px-4 py-6 w-full flex-1">
          <div className="bg-[#121217] border border-amber-500/60 p-4 text-center space-y-3 shadow-2xl">
            <div className="w-12 h-12 bg-amber-500 text-black mx-auto flex items-center justify-center font-black">
              <Check className="w-7 h-7 stroke-[3]" />
            </div>

            <div>
              <span className="text-[10px] font-mono text-emerald-400 uppercase tracking-widest block font-bold">
                Sent to Restaurant WhatsApp
              </span>
              <h1 className="text-lg font-black text-white uppercase mt-0.5">
                Table {context.table.number} Order {receipt.id}
              </h1>
              <p role="status" className="text-xs text-zinc-300 mt-1">
                {statusText}
              </p>
              <p className="text-[11px] text-zinc-400 mt-1">
                {context.table.outletName} · Table {context.table.number} · Payment at restaurant
              </p>
            </div>

            <pre className="whitespace-pre-wrap break-words text-left bg-black/50 p-3 text-xs leading-5 border border-zinc-800 text-zinc-200 font-mono">
              {receipt.message}
            </pre>

            <button
              type="button"
              className="w-full py-2.5 bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-black font-black text-xs uppercase tracking-wider transition-colors cursor-pointer"
              onClick={() => {
                pending.current = null;
                setReceipt(null);
                setCart([]);
                setQuote(null);
                setError('');
              }}
            >
              Start Another Order
            </button>
          </div>
        </main>
      ) : (
        <>
          {/* CONTACT & SEARCH BAR */}
          <section className="bg-[#0D0D11] border-b border-zinc-800/60 px-2.5 sm:px-3.5 py-2 sm:py-2.5 w-full max-w-full">
            <div className="max-w-md mx-auto space-y-2 w-full min-w-0">
              <div className="grid grid-cols-2 gap-1.5 sm:gap-2 w-full">
                <div className="min-w-0 flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 bg-[#141418] border border-zinc-800/80 focus-within:border-amber-500/80 transition-colors overflow-hidden">
                  <Phone className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  <input
                    aria-label="Your phone number"
                    type="tel"
                    maxLength={32}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Phone (Optional)"
                    className="w-full min-w-0 bg-transparent text-base sm:text-xs text-white placeholder:text-zinc-500 focus:outline-none font-mono"
                  />
                </div>

                <div className="min-w-0 flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 bg-[#141418] border border-zinc-800/80 focus-within:border-amber-500/80 transition-colors overflow-hidden">
                  <User className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  <input
                    aria-label="Your name"
                    type="text"
                    maxLength={120}
                    value={customer}
                    onChange={(e) => setCustomer(e.target.value)}
                    placeholder="Name (Optional)"
                    className="w-full min-w-0 bg-transparent text-base sm:text-xs text-white placeholder:text-zinc-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="relative flex items-center bg-[#141418] border border-zinc-800/80 px-2 sm:px-2.5 py-1.5 focus-within:border-amber-500/80 transition-colors w-full overflow-hidden">
                <Search className="w-3.5 h-3.5 text-zinc-400 mr-2 shrink-0" />
                <input
                  aria-label="Search menu"
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search burgers, tenders, drinks..."
                  className="w-full min-w-0 bg-transparent text-base sm:text-xs text-white placeholder:text-zinc-500 focus:outline-none"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="text-zinc-500 hover:text-white text-xs shrink-0 pl-1"
                    aria-label="Clear search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {!loading && !connected && (
                <div className="bg-amber-950/30 border border-amber-500/40 px-2.5 py-1.5 text-[11px] text-amber-300 flex items-center gap-2">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                  <span>The restaurant’s WhatsApp connection is offline. Please ask staff before ordering.</span>
                </div>
              )}
            </div>
          </section>

          {/* CATEGORY FILTER TRACK */}
          <nav
            aria-label="Menu categories"
            className="sticky top-[45px] sm:top-[49px] z-30 bg-[#09090C]/95 backdrop-blur-md border-b border-zinc-800/80 py-2 px-2.5 sm:px-3.5 w-full max-w-full"
          >
            <div className="max-w-md mx-auto flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => handleCategorySelect('all')}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-all border ${
                  active === 'all'
                    ? 'bg-amber-500 text-black border-amber-500 font-black shadow-sm'
                    : 'bg-[#141418] text-zinc-300 border-zinc-800 hover:border-zinc-700'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
                <span>All Menu</span>
              </button>

              <button
                type="button"
                onClick={() => handleCategorySelect('special')}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-all border ${
                  active === 'special'
                    ? 'bg-amber-500 text-black border-amber-500 font-black shadow-sm'
                    : 'bg-[#141418] text-zinc-300 border-zinc-800 hover:border-zinc-700'
                }`}
              >
                <Sparkles className={`w-3.5 h-3.5 ${active === 'special' ? 'text-black' : 'text-amber-400'}`} />
                <span>Specials</span>
              </button>

              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => handleCategorySelect(cat.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-all border ${
                    active === cat.id
                      ? 'bg-amber-500 text-black border-amber-500 font-black shadow-sm'
                      : 'bg-[#141418] text-zinc-300 border-zinc-800 hover:border-zinc-700'
                  }`}
                >
                  {getCategoryIcon(cat.iconName)}
                  <span>{cat.name}</span>
                </button>
              ))}
            </div>
          </nav>

          {/* MENU ITEMS LIST */}
          <main
            aria-label="Available menu"
            className="max-w-md mx-auto px-2.5 sm:px-3.5 py-3 w-full flex-1 space-y-2 sm:space-y-2.5"
          >
            {loading || isCategoryLoading ? (
              <SkeletonProductGrid count={6} />
            ) : (
              <>
                {visible.map((product) => {
                  const qtyInCart = getCartQuantityForProduct(product.id);
                  const imgSrc = product.images[product.mainImageIndex || 0] || product.images[0];

                  return (
                    <article
                      key={product.id}
                      className="bg-[#121217] border border-zinc-800/80 hover:border-zinc-700 transition-colors p-2 sm:p-2.5 flex items-center gap-2.5 sm:gap-3 shadow-sm w-full max-w-full overflow-hidden"
                    >
                      {/* Product Thumbnail */}
                      <div
                        onClick={() => setConfigured(product)}
                        className="relative w-18 h-18 sm:w-20 sm:h-20 bg-zinc-900 overflow-hidden shrink-0 cursor-pointer flex items-center justify-center"
                      >
                        {imgSrc ? (
                          <img
                            src={imgSrc}
                            alt={product.name}
                            loading="lazy"
                            className="w-full h-full object-cover object-center"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <Utensils className="w-6 h-6 text-zinc-700" />
                        )}
                        {product.dietary.includes("Chef's Choice") && (
                          <span className="absolute top-1 left-1 bg-amber-500 text-black font-black text-[8px] px-1 uppercase">
                            Chef
                          </span>
                        )}
                      </div>

                      {/* Details */}
                      <div className="flex-1 min-w-0">
                        <h2
                          onClick={() => setConfigured(product)}
                          className="text-xs font-bold text-white line-clamp-1 cursor-pointer hover:text-amber-400 transition-colors"
                        >
                          {product.name}
                        </h2>
                        <p className="text-[10px] text-zinc-400 line-clamp-1 mt-0.5">
                          {product.description}
                        </p>

                        <div className="flex items-center justify-between mt-2 gap-2">
                          <span className="text-xs font-black text-amber-400 font-mono shrink-0">
                            Rs. {product.basePrice}
                          </span>

                          {qtyInCart > 0 ? (
                            <div className="flex items-center bg-zinc-900 border border-amber-500/50 shrink-0">
                              <button
                                type="button"
                                aria-label={`Remove one ${product.name}`}
                                onClick={() => adjustProductQty(product.id, -1)}
                                className="p-1 text-amber-400 hover:bg-zinc-800 transition-colors active:bg-zinc-700"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="px-2 text-xs font-mono font-bold text-white">
                                {qtyInCart}
                              </span>
                              <button
                                type="button"
                                aria-label={`Add one ${product.name}`}
                                onClick={() => handleQuickAdd(product)}
                                className="p-1 text-amber-400 hover:bg-zinc-800 transition-colors active:bg-zinc-700"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              aria-label={`Add ${product.name}`}
                              onClick={() => handleQuickAdd(product)}
                              className="flex items-center gap-1 px-2.5 py-1 bg-amber-500 hover:bg-amber-400 text-black text-[11px] font-black uppercase tracking-wider transition-colors active:bg-amber-600 shadow cursor-pointer shrink-0"
                            >
                              <Plus className="w-3 h-3 stroke-[3]" />
                              <span>Add</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}

                {visible.length === 0 && (
                  <div className="py-12 text-center text-zinc-500 space-y-2">
                    <Search className="w-8 h-8 text-zinc-600 mx-auto" />
                    <p className="text-xs">No items match your search query.</p>
                    <button
                      type="button"
                      onClick={() => {
                        setActive('all');
                        setSearch('');
                      }}
                      className="text-xs text-amber-400 underline font-bold"
                    >
                      Reset Filters
                    </button>
                  </div>
                )}
              </>
            )}
          </main>

          {/* BOTTOM STICKY ORDER BAR */}
          {count > 0 && (
            <footer className="fixed bottom-0 inset-x-0 z-40 bg-[#0F0F14]/98 backdrop-blur-lg border-t border-zinc-800 px-3 py-2.5 sm:py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-2xl w-full max-w-full overflow-hidden">
              <div className="max-w-md mx-auto flex items-center justify-between gap-2.5 sm:gap-3 w-full min-w-0">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-xs text-zinc-400 truncate">
                    <span className="font-bold text-white truncate">{count} items in tray</span>
                    <span>•</span>
                    <span className="text-amber-400 font-mono font-black text-sm shrink-0">
                      {activeTotal !== undefined ? money(activeTotal) : `Rs. ${localCartTotal}`}
                    </span>
                  </div>
                  <p className="text-[10px] text-zinc-500 truncate mt-0.5">
                    Dining at {context ? `Table ${context.table.number}` : 'Table'} · WhatsApp Order
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setReview(true)}
                  className="px-3.5 sm:px-4 py-2 sm:py-2.5 bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-black text-xs font-black uppercase tracking-wider flex items-center gap-1.5 sm:gap-2 shadow-lg shadow-amber-500/20 transition-colors cursor-pointer shrink-0"
                >
                  <span className="truncate">Review &amp; Order</span>
                  <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                </button>
              </div>
            </footer>
          )}
        </>
      )}

      {/* PRODUCT CONFIGURATOR MODAL */}
      <ProductConfiguratorModal
        product={configured}
        isOpen={!!configured}
        onClose={() => setConfigured(null)}
        onAddToCart={add}
      />

      {/* CONFIRM ORDER MODAL / DRAWER */}
      {review && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-hidden">
          <div className="bg-[#121217] border-t sm:border border-zinc-800 max-w-md w-full p-3.5 sm:p-5 text-left space-y-3 sm:space-y-3.5 max-h-[85vh] sm:max-h-[90vh] overflow-y-auto overflow-x-hidden pb-[max(1rem,env(safe-area-inset-bottom))]">
            <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
              <div className="flex items-center gap-2 min-w-0">
                <Utensils className="w-4 h-4 text-amber-400 shrink-0" />
                <h3 className="text-xs sm:text-sm font-black text-white uppercase truncate">
                  Confirm Table Order
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!sending) setReview(false);
                }}
                className="p-1 text-zinc-400 hover:text-white shrink-0"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Items Summary in Tray */}
            <div className="space-y-2 bg-black/40 p-2.5 border border-zinc-800/80 overflow-hidden">
              <span className="text-[10px] uppercase font-bold text-zinc-400 block">
                Items to Send on WhatsApp
              </span>
              {cart.map((line) => {
                const modsTotal = line.modifiers.reduce((s, m) => s + (m.priceDelta || 0), 0);
                const lineTotal = (line.variant.price + modsTotal) * line.quantity;
                return (
                  <div
                    key={line.key}
                    className="flex items-center justify-between gap-2 text-xs text-zinc-300 border-b border-zinc-800/60 pb-2 last:border-b-0 last:pb-0"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-white truncate">{line.name}</div>
                      <div className="text-[10px] text-zinc-400 truncate">
                        {line.variant.name}
                        {line.modifiers.length
                          ? ` · ${line.modifiers.map((mod) => mod.optionName).join(', ')}`
                          : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="flex items-center bg-zinc-900 border border-zinc-700">
                        <button
                          type="button"
                          aria-label={`Remove one ${line.name}`}
                          disabled={sending}
                          onClick={() => quantity(line.key, -1)}
                          className="p-1 text-zinc-300 hover:text-white disabled:opacity-40"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="px-1.5 text-[11px] font-mono font-bold text-white">
                          {line.quantity}
                        </span>
                        <button
                          type="button"
                          aria-label={`Add one ${line.name}`}
                          disabled={sending}
                          onClick={() => quantity(line.key, 1)}
                          className="p-1 text-zinc-300 hover:text-white disabled:opacity-40"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                      <span className="font-mono text-amber-400 font-bold w-16 text-right">
                        Rs. {lineTotal}
                      </span>
                    </div>
                  </div>
                );
              })}

              {quoteReady ? (
                <div className="pt-2 border-t border-zinc-800 space-y-1 text-xs">
                  <div className="flex justify-between text-zinc-400">
                    <span>Subtotal</span>
                    <span className="font-mono">{money(quoteReady.subtotalAmount)}</span>
                  </div>
                  {quoteReady.discountAmount > 0 && (
                    <div className="flex justify-between text-emerald-400">
                      <span>Discount</span>
                      <span className="font-mono">−{money(quoteReady.discountAmount)}</span>
                    </div>
                  )}
                  {quoteReady.serviceChargeAmount > 0 && (
                    <div className="flex justify-between text-zinc-400">
                      <span>Service charge</span>
                      <span className="font-mono">{money(quoteReady.serviceChargeAmount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-xs font-bold text-white pt-1">
                    <span>Order Total</span>
                    <span className="font-mono text-amber-400 text-sm font-black">
                      {money(quoteReady.totalAmount)}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="pt-2 border-t border-zinc-800 flex items-center justify-between text-xs font-bold text-white">
                  <span>Order Total</span>
                  <span className="font-mono text-amber-400 text-sm font-black">
                    Rs. {localCartTotal}
                  </span>
                </div>
              )}
            </div>

            {/* Table & Guest Details */}
            <div className="space-y-2.5 overflow-hidden">
              <div className="grid grid-cols-2 gap-2">
                <div className="min-w-0">
                  <label className="text-[10px] text-zinc-400 block uppercase font-bold mb-1 truncate">
                    Table / Spot
                  </label>
                  <div className="bg-zinc-900 border border-zinc-700 px-2.5 py-2 text-xs sm:text-sm text-white font-mono font-bold truncate">
                    Table {context?.table.number || ''}
                  </div>
                </div>

                <div className="min-w-0">
                  <label className="text-[10px] text-zinc-400 block uppercase font-bold mb-1 truncate">
                    Name (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={customer}
                    onChange={(e) => setCustomer(e.target.value)}
                    placeholder="Your name"
                    className="w-full min-w-0 bg-zinc-900 border border-zinc-700 px-2.5 py-2 text-base sm:text-xs text-white focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div className="min-w-0">
                <label className="text-[10px] text-zinc-400 block uppercase font-bold mb-1">
                  Contact Number (Optional)
                </label>
                <input
                  type="tel"
                  maxLength={32}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="98XXXXXXXX"
                  className="w-full min-w-0 bg-zinc-900 border border-zinc-700 px-2.5 py-2 text-base sm:text-xs text-white focus:outline-none focus:border-amber-500 font-mono"
                />
              </div>

              <div className="min-w-0">
                <label className="text-[10px] text-zinc-400 block uppercase font-bold mb-1">
                  Order Notes / Requests
                </label>
                <input
                  aria-label="Order notes"
                  type="text"
                  maxLength={1000}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Less spicy, allergies, special requests..."
                  className="w-full min-w-0 bg-zinc-900 border border-zinc-700 px-2.5 py-2 text-base sm:text-xs text-white focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            {(quoteError || error) && (
              <div
                role="alert"
                className="p-2.5 bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400 font-bold flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                <span className="flex-1 break-words">{error || quoteError}</span>
              </div>
            )}

            <p className="text-[11px] text-zinc-400">
              Payment at the restaurant. Please wait for staff to confirm your order.
            </p>

            <div className="pt-1">
              <button
                type="button"
                disabled={sending || !quoteReady || !connected || !cart.length}
                onClick={submit}
                className="w-full py-3 bg-amber-500 hover:bg-amber-400 active:bg-amber-600 disabled:opacity-60 text-black font-black uppercase text-xs tracking-wider flex items-center justify-center gap-2 shadow-lg transition-colors cursor-pointer"
              >
                {sending ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span>Sending Order on WhatsApp...</span>
                  </>
                ) : (
                  <>
                    <span>Place Order on WhatsApp</span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
