import { collection, onSnapshot, query, orderBy, limit } from 'firebase/firestore';
import { useEffect, useState, type FormEvent } from 'react';
import type { OrderRecord } from '../types/models';
import { db } from '../lib/firebase';
import { assignPartnerJob } from '../lib/partners';

interface AdminPartner { uid: string; partnerId: string; email: string }
interface CertificationRequest { id: string; email: string; details: string }

export function AdminPartnerOperations({ orders }: { orders: OrderRecord[] }) {
  const [partners, setPartners] = useState<AdminPartner[]>([]);
  const [certifications, setCertifications] = useState<CertificationRequest[]>([]);
  const [orderId, setOrder] = useState('');
  const [partnerUid, setPartner] = useState('');
  const [status, setStatus] = useState('');
  useEffect(() => {
    const partnersWatch = onSnapshot(collection(db, 'partners'), (snapshot) => {
      setPartners(snapshot.docs.map((record) => ({ uid: record.id, partnerId: String(record.get('partnerId')), email: String(record.get('email')) })));
    }, () => setStatus('Partner records could not be loaded.'));
    const certificationWatch = onSnapshot(query(collection(db, 'certificationRequests'), orderBy('createdAt', 'desc'), limit(30)), (snapshot) => {
      setCertifications(snapshot.docs.map((record) => ({ id: record.id, email: String(record.get('email')), details: String(record.get('details')) })));
    }, () => setStatus('Certification requests could not be loaded.'));
    return () => { partnersWatch(); certificationWatch(); };
  }, []);

  async function assign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus('Assigning…');
    try {
      await assignPartnerJob({ orderId, partnerUid });
      setStatus('Partner assigned.');
      setOrder('');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'The order could not be assigned.');
    }
  }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <form className="portal-card space-y-3" onSubmit={(event) => void assign(event)}>
        <h2 className="font-bold">Assign a partner</h2>
        <label className="block text-sm">Order
          <select className="catalog-input mt-1" required value={orderId} onChange={(event) => setOrder(event.target.value)}>
            <option value="">Choose a confirmed order</option>
            {orders.filter((order) => ['confirmed', 'awaiting_paper', 'in_progress'].includes(order.status)).map((order) =>
              <option key={order.orderId} value={order.orderId}>{order.orderId} · {order.snapshot.serviceTitle}</option>)}
          </select>
        </label>
        <label className="block text-sm">Partner
          <select className="catalog-input mt-1" required value={partnerUid} onChange={(event) => setPartner(event.target.value)}>
            <option value="">Choose a partner</option>
            {partners.map((partner) => <option key={partner.uid} value={partner.uid}>{partner.partnerId} · {partner.email}</option>)}
          </select>
        </label>
        <button type="submit" className="primary-action" disabled={status === 'Assigning…'}>Assign job</button>
        {status && <p role="status" className="text-sm">{status}</p>}
      </form>
      <section className="portal-card space-y-3">
        <h2 className="font-bold">Certification requests</h2>
        {!certifications.length && <p className="text-sm">No certification requests yet.</p>}
        {certifications.map((request) => <article key={request.id} className="border-t pt-2 text-sm break-words"><strong>{request.email}</strong><p>{request.details}</p></article>)}
      </section>
    </div>
  );
}
