import { BriefcaseBusiness, Copy, IdCard, MessageCircle, TrendingUp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { useAuth } from '../context/AuthContext';
import { enrollPartner, getPartnerInvite, submitPartnerJob, usePartner, watchPartnerJobs, type PartnerJob } from '../lib/partners';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

export function PartnerPage() {
  const { user } = useAuth();
  const { partner, loading, error } = usePartner(user?.uid);
  const [invite, setInvite] = useState<string | null>(null);
  const [jobs, setJobs] = useState<PartnerJob[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!partner || !user) return;
    let alive = true;
    void getPartnerInvite().then(({ data }) => {
      if (alive) setInvite(data.invite);
    }).catch(() => {
      if (alive) setMessage('The WhatsApp invite could not be loaded.');
    });
    const unsubscribe = watchPartnerJobs(user.uid, setJobs, () => setMessage('Assigned jobs could not be loaded.'));
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [partner?.partnerId, user?.uid]);

  async function perform(operation: () => Promise<unknown>, success: string) {
    setBusy(true);
    setMessage('');
    try {
      await operation();
      setMessage(success);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (loading || error) return <AppShell title="Partner"><p role="status">{loading ? 'Loading partner access…' : 'Partner access is temporarily unavailable.'}</p></AppShell>;

  if (!partner) {
    return (
      <AppShell title="Join as a Partner">
        <section className="portal-card mx-auto max-w-lg">
          <BriefcaseBusiness className="mx-auto my-4" size={38} aria-hidden="true" />
          {[
            { icon: TrendingUp, title: 'Earnings', detail: 'You earn 60% of each completed job’s service price.' },
            { icon: IdCard, title: 'Partner ID', detail: 'A unique ID is assigned when you join.' },
            { icon: MessageCircle, title: 'WhatsApp group', detail: 'Open the invitation from your Partner page.' },
          ].map(({ icon: Icon, title, detail }) => (
            <div className="portal-line" key={title}><Icon size={22} aria-hidden="true" /><div><h2 className="font-semibold">{title}</h2><p className="text-sm text-[var(--app-ink-muted)]">{detail}</p></div></div>
          ))}
          <button type="button" className="primary-action mt-5 w-full" disabled={busy} onClick={() => void perform(enrollPartner, 'Your partner account is ready.')}>Join as a Partner</button>
          <Link to="/services" className="mt-3 block py-2 text-center text-sm underline">Back to Student mode</Link>
          {message && <p role="status" className="mt-3 text-sm">{message}</p>}
        </section>
      </AppShell>
    );
  }

  const earnedPaise = jobs.filter((job) => job.status === 'earned').reduce((total, job) => total + job.sharePaise, 0);
  return (
    <AppShell title="Partner dashboard">
      <section className="portal-card mx-auto max-w-xl space-y-4">
        <nav className="login-toggle" aria-label="Account mode">
          <Link className="grid min-h-11 place-items-center" to="/services">Student</Link>
          <Link className="grid min-h-11 place-items-center bg-[var(--app-accent)] text-white" to="/partner" aria-current="page">Partner</Link>
        </nav>
        <div className="portal-line justify-between">
          <div><h2 className="text-sm font-semibold">Partner ID</h2><p className="font-mono text-sm">{partner.partnerId}</p></div>
          <button type="button" className="min-h-11 min-w-11 grid place-items-center" aria-label="Copy partner ID" onClick={() => void perform(() => navigator.clipboard.writeText(partner.partnerId), 'Partner ID copied.')}><Copy size={18} /></button>
        </div>
        <div>
          <h2 className="font-semibold">Your share</h2>
          <p className="text-3xl font-bold text-[var(--app-accent)]">60%</p>
          <p className="text-sm">Of each completed job’s service price</p>
          <p className="mt-2 text-sm">Earned {currency.format(earnedPaise / 100)}</p>
        </div>
        {invite ? <a className="portal-link" href={invite} target="_blank" rel="noopener noreferrer"><MessageCircle size={20} /> Join WhatsApp group</a> :
          <p className="portal-link"><MessageCircle size={20} /> WhatsApp invite is awaiting setup</p>}
        <div>
          <h2 className="font-semibold">Assigned jobs</h2>
          {jobs.length === 0 ? <p className="mt-2 text-sm">No jobs assigned yet.</p> : jobs.map((job) => (
            <article key={job.orderId} className="portal-line justify-between flex-wrap">
              <div><h3 className="font-semibold">{job.serviceTitle}</h3><p className="text-sm">{job.subject} · {job.status} · {currency.format(job.sharePaise / 100)}</p></div>
              {job.status === 'assigned' && <button type="button" className="primary-action" disabled={busy} onClick={() => void perform(() => submitPartnerJob({ orderId: job.orderId }), 'Job submitted for handoff.')}>Submit for handoff</button>}
            </article>
          ))}
        </div>
        {message && <p role="status" className="text-sm">{message}</p>}
      </section>
    </AppShell>
  );
}
