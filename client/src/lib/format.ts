export function formatINR(value: number | string | null | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return '₹0.00';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getStatusVariant(status: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  switch (status?.toUpperCase()) {
    case 'SUCCESSFUL':
    case 'COMPLETED':
    case 'RECEIVED':
      return 'success';
    case 'PENDING':
    case 'PENDING_PAYMENT':
    case 'INITIATED':
    case 'PARTIAL':
    case 'ORDERED':
    case 'MANUAL_REVIEW':
      return 'warning';
    case 'FAILED':
    case 'CANCELLED':
    case 'REFUNDED':
    case 'ERROR':
      return 'danger';
    case 'INFO':
      return 'info';
    default:
      return 'neutral';
  }
}

export function humanize(str: string): string {
  return (str || '')
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function generateIdempotencyKey(prefix = 'pos'): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${rand}`;
}
