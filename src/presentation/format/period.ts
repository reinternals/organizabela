import { formatShortDate, monthName, parseDateKey } from '@/core/dates';
import type { ReportPeriod } from '@/domain/reports/reports';

/** Rótulo do período de um relatório ("01/12", "30/11 – 06/12", "dezembro de 2026"). */
export function periodLabel(period: ReportPeriod, from: string, to: string): string {
  if (period === 'day') return formatShortDate(from);
  if (period === 'month') {
    const d = parseDateKey(from);
    return `${monthName(d.getMonth())} de ${d.getFullYear()}`;
  }
  return `${formatShortDate(from)} – ${formatShortDate(to)}`;
}
