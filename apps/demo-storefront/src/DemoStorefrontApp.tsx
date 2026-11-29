import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { AlertTriangle, Check, Plus, Wrench } from 'lucide-react';
import { FlagLensOverlay } from '@flaglens/devtools';
import { STORE_PRODUCTS, type StoreProduct } from './catalog';
import { CheckoutPanel, type CartItem } from './components/CheckoutPanel';
import {
  CHECKOUT_EXPERIMENT_FLAG,
  flagsmithClient,
  initDemoFlagsmith,
  isWiringBugActive,
  recordCheckoutConversion,
  setWiringBugMode,
  type CheckoutVariant,
} from './flagsmithClient';

function ProductImage({ src, alt, title }: { src: string; alt: string; title: string }) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div className="w-full aspect-[4/3] bg-slate-100 flex items-center justify-center p-6 text-center">
        <span className="font-display text-sm font-semibold text-slate-500">{title}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-full aspect-[4/3] object-cover bg-slate-100 transition-transform duration-300 group-hover:scale-[1.02]"
    />
  );
}

export function DemoStorefrontApp() {
  const store = flagsmithClient.__flagLensStore;
  const lensSnapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);

  const [ready, setReady] = useState(false);
  const [wiringBug, setWiringBug] = useState(isWiringBugActive());
  const [justAddedId, setJustAddedId] = useState<string | null>(null);
  const [cart, setCart] = useState<CartItem[]>([
    { product: STORE_PRODUCTS[0], quantity: 1 },
  ]);

  useEffect(() => {
    let active = true;
    void initDemoFlagsmith().then(() => {
      if (active) setReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  // Resolve evaluated variant reactively (includes sessionStorage overrides from FlagLensOverlay)
  const checkoutFlag = lensSnapshot.flags.find((f) => f.key === CHECKOUT_EXPERIMENT_FLAG);
  const activeVariant: CheckoutVariant =
    checkoutFlag?.variant === 'variant_trust_bar' || checkoutFlag?.value === 'variant_trust_bar'
      ? 'variant_trust_bar'
      : 'control';

  const thresholdFlag = lensSnapshot.flags.find((f) => f.key === 'free_express_threshold');
  const freeExpressThreshold =
    typeof thresholdFlag?.value === 'number' && thresholdFlag.enabled ? thresholdFlag.value : 250;

  const handleToggleWiringBug = () => {
    const next = !wiringBug;
    setWiringBug(next);
    setWiringBugMode(next);
  };

  const handleAddToCart = (product: StoreProduct) => {
    setCart((prev) => {
      const existing = prev.find((item) => item.product.id === product.id);
      if (existing) {
        return prev.map((item) =>
          item.product.id === product.id ? { ...item, quantity: item.quantity + 1 } : item
        );
      }
      return [...prev, { product, quantity: 1 }];
    });
    setJustAddedId(product.id);
    setTimeout(() => setJustAddedId((curr) => (curr === product.id ? null : curr)), 1200);
  };

  const handleUpdateQuantity = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.product.id === productId ? { ...item, quantity: item.quantity + delta } : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const handleCompleteOrder = (params: {
    orderId: string;
    totalUsd: number;
    email: string;
    fullName: string;
  }) => {
    recordCheckoutConversion({
      orderId: params.orderId,
      totalUsd: params.totalUsd,
      variant: activeVariant,
    });
  };

  const totalBagCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-[#111827] flex flex-col">
      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-[#FAFAFA]/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Kestrel Audio
          </a>

          <nav
            aria-label="Primary Storefront Navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
          >
            <a href="#catalog" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Hardware
            </a>
            <a href="#checkout" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Checkout ({totalBagCount})
            </a>
            <a href="#experiment" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Experiment Spec
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={handleToggleWiringBug}
              aria-pressed={wiringBug}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 ${
                wiringBug
                  ? 'bg-rose-600 hover:bg-rose-700 text-white focus-visible:outline-rose-600'
                  : 'bg-slate-900 hover:bg-slate-800 text-white focus-visible:outline-slate-900'
              }`}
            >
              {wiringBug ? (
                <>
                  <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
                  Restore Healthy Wiring
                </>
              ) : (
                <>
                  <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                  Simulate Wiring Bug
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Slim Wiring Bug Notice (Only visible when bug simulation is toggled on) */}
      {wiringBug && (
        <div
          role="alert"
          data-testid="wiring-bug-banner"
          className="bg-rose-950 text-rose-100 border-b border-rose-800"
        >
          <div className="max-w-6xl mx-auto px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span>
              <strong>Simulated Wiring Fault Active:</strong> Visitor ID rotated, local{' '}
              <code className="font-mono text-rose-200">eventsApiUrl</code> dropped, variant key cleared, and fallback handler disabled. Open{' '}
              <strong>FlagLens → Experiment Doctor</strong> to inspect live diagnostics.
            </span>
            <span className="font-mono text-rose-300 whitespace-nowrap shrink-0">
              Press Ctrl+Shift+F
            </span>
          </div>
        </div>
      )}

      <main id="top" className="flex-1">
        {/* Section 1: Architectural Hero */}
        <section className="border-b border-slate-200 bg-white">
          <div className="max-w-6xl mx-auto px-6 py-16 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-center space-y-5">
              <p className="text-xs font-medium text-slate-500">
                Reference Studio Instruments · FlagLens Live Experimentation Storefront
              </p>
              <h1 className="font-display text-4xl lg:text-5xl font-bold tracking-tight text-slate-900 leading-[1.1] [text-wrap:balance]">
                Precision desktop audio hardware, measured in real time.
              </h1>
              <p className="text-base text-slate-600 max-w-xl leading-relaxed">
                Machined aluminum converters, reference headphones, and tactile controllers built for mixing suites. Every checkout session below evaluates{' '}
                <code className="font-mono text-sm text-slate-900 bg-slate-100 px-1.5 py-0.5 rounded">
                  checkout_cta_layout
                </code>{' '}
                against self-hosted Flagsmith Experimentation.
              </p>

              <div className="pt-2 flex flex-wrap items-center gap-4">
                <a
                  href="#checkout"
                  className="inline-flex items-center justify-center px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  Inspect Active Checkout
                </a>
                <a
                  href="#catalog"
                  className="inline-flex items-center justify-center px-5 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  Browse Hardware
                </a>
              </div>

              <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 font-mono tabular-nums">
                <span>visitor: {lensSnapshot.currentIdentifier ?? 'initializing...'}</span>
                <span aria-hidden="true">·</span>
                <span>
                  active variant: <strong className="text-slate-900">{ready ? activeVariant : '...'}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  doctor: {lensSnapshot.diagnostics.passedCount}/5 passing
                </span>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="h-full rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                <img
                  src={STORE_PRODUCTS[0].imageUrl}
                  alt={STORE_PRODUCTS[0].imageAlt}
                  referrerPolicy="no-referrer"
                  className="w-full h-full min-h-[280px] object-cover"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Section 2: Featured Studio Hardware (3-Column Grid) */}
        <section id="catalog" className="max-w-6xl mx-auto px-6 py-16 space-y-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                Featured Studio Hardware
              </h2>
              <p className="text-sm text-slate-600">
                Add instruments to your bag and test checkout conversion tracking under both multivariate layouts.
              </p>
            </div>
            <span className="text-xs text-slate-500 font-mono">
              3 serialized instruments · Free express shipping over ${freeExpressThreshold}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-7">
            {STORE_PRODUCTS.map((product) => {
              const inBagQty = cart.find((item) => item.product.id === product.id)?.quantity ?? 0;
              const isJustAdded = justAddedId === product.id;

              return (
                <article
                  key={product.id}
                  className="group bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5"
                >
                  <div className="overflow-hidden border-b border-slate-100">
                    <ProductImage src={product.imageUrl} alt={product.imageAlt} title={product.name} />
                  </div>

                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                        <span>{product.category}</span>
                        <span className="font-mono">{product.availability}</span>
                      </div>
                      <h3 className="text-base font-semibold text-slate-900">{product.name}</h3>
                      <p className="text-sm text-slate-600 leading-relaxed">{product.subtitle}</p>
                      <p className="text-xs font-mono text-slate-500 pt-1">{product.spec}</p>
                    </div>

                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                      <span className="text-base font-semibold font-mono tabular-nums text-slate-900">
                        ${product.price.toFixed(0)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleAddToCart(product)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {isJustAdded ? (
                          <>
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            Added ({inBagQty})
                          </>
                        ) : (
                          <>
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                            {inBagQty > 0 ? `Add Another (${inBagQty})` : 'Add to Bag'}
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Section 3: Live A/B Checkout Experiment */}
        <section id="checkout" className="border-t border-slate-200 bg-[#F4F5F7]/70">
          <div className="max-w-6xl mx-auto px-6 py-16 space-y-8">
            <div id="experiment" className="max-w-3xl space-y-2">
              <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                Checkout Experiment Surface
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Driven by Flagsmith multivariate flag{' '}
                <code className="font-mono text-xs text-slate-900 bg-white border border-slate-200 px-1.5 py-0.5 rounded">
                  checkout_cta_layout
                </code>{' '}
                comparing <strong>Standard Single-Column Checkout</strong> (<code className="font-mono text-xs">control</code>) against{' '}
                <strong>Compact Checkout with Instant Trust Summary</strong> (<code className="font-mono text-xs">variant_trust_bar</code>). Open{' '}
                <strong>FlagLens</strong> in the bottom-right corner to switch variants safely without polluting metrics, inspect real-time events, or view Bayesian credible intervals.
              </p>
            </div>

            <CheckoutPanel
              variant={activeVariant}
              isOverridden={lensSnapshot.hasActiveOverrides}
              freeExpressThreshold={freeExpressThreshold}
              cart={cart}
              onUpdateQuantity={handleUpdateQuantity}
              onCompleteOrder={handleCompleteOrder}
            />
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-6 py-6 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span>Kestrel Audio · Open-source demo storefront for @flaglens/devtools &amp; Flagsmith Experimentation</span>
          <span className="font-mono">Press Ctrl+Shift+F to toggle FlagLens Overlay</span>
        </div>
      </footer>

      {/* Drop-in FlagLens DevTools Overlay */}
      <FlagLensOverlay client={flagsmithClient} />
    </div>
  );
}
