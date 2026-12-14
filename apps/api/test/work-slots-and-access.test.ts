import { describe, it, expect } from 'vitest';
import {
  DEFAULT_WORK_UPDATE_SLOTS,
  buildSlotLabel,
  getPendingSlotLabels,
  getSessionSlotBreakdown,
  getSlotReminderWindows,
  normalizeWorkUpdateSlots,
  validateWorkUpdateSlotsInput,
} from '../src/modules/attendance/work-slots.service';
import { validateClockOutWithWorkUpdatesGate } from '../src/modules/attendance/attendance.service';
import { canRoleAccessProject } from '../src/modules/projects/projects.service';
import { canUserAccessProjectChat } from '../src/modules/chat/chat.service';
import { userHasProjectAccess } from '../src/lib/auth-guard';
import { MeetingType } from '../src/lib/enums';

describe('Dynamic Work Slots, Reminders & Access Rules (Positive / Negative / Edge Cases)', () => {
  describe('Work Update Slots & Reminder Windows', () => {
    it('Positive: provides the 3 studio default slots with exact 30m and 10m IST reminder windows', () => {
      expect(DEFAULT_WORK_UPDATE_SLOTS).toHaveLength(3);
      expect(DEFAULT_WORK_UPDATE_SLOTS.map((s) => s.label)).toEqual([
        '10:30 - 13:30',
        '14:30 - 17:00',
        '17:00 - 19:30',
      ]);

      expect(getSlotReminderWindows(DEFAULT_WORK_UPDATE_SLOTS[0]).map((w) => w.triggerTime)).toEqual([
        '13:00',
        '13:20',
      ]);
      expect(getSlotReminderWindows(DEFAULT_WORK_UPDATE_SLOTS[1]).map((w) => w.triggerTime)).toEqual([
        '16:30',
        '16:50',
      ]);
      expect(getSlotReminderWindows(DEFAULT_WORK_UPDATE_SLOTS[2]).map((w) => w.triggerTime)).toEqual([
        '19:00',
        '19:20',
      ]);
    });

    it('Positive Edge: upgrades legacy default ["12:00", "17:30"] to the 3 studio slots', () => {
      const upgraded = normalizeWorkUpdateSlots(['12:00', '17:30']);
      expect(upgraded).toHaveLength(3);
      expect(upgraded[0].startTime).toBe('10:30');
    });

    it('Positive: supports 1, 4, or 5 custom slots dynamically for Clock-Out gate', () => {
      const custom4 = validateWorkUpdateSlotsInput([
        { startTime: '09:30', endTime: '12:00' },
        { startTime: '12:00', endTime: '14:30' },
        { startTime: '15:00', endTime: '17:30' },
        { startTime: '17:30', endTime: '19:30' },
      ]);
      expect(custom4.valid).toBe(true);
      if (!custom4.valid) return;

      const labels = custom4.slots.map((s) => s.label);
      const incomplete = validateClockOutWithWorkUpdatesGate({
        scheduledSlots: labels,
        submittedSlots: labels.slice(0, 3),
        lat: 23.0225,
        lng: 72.5714,
      });
      expect(incomplete.allowed).toBe(false);
      expect(incomplete.statusCode).toBe(422);
      expect(incomplete.pendingSlots).toEqual([labels[3]]);

      const complete = validateClockOutWithWorkUpdatesGate({
        scheduledSlots: labels,
        submittedSlots: labels,
        lat: 23.0225,
        lng: 72.5714,
      });
      expect(complete.allowed).toBe(true);
    });

    it('Negative & Edge: rejects empty slots, >10 slots, inverted times, and duplicates', () => {
      expect(validateWorkUpdateSlotsInput([]).valid).toBe(false);
      expect(validateWorkUpdateSlotsInput(null).valid).toBe(false);
      expect(
        validateWorkUpdateSlotsInput([{ startTime: '14:00', endTime: '13:00' }]).valid
      ).toBe(false);
      expect(
        validateWorkUpdateSlotsInput([{ startTime: '14:00', endTime: '14:00' }]).valid
      ).toBe(false);
      expect(
        validateWorkUpdateSlotsInput([
          { startTime: '10:30', endTime: '13:30' },
          { startTime: '10:30', endTime: '13:30' },
        ]).valid
      ).toBe(false);

      const eleven = Array.from({ length: 11 }, (_, i) => ({
        startTime: `${String(8 + i).padStart(2, '0')}:00`,
        endTime: `${String(8 + i).padStart(2, '0')}:30`,
      }));
      expect(validateWorkUpdateSlotsInput(eleven).valid).toBe(false);
    });

    it('Positive: matches submitted slot labels (24h and legacy 12h case-insensitively)', () => {
      const pending = getPendingSlotLabels(DEFAULT_WORK_UPDATE_SLOTS, [
        '10:30 am - 1:30 pm',
      ]);
      expect(pending).toEqual(['14:30 - 17:00', '17:00 - 19:30']);
      expect(buildSlotLabel('10:30', '13:30')).toBe('10:30 - 13:30');
    });

    it('Positive & Edge: Late Clock-In (2:00 PM IST) marks Slot 1 as Not Applicable', () => {
      // 2026-12-10 14:00 IST = 2026-12-10T08:30:00.000Z
      const lateClockIn = new Date('2026-12-10T08:30:00.000Z');
      const now = new Date('2026-12-10T10:30:00.000Z'); // 16:00 IST
      const result = getSessionSlotBreakdown(DEFAULT_WORK_UPDATE_SLOTS, {
        clockInAt: lateClockIn,
        referenceTime: now,
        submittedSlots: [],
        forClockOut: false,
      });
      expect(result.notApplicableSlots.map((n) => n.label)).toEqual(['10:30 - 13:30']);
      expect(result.pendingSlots).toEqual(['14:30 - 17:00', '17:00 - 19:30']);
    });

    it('Positive & Edge: Early Clock-Out (4:00 PM IST) requires Slots 1 & 2, marks Slot 3 as Not Applicable', () => {
      // Clocked in at 10:30 AM IST (05:00Z), clocking out at 4:00 PM IST (10:30Z)
      const morningClockIn = new Date('2026-12-10T05:00:00.000Z');
      const earlyClockOut = new Date('2026-12-10T10:30:00.000Z');
      const missingSlot2 = getSessionSlotBreakdown(DEFAULT_WORK_UPDATE_SLOTS, {
        clockInAt: morningClockIn,
        referenceTime: earlyClockOut,
        submittedSlots: ['10:30 - 13:30'],
        forClockOut: true,
      });
      expect(missingSlot2.pendingSlots).toEqual(['14:30 - 17:00']);
      expect(missingSlot2.notApplicableSlots.map((n) => n.label)).toEqual(['17:00 - 19:30']);

      const readyToLeave = getSessionSlotBreakdown(DEFAULT_WORK_UPDATE_SLOTS, {
        clockInAt: morningClockIn,
        referenceTime: earlyClockOut,
        submittedSlots: ['10:30 - 13:30', '14:30 - 17:00'],
        forClockOut: true,
      });
      expect(readyToLeave.pendingSlots).toEqual([]);
      expect(readyToLeave.notApplicableSlots.map((n) => n.label)).toEqual(['17:00 - 19:30']);
    });

    it('Negative Edge: Forgotten next-day Clock-Out still requires all applicable slots from Clock-In day', () => {
      const dec10Morning = new Date('2026-12-10T05:00:00.000Z'); // 10:30 IST Dec 10
      const dec11Morning = new Date('2026-12-11T03:30:00.000Z'); // 09:00 IST Dec 11
      const result = getSessionSlotBreakdown(DEFAULT_WORK_UPDATE_SLOTS, {
        clockInAt: dec10Morning,
        referenceTime: dec11Morning,
        submittedSlots: ['10:30 - 13:30'],
        forClockOut: true,
      });
      expect(result.pendingSlots).toEqual(['14:30 - 17:00', '17:00 - 19:30']);
      expect(result.notApplicableSlots).toEqual([]);
    });
  });

  describe('Role & Lifecycle Access Boundaries', () => {
    it('Completed (INACTIVE) projects are read-only for STAFF/Clients and Staff with All Projects accesses any project', () => {
      expect(canRoleAccessProject('ADMIN', 'INACTIVE', false)).toEqual({ canView: true, canEdit: true });
      expect(canRoleAccessProject('STAFF', 'INACTIVE', true)).toEqual({ canView: true, canEdit: false });
      expect(canRoleAccessProject('STAFF', 'INACTIVE', false, 0)).toEqual({ canView: true, canEdit: false });
      expect(canRoleAccessProject('CLIENT_LEADER', 'INACTIVE', true)).toEqual({ canView: true, canEdit: false });
      expect(canRoleAccessProject('CLIENT_VIEWER', 'INACTIVE', true)).toEqual({ canView: true, canEdit: false });
      expect(canRoleAccessProject('CLIENT_VIEWER', 'INACTIVE', false)).toEqual({ canView: false, canEdit: false });

      // Staff with empty assignedProjects ("All Projects") can access any project
      const staffAllProjects = {
        id: 'staff-all',
        role: 'STAFF',
        assignedProjects: [],
      } as any;
      expect(userHasProjectAccess(staffAllProjects, 'any-project-id')).toBe(true);

      // Staff with explicit assignments can read both ACTIVE and INACTIVE (Completed) assigned projects
      const staffUser = {
        id: 'staff-1',
        role: 'STAFF',
        assignedProjects: [
          { projectId: 'p-inactive', project: { id: 'p-inactive', projectCode: 'AF-OLD', status: 'INACTIVE' } },
          { projectId: 'p-active', project: { id: 'p-active', projectCode: 'AF-NEW', status: 'ACTIVE' } },
        ],
      } as any;
      expect(userHasProjectAccess(staffUser, 'p-inactive')).toBe(true);
      expect(userHasProjectAccess(staffUser, 'AF-OLD')).toBe(true);
      expect(userHasProjectAccess(staffUser, 'p-active')).toBe(true);
      expect(userHasProjectAccess(staffUser, 'AF-NEW')).toBe(true);
      expect(userHasProjectAccess(staffUser, 'unassigned-proj')).toBe(false);
    });

    it('Negative: CLIENT_VIEWER is 100% blocked from project chat', () => {
      expect(canUserAccessProjectChat('CLIENT_VIEWER', ['proj-1'], 'proj-1')).toBe(false);
      expect(canUserAccessProjectChat('STAFF', ['proj-1'], 'proj-1')).toBe(false);
      expect(canUserAccessProjectChat('CLIENT_LEADER', ['proj-1'], 'proj-1')).toBe(true);
      expect(canUserAccessProjectChat('ADMIN', [], 'proj-1')).toBe(true);
    });

    it('Negative: SITE_VISIT is completely removed from MeetingType enum', () => {
      expect(Object.values(MeetingType)).toEqual(['OFFICE_MEETING']);
      expect((MeetingType as Record<string, unknown>).SITE_VISIT).toBeUndefined();
    });
  });
});
