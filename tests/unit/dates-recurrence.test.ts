import {
  addDays,
  combine,
  diffDays,
  endOfMonth,
  formatClock,
  formatDuration,
  isDateKey,
  isTimeOfDay,
  startOfWeek,
  weekdayOf,
} from '@/core/dates';
import { describeRecurrence, nextOccurrence, occurrencesBetween, occursOn } from '@/domain/tasks/recurrence';

describe('dates', () => {
  it('valida datas e horários', () => {
    expect(isDateKey('2026-02-28')).toBe(true);
    expect(isDateKey('2026-02-30')).toBe(false);
    expect(isDateKey('2026-2-1')).toBe(false);
    expect(isTimeOfDay('07:30')).toBe(true);
    expect(isTimeOfDay('24:00')).toBe(false);
  });

  it('opera dias no fuso local', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(diffDays('2026-12-01', '2026-12-08')).toBe(7);
    expect(weekdayOf('2026-12-01')).toBe(2); // terça
    expect(startOfWeek('2026-12-03', 1)).toBe('2026-11-30');
    expect(endOfMonth('2028-02-10')).toBe('2028-02-29');
    expect(combine('2026-12-01', '09:00').toISOString()).toBe('2026-12-01T12:00:00.000Z');
  });

  it('formata durações', () => {
    expect(formatDuration(3725)).toBe('1h 02min');
    expect(formatDuration(125)).toBe('2min');
    expect(formatClock(3725)).toBe('01:02:05');
    expect(formatClock(125)).toBe('02:05');
  });
});

describe('recorrência', () => {
  it('diária com intervalo', () => {
    const rule = { freq: 'daily' as const, interval: 2 };
    expect(occursOn(rule, '2026-12-01', '2026-12-03')).toBe(true);
    expect(occursOn(rule, '2026-12-01', '2026-12-02')).toBe(false);
    expect(nextOccurrence(rule, '2026-12-01', '2026-12-01')).toBe('2026-12-03');
  });

  it('semanal em dias específicos', () => {
    const rule = { freq: 'weekly' as const, interval: 1, byWeekday: [1, 3, 5] }; // seg, qua, sex
    expect(occurrencesBetween(rule, '2026-11-30', '2026-11-30', '2026-12-06')).toEqual([
      '2026-11-30',
      '2026-12-02',
      '2026-12-04',
    ]);
    expect(nextOccurrence(rule, '2026-11-30', '2026-12-04')).toBe('2026-12-07');
  });

  it('quinzenal respeita o intervalo de semanas', () => {
    const rule = { freq: 'weekly' as const, interval: 2, byWeekday: [2] };
    expect(nextOccurrence(rule, '2026-12-01', '2026-12-01')).toBe('2026-12-15');
  });

  it('mensal ajusta para meses mais curtos', () => {
    const rule = { freq: 'monthly' as const, interval: 1 };
    expect(nextOccurrence(rule, '2027-01-31', '2027-01-31')).toBe('2027-02-28');
    expect(nextOccurrence(rule, '2027-01-31', '2027-02-28')).toBe('2027-03-31');
  });

  it('respeita a data final', () => {
    const rule = { freq: 'daily' as const, interval: 1, until: '2026-12-02' };
    expect(nextOccurrence(rule, '2026-12-01', '2026-12-02')).toBeNull();
  });

  it('descreve a regra em português', () => {
    expect(describeRecurrence({ freq: 'weekly', interval: 1, byWeekday: [1, 3] })).toBe('Toda semana (seg, qua)');
    expect(describeRecurrence(null)).toBe('Não se repete');
  });
});
