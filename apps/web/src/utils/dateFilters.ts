export type PeriodPreset = 'ALL' | 'LAST_7' | 'LAST_30' | 'THIS_MONTH' | 'THIS_YEAR' | 'CUSTOM';
export type StatusFilterValue = 'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED';

export interface RegularizationFilterState {
  staffId: string; // 'ALL' or userId
  period: PeriodPreset;
  customFrom: string;
  customTo: string;
  status: StatusFilterValue;
}

export const DEFAULT_REGULARIZATION_FILTERS: RegularizationFilterState = {
  staffId: 'ALL',
  period: 'ALL',
  customFrom: '',
  customTo: '',
  status: 'ALL',
};

export function getTodayIstYmd(now: Date = new Date()): string {
  return new Date(now.getTime() + 330 * 60000).toISOString().slice(0, 10);
}

function shiftYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function computePeriodBounds(
  period: PeriodPreset,
  customFrom: string,
  customTo: string,
  todayYmd: string = getTodayIstYmd()
): { from: string; to: string; error?: string } {
  if (period === 'ALL') {
    return { from: '', to: '' };
  }
  if (period === 'LAST_7') {
    return { from: shiftYmd(todayYmd, -6), to: todayYmd };
  }
  if (period === 'LAST_30') {
    return { from: shiftYmd(todayYmd, -29), to: todayYmd };
  }
  if (period === 'THIS_MONTH') {
    const [y, m] = todayYmd.split('-').map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return {
      from: `${y}-${String(m).padStart(2, '0')}-01`,
      to: `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`,
    };
  }
  if (period === 'THIS_YEAR') {
    const y = todayYmd.slice(0, 4);
    return { from: `${y}-01-01`, to: `${y}-12-31` };
  }
  // CUSTOM
  const from = (customFrom || '').trim();
  const to = (customTo || '').trim();
  if (from && to && from > to) {
    return { from, to, error: 'From date cannot be after To date.' };
  }
  return { from, to };
}

export function filterRegularizationItems<
  T extends { userId?: string; staffName?: string; requesterName?: string; date?: string; targetDate?: string; status: string }
>(
  items: T[],
  filters: RegularizationFilterState,
  todayYmd: string = getTodayIstYmd()
): { filtered: T[]; rangeError?: string } {
  const bounds = computePeriodBounds(filters.period, filters.customFrom, filters.customTo, todayYmd);
  if (bounds.error) {
    return { filtered: [], rangeError: bounds.error };
  }

  const filtered = items.filter((item) => {
    if (filters.staffId !== 'ALL') {
      const matchesId = item.userId ? item.userId === filters.staffId : false;
      const itemName = item.staffName || item.requesterName || '';
      const matchesName = itemName === filters.staffId;
      if (!matchesId && !matchesName) return false;
    }

    if (filters.status !== 'ALL' && item.status !== filters.status) {
      return false;
    }

    const itemDate = (item.date || item.targetDate || '').slice(0, 10);
    if (bounds.from && itemDate < bounds.from) return false;
    if (bounds.to && itemDate > bounds.to) return false;

    return true;
  });

  return { filtered };
}
