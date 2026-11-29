import React, { useState } from 'react';
import { CheckCircle2, Minus, Plus, ShieldCheck, Truck, RotateCcw, Lock } from 'lucide-react';
import type { StoreProduct } from '../catalog';
import type { CheckoutVariant } from '../flagsmithClient';

export interface CartItem {
  product: StoreProduct;
  quantity: number;
}

export interface CheckoutPanelProps {
  variant: CheckoutVariant;
  isOverridden: boolean;
  freeExpressThreshold: number;
  cart: CartItem[];
  onUpdateQuantity: (productId: string, delta: number) => void;
  onCompleteOrder: (params: { orderId: string; totalUsd: number; email: string; fullName: string }) => void;
}

interface CompletedOrder {
  orderId: string;
  totalUsd: number;
  email: string;
  fullName: string;
  variant: CheckoutVariant;
  eventsMuted: boolean;
}

export function CheckoutPanel({
  variant,
  isOverridden,
  freeExpressThreshold,
  cart,
  onUpdateQuantity,
  onCompleteOrder,
}: CheckoutPanelProps) {
  const [fullName, setFullName] = useState('Maya Lin');
  const [email, setEmail] = useState('maya.lin@studio-example.com');
  const [address, setAddress] = useState('418 Mercer St, Suite 4B, Seattle, WA 98109');
  const [formError, setFormError] = useState<string | null>(null);
  const [completedOrder, setCompletedOrder] = useState<CompletedOrder | null>(null);

  const subtotal = cart.reduce((sum, item) => sum + item.product.price * item.quantity, 0);
  const shippingCost = subtotal === 0 || subtotal >= freeExpressThreshold ? 0 : 18;
  const totalUsd = subtotal + shippingCost;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) {
      setFormError('Add at least one studio item to your bag before checking out.');
      return;
    }
    if (!fullName.trim()) {
      setFormError('Please enter your full name.');
      return;
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setFormError('Please enter a valid email address for your order receipt.');
      return;
    }
    if (!address.trim()) {
      setFormError('Please enter a shipping address.');
      return;
    }

    setFormError(null);
    const orderId = `KA-${Math.floor(1000 + Math.random() * 9000)}`;
    onCompleteOrder({
      orderId,
      totalUsd,
      email: email.trim(),
      fullName: fullName.trim(),
    });
    setCompletedOrder({
      orderId,
      totalUsd,
      email: email.trim(),
      fullName: fullName.trim(),
      variant,
      eventsMuted: isOverridden,
    });
  };

  if (completedOrder) {
    return (
      <div
        data-testid="order-confirmation"
        className="bg-white border border-slate-200 rounded-xl p-8 max-w-2xl mx-auto space-y-6"
      >
        <div className="flex items-start gap-4">
          <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <h3 className="text-xl font-semibold text-slate-900">
              Order #{completedOrder.orderId} Confirmed — Preparing Shipment
            </h3>
            <p className="text-sm text-slate-600">
              Receipt sent to <span className="font-medium text-slate-900">{completedOrder.email}</span> for{' '}
              <span className="font-mono tabular-nums font-medium text-slate-900">
                ${completedOrder.totalUsd.toFixed(2)}
              </span>
              .
            </p>
          </div>
        </div>

        <div className="border-t border-slate-100 pt-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
          <div className="font-mono space-x-2">
            <span>variant: {completedOrder.variant}</span>
            <span aria-hidden="true">·</span>
            <span>metric: checkout_completed</span>
            <span aria-hidden="true">·</span>
            <span className={completedOrder.eventsMuted ? 'text-amber-700 font-semibold' : 'text-emerald-700 font-semibold'}>
              {completedOrder.eventsMuted ? 'muted by local override' : 'conversion logged'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setCompletedOrder(null)}
            className="px-4 py-2 rounded-lg text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Start New Test Order
          </button>
        </div>
      </div>
    );
  }

  const BagItemList = (
    <div className="space-y-4">
      <div className="flex items-baseline justify-between">
        <h3 className="text-sm font-semibold text-slate-900">Order Bag</h3>
        <span className="text-xs font-mono tabular-nums text-slate-500">
          {cart.reduce((sum, item) => sum + item.quantity, 0)} item(s)
        </span>
      </div>

      {cart.length === 0 ? (
        <p className="text-sm text-slate-500 py-6 border-y border-slate-200">
          Your bag is empty. Add any Kestrel Audio instrument above to test checkout.
        </p>
      ) : (
        <ul className="divide-y divide-slate-200 border-y border-slate-200">
          {cart.map(({ product, quantity }) => (
            <li key={product.id} className="py-3.5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src={product.imageUrl}
                  alt={product.imageAlt}
                  referrerPolicy="no-referrer"
                  className="w-14 h-11 rounded-md object-cover bg-slate-100 shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 truncate">{product.name}</p>
                  <p className="text-xs font-mono tabular-nums text-slate-500">
                    ${product.price.toFixed(0)} each
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  aria-label={`Decrease quantity for ${product.name}`}
                  onClick={() => onUpdateQuantity(product.id, -1)}
                  className="w-7 h-7 flex items-center justify-center rounded border border-slate-200 text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-6 text-center text-xs font-mono tabular-nums font-medium text-slate-900">
                  {quantity}
                </span>
                <button
                  type="button"
                  aria-label={`Increase quantity for ${product.name}`}
                  onClick={() => onUpdateQuantity(product.id, 1)}
                  className="w-7 h-7 flex items-center justify-center rounded border border-slate-200 text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <dl className="space-y-2 text-sm">
        <div className="flex justify-between text-slate-600">
          <dt>Subtotal</dt>
          <dd className="font-mono tabular-nums text-slate-900">${subtotal.toFixed(2)}</dd>
        </div>
        <div className="flex justify-between text-slate-600">
          <dt>
            Insured Express Shipping{' '}
            <span className="text-xs text-slate-500">
              (Free over ${freeExpressThreshold})
            </span>
          </dt>
          <dd className="font-mono tabular-nums text-slate-900">
            {shippingCost === 0 ? 'Complimentary' : `$${shippingCost.toFixed(2)}`}
          </dd>
        </div>
        <div className="flex justify-between text-base font-semibold text-slate-900 pt-2 border-t border-slate-200">
          <dt>Total</dt>
          <dd className="font-mono tabular-nums">${totalUsd.toFixed(2)}</dd>
        </div>
      </dl>
    </div>
  );

  const ShippingFields = (
    <div className="space-y-4">
      <h3 className="text-sm font-semibold text-slate-900">Shipping & Receipt Details</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label htmlFor="checkout-name" className="block text-xs font-medium text-slate-700">
            Full Name
          </label>
          <input
            id="checkout-name"
            type="text"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="checkout-email" className="block text-xs font-medium text-slate-700">
            Email Address
          </label>
          <input
            id="checkout-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="checkout-address" className="block text-xs font-medium text-slate-700">
          Studio / Delivery Address
        </label>
        <input
          id="checkout-address"
          type="text"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          required
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
        />
      </div>

      {formError && (
        <p role="alert" className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-3 py-2">
          {formError}
        </p>
      )}
    </div>
  );

  // VARIANT: Compact Checkout with Instant Trust Summary
  if (variant === 'variant_trust_bar') {
    return (
      <form
        onSubmit={handleSubmit}
        noValidate
        data-testid="checkout-variant-trust-bar"
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Compact Checkout with Instant Trust Summary
            </h2>
            <p className="text-xs text-slate-500 font-mono">
              checkout_cta_layout = variant_trust_bar
              {isOverridden ? ' · Local Override Active' : ''}
            </p>
          </div>
          <span className="text-xs text-slate-600 font-medium">
            2-Year Studio Warranty · 30-Day Audition
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          <div className="lg:col-span-7 p-6 space-y-6">
            {ShippingFields}
            {BagItemList}
          </div>

          <div className="lg:col-span-5 p-6 bg-slate-50/50 flex flex-col justify-between gap-6">
            <div className="space-y-5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Instant Trust Summary</h3>
                <p className="text-xs text-slate-600 mt-1">
                  Every Kestrel unit is individually bench-measured and serialized before dispatch.
                </p>
              </div>

              <ul className="space-y-3.5 text-sm text-slate-700">
                <li className="flex items-start gap-3">
                  <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="font-medium text-slate-900">2-Year Calibration Warranty</p>
                    <p className="text-xs text-slate-500">Direct bench replacement with zero restocking fee.</p>
                  </div>
                </li>
                <li className="flex items-start gap-3">
                  <RotateCcw className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="font-medium text-slate-900">30-Day Studio Audition</p>
                    <p className="text-xs text-slate-500">Prepaid return label included inside every flight case.</p>
                  </div>
                </li>
                <li className="flex items-start gap-3">
                  <Truck className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="font-medium text-slate-900">Insured 48-Hour Dispatch</p>
                    <p className="text-xs text-slate-500">Complimentary express courier on orders over ${freeExpressThreshold}.</p>
                  </div>
                </li>
              </ul>
            </div>

            <div className="space-y-3 pt-4 border-t border-slate-200">
              <div className="flex items-baseline justify-between">
                <span className="text-xs text-slate-500">Due Today</span>
                <span className="text-xl font-semibold font-mono tabular-nums text-slate-900">
                  ${totalUsd.toFixed(2)}
                </span>
              </div>
              <button
                type="submit"
                className="w-full py-3 px-5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
              >
                Complete Order · ${totalUsd.toFixed(2)}
              </button>
              <p className="flex items-center justify-center gap-1.5 text-xs text-slate-500">
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                Logs occurrence metric <code className="font-mono text-slate-700">checkout_completed</code>
              </p>
            </div>
          </div>
        </div>
      </form>
    );
  }

  // CONTROL: Standard Single-Column Checkout
  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      data-testid="checkout-control"
      className="bg-white border border-slate-200 rounded-xl max-w-2xl mx-auto overflow-hidden"
    >
      <div className="px-6 py-4 border-b border-slate-200 bg-slate-50/70">
        <h2 className="text-lg font-semibold text-slate-900">Standard Single-Column Checkout</h2>
        <p className="text-xs text-slate-500 font-mono">
          checkout_cta_layout = control
          {isOverridden ? ' · Local Override Active' : ''}
        </p>
      </div>

      <div className="p-6 space-y-6">
        {BagItemList}
        <div className="border-t border-slate-200 pt-6">{ShippingFields}</div>
        <div className="pt-2 space-y-2.5">
          <button
            type="submit"
            className="w-full py-3 px-5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            Complete Order · ${totalUsd.toFixed(2)}
          </button>
          <p className="text-center text-xs text-slate-500">
            Submitting tracks occurrence metric <code className="font-mono text-slate-700">checkout_completed</code> via Flagsmith SDK.
          </p>
        </div>
      </div>
    </form>
  );
}
