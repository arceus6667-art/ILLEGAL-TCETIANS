import {
  Ban,
  CheckCircle2,
  Clock,
  FileInput,
  PackageCheck,
  ShieldCheck,
  Wrench,
  XCircle,
} from 'lucide-react';
import type {
  AccessRequestStatus,
  OrderStatus,
  StudentApprovalStatus,
  TopupIntentStatus,
} from '../types/models';

const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; colorClass: string; icon: typeof Clock }
> = {
  requested: {
    label: 'Requested',
    colorClass: 'text-indigo-700 dark:text-indigo-300',
    icon: Clock,
  },
  confirmed: {
    label: 'Confirmed',
    colorClass: 'text-blue-700 dark:text-blue-300',
    icon: ShieldCheck,
  },
  awaiting_paper: {
    label: 'Awaiting Paper',
    colorClass: 'text-amber-700 dark:text-amber-300',
    icon: FileInput,
  },
  in_progress: {
    label: 'In Progress',
    colorClass: 'text-indigo-700 dark:text-indigo-300',
    icon: Wrench,
  },
  ready: {
    label: 'Ready',
    colorClass: 'text-emerald-700 dark:text-emerald-400',
    icon: PackageCheck,
  },
  collected: {
    label: 'Collected',
    colorClass: 'text-[var(--app-ink-muted)]',
    icon: CheckCircle2,
  },
  rejected: {
    label: 'Rejected',
    colorClass: 'text-rose-700 dark:text-rose-400',
    icon: Ban,
  },
  cancelled: {
    label: 'Cancelled',
    colorClass: 'text-rose-700 dark:text-rose-400',
    icon: XCircle,
  },
};

export function OrderStatusLabel({ status }: { status: OrderStatus }) {
  const meta = ORDER_STATUS_META[status] ?? ORDER_STATUS_META.requested;
  const Icon = meta.icon;
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${meta.colorClass}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}

const TOPUP_STATUS_META: Record<
  TopupIntentStatus,
  { label: string; colorClass: string; icon: typeof Clock }
> = {
  created: {
    label: 'Created',
    colorClass: 'text-[var(--app-ink-muted)]',
    icon: Clock,
  },
  payment_opened: {
    label: 'Payment opened',
    colorClass: 'text-indigo-700 dark:text-indigo-300',
    icon: Clock,
  },
  pending_verification: {
    label: 'Pending verification',
    colorClass: 'text-amber-700 dark:text-amber-300',
    icon: Clock,
  },
  credited: {
    label: 'Credited',
    colorClass: 'text-emerald-700 dark:text-emerald-400',
    icon: CheckCircle2,
  },
  failed: {
    label: 'Failed',
    colorClass: 'text-rose-700 dark:text-rose-400',
    icon: XCircle,
  },
  cancelled: {
    label: 'Cancelled',
    colorClass: 'text-rose-700 dark:text-rose-400',
    icon: Ban,
  },
};

export function TopupStatusLabel({ status }: { status: TopupIntentStatus }) {
  const meta = TOPUP_STATUS_META[status] ?? TOPUP_STATUS_META.created;
  const Icon = meta.icon;
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap ${meta.colorClass}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}

export function AccessStatusLabel({ status }: { status: AccessRequestStatus }) {
  if (status === 'approved') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Approved</span>
      </span>
    );
  }
  if (status === 'rejected') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400 whitespace-nowrap">
        <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Rejected</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 whitespace-nowrap">
      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
      <span>Pending review</span>
    </span>
  );
}

export function ApprovalStatusLabel({
  status,
}: {
  status: StudentApprovalStatus;
}) {
  if (status === 'approved') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Approved</span>
      </span>
    );
  }
  if (status === 'suspended') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400 whitespace-nowrap">
        <Ban className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Suspended</span>
      </span>
    );
  }
  if (status === 'rejected') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300 whitespace-nowrap">
        <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Rejected</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 whitespace-nowrap">
      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
      <span>Pending</span>
    </span>
  );
}

export function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

export function formatCoins(amount: number): string {
  return `${amount.toLocaleString('en-IN')} Smash ${amount === 1 ? 'Coin' : 'Coins'}`;
}

export function formatShortDate(ms: number): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(ms));
}
