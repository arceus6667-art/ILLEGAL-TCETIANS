import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, ChevronRight, FileCheck, FileText, Printer, Ruler } from 'lucide-react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../lib/firebase';
import { usePartner } from '../lib/partners';
import { useAuth } from '../context/AuthContext';
import {
  SEED_CATALOG_CONFIG,
  SEED_CATALOG_SERVICES,
  SEED_CATALOG_SUBJECTS,
} from '../data/catalogSeed';
import { fetchCatalogData } from '../lib/firestoreService';
import type {
  AcademicSlot,
  CatalogBatchConfig,
  CatalogService,
  CatalogSubject,
} from '../types/models';
import { AppShell } from '../components/AppShell';
import { formatCoins } from '../components/StatusLabels';

export function ServicesPage() {
  const [config, setConfig] = useState<CatalogBatchConfig>(SEED_CATALOG_CONFIG);
  const [subjects, setSubjects] = useState<CatalogSubject[]>(
    SEED_CATALOG_SUBJECTS,
  );
  const [services, setServices] = useState<CatalogService[]>(
    SEED_CATALOG_SERVICES,
  );
  const { user } = useAuth();
  const { partner } = usePartner(user?.uid);
  const [showCertificateForm, setShowCertificateForm] = useState(false);
  const [certificateDetails, setCertificateDetails] = useState('');
  const [certificateStatus, setCertificateStatus] = useState('');
  const [loading, setLoading] = useState(true);

  const [selectedSlot, setSelectedSlot] = useState<AcademicSlot>('physics');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('all');

  useEffect(() => {
    let active = true;
    fetchCatalogData(false)
      .then((bundle) => {
        if (!active) return;
        setConfig(bundle.config);
        setSubjects(bundle.subjects);
        setServices(bundle.services);

      })
      .catch(() => { /* The offline catalog remains visible. */ })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const slotSubjects = useMemo(
    () =>
      subjects.filter(
        (s) => s.active && s.slots.includes(selectedSlot),
      ),
    [subjects, selectedSlot],
  );

  // Reset subject filter if switched slot doesn't include current subject
  useEffect(() => {
    if (
      selectedSubjectId !== 'all' &&
      !slotSubjects.some((s) => s.subjectId === selectedSubjectId)
    ) {
      setSelectedSubjectId('all');
    }
  }, [slotSubjects, selectedSubjectId]);

  const visibleServices = useMemo(() => {
    const slotSubjectIds = new Set(slotSubjects.map((s) => s.subjectId));
    return services.filter((svc) => {
      if (!svc.available) return false;
      if (selectedSubjectId !== 'all') {
        return svc.applicableSubjectIds.includes(selectedSubjectId);
      }
      return svc.applicableSubjectIds.some((id) => slotSubjectIds.has(id));
    });
  }, [services, slotSubjects, selectedSubjectId]);

  async function submitCertificateRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCertificateStatus('Sending…');
    try {
      const result = await httpsCallable<{ details: string }, { requestId: string }>(functions, 'requestCertificationCompletion')({ details: certificateDetails });
      setCertificateDetails('');
      setCertificateStatus(`Request sent. Reference: ${result.data.requestId}`);
    } catch (error) {
      setCertificateStatus(error instanceof Error ? error.message : 'Could not send your request.');
    }
  }

  const icons = { journal: FileText, tutorial: BookOpen, drawing: Ruler, printing: Printer, support: FileText };
  const displayTitles: Record<string, string> = {
    'journal-support': 'Journal Completion',
    'maths-tutorial-pack': 'Mathematics Tutorials Completion',
    'egd-drawing-review': 'EGD Drawing Completion',
    'engineering-mechanics': 'Engineering Mechanics Completion',
  };

  return (
    <AppShell title="Services">
      {partner && (
        <nav className="login-toggle mb-5 max-w-sm" aria-label="Account mode">
          <Link className="grid min-h-11 place-items-center bg-[var(--app-accent)] text-white" to="/services" aria-current="page">Student</Link>
          <Link className="grid min-h-11 place-items-center" to="/partner">Partner</Link>
        </nav>
      )}
      <section className="space-y-4">
        <div className="grid grid-cols-2 gap-2 sm:max-w-lg">
          <label className="min-w-0">
            <span className="sr-only">Course year</span>
            <select className="catalog-input" defaultValue="first-year"><option value="first-year">First Year</option></select>
          </label>
          <label className="min-w-0">
            <span className="sr-only">Course slot</span>
            <select className="catalog-input" value={selectedSlot} onChange={(event) => setSelectedSlot(event.target.value as AcademicSlot)}>
              <option value="physics">Physics slot</option><option value="chemistry">Chemistry slot</option>
            </select>
          </label>
          <label className="col-span-2 min-w-0">
            <span className="sr-only">Subject</span>
            <select className="catalog-input" value={selectedSubjectId} onChange={(event) => setSelectedSubjectId(event.target.value)}>
              <option value="all">All subjects · {config.slotSemesterMapping[selectedSlot]}</option>
              {slotSubjects.map((subject) => <option key={subject.subjectId} value={subject.subjectId}>{subject.shortLabel}</option>)}
            </select>
          </label>
        </div>
        <div className="catalog-list">
          {loading && <p role="status" className="sr-only">Refreshing catalog…</p>}
          {visibleServices.map((service) => {
            const subject = selectedSubjectId === 'all' ? service.applicableSubjectIds.find((id) => slotSubjects.some((item) => item.subjectId === id)) : selectedSubjectId;
            const Icon = icons[service.category];
            return (
              <Link className="catalog-row" key={service.serviceId} to={`/checkout/${service.serviceId}?slot=${selectedSlot}&subject=${subject ?? ''}`}>
                <Icon size={23} aria-hidden="true" /><div className="grow"><h2 className="font-bold">{displayTitles[service.serviceId] || service.title}</h2><p className="text-sm text-[var(--app-ink-muted)]">{service.pricingMode === 'from' ? 'From ' : ''}{formatCoins(service.baseCoins)}</p></div><ChevronRight size={18} aria-hidden="true" />
              </Link>
            );
          })}
          <button className="catalog-row w-full text-left" type="button" aria-expanded={showCertificateForm} onClick={() => setShowCertificateForm(!showCertificateForm)}>
            <FileCheck size={23} aria-hidden="true" /><span className="grow font-bold">Certification Completion</span><ChevronRight size={18} aria-hidden="true" />
          </button>
          {showCertificateForm && (
            <form className="space-y-3 px-4 pb-4" onSubmit={(event) => void submitCertificateRequest(event)}>
              <label className="block text-sm font-semibold">Describe the certification work
                <textarea className="catalog-input mt-1 w-full" value={certificateDetails} minLength={10} maxLength={1000} required onChange={(event) => setCertificateDetails(event.target.value)} />
              </label>
              <button type="submit" className="primary-action" disabled={certificateStatus === 'Sending…'}>Request a quote</button>
              {certificateStatus && <p role="status" className="text-sm">{certificateStatus}</p>}
            </form>
          )}
        </div>
      </section>
    </AppShell>
  );
}
