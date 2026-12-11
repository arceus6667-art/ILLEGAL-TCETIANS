import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { launchCashfreeHostedCheckout } from '../lib/cashfreeClient';

type PaymentResult = {
  status?: 'pending' | 'unpaid' | 'credited';
  mode: 'sandbox' | 'production';
  paymentSessionId?: string;
};

async function callPayment(client: SupabaseClient, body: Record<string, unknown>): Promise<PaymentResult> {
  const { data, error } = await client.functions.invoke<PaymentResult>('cashfree-wallet', { body });
  if (error) {
    const payload = error.context instanceof Response ? await error.context.json().catch(() => null) : null;
    throw Error(typeof payload?.error === 'string' ? payload.error : 'Could not connect to the Cashfree payment service.');
  }
  if (!data) throw Error('The payment service did not return a result.');
  return data;
}

export function SupabaseWallet({ client, balance, refresh }: { client: SupabaseClient; balance: number; refresh: () => Promise<void> }) {
  const [amount, setAmount] = useState(200);
  const [phone, setPhone] = useState('');
  const [pendingId, setPendingId] = useState(() => new URLSearchParams(location.search).get('cashfree_intent') || '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const triedReturn = useRef(false);
  const retry = useRef<{ id: string; amount: number; phone: string } | null>(null);

  async function handle(action: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    try { await action(); } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not complete the request.');
    } finally { setBusy(false); }
  }

  async function reflect(result: PaymentResult) {
    if (result.status === 'credited') {
      await refresh();
      setMessage(result.mode === 'sandbox' ? 'Sandbox payment verified. Your spendable balance is unchanged.' : 'Payment verified. Your Smash Coins balance has been updated.');
      retry.current = null;
      setPendingId('');
      const current = new URL(location.href);
      current.searchParams.delete('cashfree_intent');
      window.history.replaceState(window.history.state, '', current);
    } else {
      setMessage(result.status === 'unpaid' ? 'This checkout closed without a verified payment.' : 'Payment is awaiting confirmation. You can check again here.');
    }
  }

  const recheck = () => void handle(async () => reflect(await callPayment(client, { action: 'status', intentId: pendingId })));
  useEffect(() => {
    if (!pendingId || triedReturn.current) return;
    triedReturn.current = true;
    recheck();
  }, []); // Only check a Cashfree return automatically once. Later checks are explicit.

  function pay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void handle(async () => {
      if (!retry.current || retry.current.amount !== amount || retry.current.phone !== phone) {
        retry.current = { id: crypto.randomUUID(), amount, phone };
      }
      const intentId = retry.current.id;
      const result = await callPayment(client, { action: 'create', intentId, amount, phone });
      setPendingId(intentId);
      if (result.status === 'credited') return reflect(result);
      if (!result.paymentSessionId) throw Error('Cashfree checkout is unavailable.');
      const checkout = await launchCashfreeHostedCheckout({ paymentSessionId: result.paymentSessionId, environment: result.mode });
      if (checkout.outcome === 'error') throw Error(checkout.message || 'Could not open Cashfree checkout.');
      if (checkout.outcome === 'closed') setMessage('Check your payment status after completing checkout.');
    });
  }

  return <section className="portal-card space-y-4">
    <p className="text-xl font-bold">{balance} Smash Coins</p>
    <p>₹1 = 1 Smash Coin</p>
    <form className="space-y-4" onSubmit={pay}>
      <div className="grid grid-cols-3 gap-2">
        {[100, 200, 500].map((value) => <button key={value} type="button" className="portal-link justify-center" aria-pressed={amount === value} onClick={() => setAmount(value)}>₹{value}</button>)}
      </div>
      <label className="block">Top-up amount (₹)<input type="number" className="catalog-input" min={10} max={5000} step={1} value={amount || ''} onChange={(event) => setAmount(Number(event.target.value))} required /></label>
      <label className="block">Mobile number for Cashfree<input type="tel" className="catalog-input" autoComplete="tel-national" pattern="[6-9][0-9]{9}" value={phone} onChange={(event) => setPhone(event.target.value)} required /></label>
      <button className="primary-action w-full" disabled={busy}>Top up with Cashfree</button>
    </form>
    {pendingId && <button type="button" className="portal-link" disabled={busy} onClick={recheck}>Check payment status</button>}
    {message && <p role="status" className="text-sm">{message}</p>}
  </section>;
}
