import type { StaffTargetItem } from '../pages/Targets/StaffTargets';
import { addDaysYmd, getTodayIstYmd, toIstYmd } from './dateFormat';

export type TargetDatePreset = 'ALL' | 'OVERDUE' | 'TODAY' | 'THIS_WEEK' | 'THIS_MONTH' | 'CUSTOM';
export type TargetSortOrder = 'DUE_ASC' | 'DUE_DESC';
export type TargetSectionKey = 'OVERDUE' | 'TODAY' | 'UPCOMING' | 'COMPLETED';

export interface TargetFilterState {
  datePreset: TargetDatePreset;
  customFrom: string;
  customTo: string;
  staffId: string;
  projectId: string;
  sortOrder: TargetSortOrder;
}

export const DEFAULT_TARGET_FILTERS: TargetFilterState = {
  datePreset: 'ALL',
  customFrom: '',
  customTo: '',
  staffId: 'ALL',
  projectId: 'ALL',
  sortOrder: 'DUE_ASC',
};

export interface TargetSectionGroup {
  key: TargetSectionKey;
  label: string;
  accentColor: string;
  badgeBg: string;
  badgeText: string;
  items: StaffTargetItem[];
}

export interface TargetFilterResult {
  filtered: StaffTargetItem[];
  sections: TargetSectionGroup[];
  rangeError: string | null;
  counts: {
    total: number;
    overdue: number;
    today: number;
    upcoming: number;
    completed: number;
  };
}

function getMonthEndYmd(todayYmd: string): string {
  const [y, m] = todayYmd.split('-').map(Number);
  if (!y || !m) return todayYmd;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

export function isTargetFilterActive(filters: TargetFilterState): boolean {
  return (
    filters.datePreset !== 'ALL' ||
    Boolean(filters.customFrom) ||
    Boolean(filters.customTo) ||
    filters.staffId !== 'ALL' ||
    filters.projectId !== 'ALL' ||
    filters.sortOrder !== 'DUE_ASC'
  );
}

export function filterAndGroupTargets(
  targets: StaffTargetItem[],
  filters: TargetFilterState,
  searchQuery: string = '',
  todayYmd: string = getTodayIstYmd()
): TargetFilterResult {
  if (
    filters.datePreset === 'CUSTOM' &&
    filters.customFrom &&
    filters.customTo &&
    filters.customFrom > filters.customTo
  ) {
    return {
      filtered: [],
      sections: [],
      rangeError: 'From date cannot be after To date.',
      counts: { total: 0, overdue: 0, today: 0, upcoming: 0, completed: 0 },
    };
  }

  const q = searchQuery.trim().toLowerCase();
  const weekEnd = addDaysYmd(todayYmd, 6);
  const monthStart = `${todayYmd.slice(0, 7)}-01`;
  const monthEnd = getMonthEndYmd(todayYmd);

  const filtered = targets.filter((tgt) => {
    if (filters.staffId !== 'ALL') {
      const hasStaff = (tgt.assignedStaff || []).some((s) => s.id === filters.staffId);
      if (!hasStaff) return false;
    }

    if (filters.projectId !== 'ALL') {
      const hasProj = (tgt.assignedProjects || []).some((p) => p.id === filters.projectId);
      if (!hasProj) return false;
    }

    if (q) {
      const matchesText =
        tgt.title.toLowerCase().includes(q) ||
        (tgt.description || '').toLowerCase().includes(q) ||
        (tgt.submissionNotes || '').toLowerCase().includes(q) ||
        (tgt.assignedProjects || []).some(
          (p) => p.projectCode.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)
        ) ||
        (tgt.assignedStaff || []).some((s) => s.fullName.toLowerCase().includes(q));
      if (!matchesText) return false;
    }

    const dueYmd = toIstYmd(tgt.dueDate);
    switch (filters.datePreset) {
      case 'OVERDUE':
        return tgt.status === 'OVERDUE' || (tgt.status !== 'COMPLETED' && Boolean(dueYmd) && dueYmd < todayYmd);
      case 'TODAY':
        return dueYmd === todayYmd;
      case 'THIS_WEEK':
        return Boolean(dueYmd) && dueYmd >= todayYmd && dueYmd <= weekEnd;
      case 'THIS_MONTH':
        return Boolean(dueYmd) && dueYmd >= monthStart && dueYmd <= monthEnd;
      case 'CUSTOM':
        if (filters.customFrom && (!dueYmd || dueYmd < filters.customFrom)) return false;
        if (filters.customTo && (!dueYmd || dueYmd > filters.customTo)) return false;
        return true;
      case 'ALL':
      default:
        return true;
    }
  });

  const sorted = [...filtered].sort((a, b) => {
    const da = toIstYmd(a.dueDate) || '9999-12-31';
    const db = toIstYmd(b.dueDate) || '9999-12-31';
    if (da === db) return a.title.localeCompare(b.title);
    return filters.sortOrder === 'DUE_DESC' ? db.localeCompare(da) : da.localeCompare(db);
  });

  const overdueItems: StaffTargetItem[] = [];
  const todayItems: StaffTargetItem[] = [];
  const upcomingItems: StaffTargetItem[] = [];
  const completedItems: StaffTargetItem[] = [];

  for (const tgt of sorted) {
    if (tgt.status === 'COMPLETED') {
      completedItems.push(tgt);
      continue;
    }
    const dueYmd = toIstYmd(tgt.dueDate);
    if (tgt.status === 'OVERDUE' || (dueYmd && dueYmd < todayYmd)) {
      overdueItems.push(tgt);
    } else if (dueYmd === todayYmd) {
      todayItems.push(tgt);
    } else {
      upcomingItems.push(tgt);
    }
  }

  const allSections: TargetSectionGroup[] = [
    {
      key: 'OVERDUE',
      label: 'Overdue',
      accentColor: '#B42318',
      badgeBg: '#FEF3F2',
      badgeText: '#B42318',
      items: overdueItems,
    },
    {
      key: 'TODAY',
      label: 'Due Today',
      accentColor: '#B54708',
      badgeBg: '#FFFAEB',
      badgeText: '#B54708',
      items: todayItems,
    },
    {
      key: 'UPCOMING',
      label: 'Upcoming',
      accentColor: '#352618',
      badgeBg: '#F4F1EC',
      badgeText: '#352618',
      items: upcomingItems,
    },
    {
      key: 'COMPLETED',
      label: 'Completed',
      accentColor: '#027A48',
      badgeBg: '#ECFDF3',
      badgeText: '#027A48',
      items: completedItems,
    },
  ];

  return {
    filtered: sorted,
    sections: allSections.filter((s) => s.items.length > 0),
    rangeError: null,
    counts: {
      total: sorted.length,
      overdue: overdueItems.length,
      today: todayItems.length,
      upcoming: upcomingItems.length,
      completed: completedItems.length,
    },
  };
}
