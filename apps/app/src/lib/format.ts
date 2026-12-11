export function formatMoney(paisa: number | null | undefined): string {
  const bdt = Number(paisa || 0) / 100;
  return `BDT ${bdt.toLocaleString('en-US', {
    minimumFractionDigits: bdt % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-10T..." or "2026-12-10" -> "10 Dec 2026" (Asia/Dhaka calendar day). */
export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return '—';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number);
    return `${d} ${MONTHS[m - 1]} ${y}`;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const dhaka = new Date(date.getTime() + 6 * 60 * 60 * 1000);
  return `${dhaka.getUTCDate()} ${MONTHS[dhaka.getUTCMonth()]} ${dhaka.getUTCFullYear()}`;
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const dhaka = new Date(date.getTime() + 6 * 60 * 60 * 1000);
  const hh = String(dhaka.getUTCHours()).padStart(2, '0');
  const mm = String(dhaka.getUTCMinutes()).padStart(2, '0');
  return `${formatDate(value)}, ${hh}:${mm}`;
}

/** "2026-12" -> "Dec 2026" */
export function formatPeriod(period: string | null | undefined): string {
  if (!period || !/^\d{4}-\d{2}$/.test(period)) return period || '—';
  const [y, m] = period.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

export function todayIso(): string {
  const dhaka = new Date(Date.now() + 6 * 60 * 60 * 1000);
  return dhaka.toISOString().slice(0, 10);
}

export function shiftPeriod(period: string, delta: number): string {
  const [y, m] = period.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function humanize(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .toLowerCase()
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(value).getTime());
}

/** Parses a BDT amount typed by a person ("15,000" or "15000.50"). Returns NaN when invalid. */
export function parseBdt(value: string): number {
  const cleaned = value.replace(/,/g, '').trim();
  if (!cleaned) return NaN;
  return Number(cleaned);
}

/** Server plan summaries read "APPROVED · 2 inst. · BDT 10,000"; show them as "Approved · 2 installments · ৳10,000". */
export function formatPlanSummary(summary: string): string {
  return summary
    .split(' · ')
    .map((part) =>
      /^[A-Z_]+$/.test(part)
        ? humanize(part)
        : part.replace(/^(\d+) inst\.$/, (_m, n) => `${n} installment${n === '1' ? '' : 's'}`).replace(/BDT\s?/g, '৳'),
    )
    .join(' · ');
}
