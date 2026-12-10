import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { useEffect, useState } from 'react';
import { db, functions } from './firebase';

export interface Partner {
  partnerId: string;
  email: string;
}

export interface PartnerJob {
  orderId: string;
  serviceTitle: string;
  subject: string;
  status: 'assigned' | 'submitted' | 'earned' | 'cancelled';
  sharePaise: number;
}

export function usePartner(uid?: string) {
  const [partner, setPartner] = useState<Partner | null>(null);
  const [loading, setLoading] = useState(Boolean(uid));
  const [error, setError] = useState(false);
  useEffect(() => {
    setPartner(null);
    setError(false);
    setLoading(Boolean(uid));
    if (!uid) return;

    return onSnapshot(doc(db, 'partners', uid), (result) => {
      setPartner(result.exists() ? result.data() as Partner : null);
      setLoading(false);
    }, () => {
      setError(true);
      setLoading(false);
    });
  }, [uid]);
  return { partner, loading, error };
}

export function watchPartnerJobs(uid: string, onJobs: (jobs: PartnerJob[]) => void, onError: () => void) {
  return onSnapshot(query(collection(db, 'partnerJobs'), where('partnerUid', '==', uid)), (snapshot) => {
    onJobs(snapshot.docs.map((job) => job.data() as PartnerJob));
  }, onError);
}

export const enrollPartner = httpsCallable<void, { partnerId: string }>(functions, 'enrollPartner');
export const getPartnerInvite = httpsCallable<void, { invite: string | null }>(functions, 'getPartnerInvite');
export const submitPartnerJob = httpsCallable<{ orderId: string }, { ok: boolean }>(functions, 'submitPartnerJob');
export const assignPartnerJob = httpsCallable<{ orderId: string; partnerUid: string }, { ok: boolean }>(functions, 'assignPartnerJob');
