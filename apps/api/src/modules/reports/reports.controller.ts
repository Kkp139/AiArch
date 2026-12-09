import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { RegularizationType, ReviewStatus, VerificationStatus } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { resolveUserFromRequest } from '../../lib/auth-guard';
import { toIstDateString, toIstDayBounds } from '../attendance/holiday.service';
import { getConfiguredWorkSlots } from '../attendance/work-slots.service';

function toDayKey(d: Date): string {
  return toIstDateString(d);
}

function toMonthKey(d: Date): string {
  return toIstDateString(d).slice(0, 7);
}

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, 1));
  return dt.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export async function reportsRoutes(app: FastifyInstance) {
  app.get('/api/reports/staff', async (request: FastifyRequest, reply: FastifyReply) => {
    const user = await resolveUserFromRequest(request);
    if (!user) {
      return reply.status(401).send({ error: 'Authentication required.' });
    }
    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ error: 'Access denied: Staff Reports are restricted to Admin.' });
    }

    const query = request.query as { from?: string; to?: string };
    const todayIstYmd = toIstDateString(new Date());
    const monthStartYmd = `${todayIstYmd.slice(0, 7)}-01`;
    const defaultFrom = toIstDayBounds(monthStartYmd).start;
    const defaultTo = toIstDayBounds(todayIstYmd).end;

    const fromDate = query.from && /^\d{4}-\d{2}-\d{2}$/.test(query.from)
      ? toIstDayBounds(query.from).start
      : defaultFrom;
    const toDate = query.to && /^\d{4}-\d{2}-\d{2}$/.test(query.to)
      ? toIstDayBounds(query.to).end
      : defaultTo;

    if (fromDate.getTime() > toDate.getTime()) {
      return reply.status(400).send({ error: '`from` date cannot be after `to` date.' });
    }
    const configuredSlots = await getConfiguredWorkSlots();
    const dailySlotCount = Math.max(1, configuredSlots.length);

    const totalDays = Math.max(
      1,
      Math.floor((toDate.getTime() - fromDate.getTime()) / 86400000) + 1
    );

    const [staffUsers, sessions, approvedLeaves, verifications] = await Promise.all([
      prisma.user.findMany({
        where: { role: 'STAFF', status: 'ACTIVE' },
        select: { id: true, fullName: true, username: true, mobile: true },
        orderBy: { fullName: 'asc' },
      }),
      prisma.attendance.findMany({
        where: {
          clockInAt: { gte: fromDate, lte: toDate },
          user: { role: 'STAFF' },
        },
        include: {
          dailyUpdates: { select: { id: true, submittedAt: true } },
        },
      }),
      prisma.attendanceRegularization.findMany({
        where: {
          requestType: RegularizationType.LEAVE,
          status: ReviewStatus.APPROVED,
          targetDate: { gte: fromDate, lte: toDate },
        },
        select: { userId: true, targetDate: true },
      }),
      prisma.designVerification.findMany({
        where: {
          createdAt: { gte: fromDate, lte: toDate },
        },
        select: {
          submittedBy: true,
          status: true,
          revisionNumber: true,
          createdAt: true,
        },
      }),
    ]);

    // Enumerate months in range
    const monthBuckets: Array<{ monthKey: string; label: string; daysInRange: number }> = [];
    const cursor = new Date(Date.UTC(fromDate.getUTCFullYear(), fromDate.getUTCMonth(), 1));
    const endMonth = new Date(Date.UTC(toDate.getUTCFullYear(), toDate.getUTCMonth(), 1));
    while (cursor.getTime() <= endMonth.getTime()) {
      const mStart = new Date(Math.max(fromDate.getTime(), cursor.getTime()));
      const nextM = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0, 23, 59, 59, 999));
      const mEnd = new Date(Math.min(toDate.getTime(), nextM.getTime()));
      const daysInRange = Math.max(1, Math.floor((mEnd.getTime() - mStart.getTime()) / 86400000) + 1);
      const monthKey = toMonthKey(cursor);
      monthBuckets.push({ monthKey, label: formatMonthLabel(monthKey), daysInRange });
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }

    const staffReports = staffUsers.map((st) => {
      const mySessions = sessions.filter((s) => s.userId === st.id);
      const myLeaves = approvedLeaves.filter((l) => l.userId === st.id);
      const myVerifs = verifications.filter((v) => v.submittedBy === st.id);

      const presentDaySet = new Set(mySessions.map((s) => toDayKey(s.clockInAt)));
      const leaveDaySet = new Set(myLeaves.map((l) => toDayKey(l.targetDate)));
      const presentDays = presentDaySet.size;
      const leaveDays = leaveDaySet.size;
      const absentDays = Math.max(0, totalDays - presentDays - leaveDays);

      let totalMinutes = 0;
      let submittedUpdates = 0;
      const todayIstYmd = toIstDateString(new Date());
      for (const s of mySessions) {
        if (s.clockOutAt) {
          totalMinutes += Math.max(0, Math.round((s.clockOutAt.getTime() - s.clockInAt.getTime()) / 60000));
        } else if (toIstDateString(s.clockInAt) === todayIstYmd) {
          totalMinutes += Math.max(0, Math.round((Date.now() - s.clockInAt.getTime()) / 60000));
        }
        submittedUpdates += s.dailyUpdates.length;
      }

      const workingDenominator = Math.max(1, totalDays - leaveDays);
      const attendancePct = presentDays === 0 ? 0 : Math.min(100, Math.round((presentDays / workingDenominator) * 100));

      const expectedUpdates = presentDays * dailySlotCount;
      const updatesPct = expectedUpdates === 0 ? 0 : Math.min(100, Math.round((submittedUpdates / expectedUpdates) * 100));

      const totalVerifs = myVerifs.length;
      const approvedCount = myVerifs.filter((v) => v.status === VerificationStatus.APPROVED).length;
      const pendingCount = myVerifs.filter((v) => v.status === VerificationStatus.PENDING_REVIEW).length;
      const revisionCount = myVerifs.filter(
        (v) => v.status === VerificationStatus.REVISION_REQUIRED || v.revisionNumber > 1
      ).length;

      const verificationPct =
        totalVerifs === 0
          ? 0
          : Math.max(
              0,
              Math.min(
                100,
                Math.round(((approvedCount + pendingCount * 0.5) / totalVerifs) * 100 - (revisionCount / totalVerifs) * 20)
              )
            );

      const monthlyBreakdown = monthBuckets.map((mb) => {
        const mSessions = mySessions.filter((s) => toMonthKey(s.clockInAt) === mb.monthKey);
        const mPresentDays = new Set(mSessions.map((s) => toDayKey(s.clockInAt))).size;
        const mUpdates = mSessions.reduce((acc, s) => acc + s.dailyUpdates.length, 0);
        const mVerifs = myVerifs.filter((v) => toMonthKey(v.createdAt) === mb.monthKey);
        const mApproved = mVerifs.filter((v) => v.status === VerificationStatus.APPROVED).length;
        const mPending = mVerifs.filter((v) => v.status === VerificationStatus.PENDING_REVIEW).length;
        const mRevisions = mVerifs.filter(
          (v) => v.status === VerificationStatus.REVISION_REQUIRED || v.revisionNumber > 1
        ).length;

        const mAttPct = mPresentDays === 0 ? 0 : Math.min(100, Math.round((mPresentDays / mb.daysInRange) * 100));
        const mUpdPct = mPresentDays === 0 ? 0 : Math.min(100, Math.round((mUpdates / (mPresentDays * 2)) * 100));
        const mVerifPct =
          mVerifs.length === 0
            ? 0
            : Math.max(
                0,
                Math.min(
                  100,
                  Math.round(((mApproved + mPending * 0.5) / mVerifs.length) * 100 - (mRevisions / mVerifs.length) * 20)
                )
              );

        return {
          monthKey: mb.monthKey,
          label: mb.label,
          presentDays: mPresentDays,
          updatesCount: mUpdates,
          verificationsCount: mVerifs.length,
          revisionsCount: mRevisions,
          attendancePct: mAttPct,
          updatesPct: mUpdPct,
          verificationPct: mVerifPct,
        };
      });

      return {
        userId: st.id,
        fullName: st.fullName,
        username: st.username,
        attendance: {
          presentDays,
          leaveDays,
          absentDays,
          totalDays,
          totalHours: Math.round((totalMinutes / 60) * 10) / 10,
          attendancePct,
        },
        updates: {
          submittedCount: submittedUpdates,
          expectedCount: expectedUpdates,
          updatesPct,
        },
        verification: {
          totalSubmissions: totalVerifs,
          approvedCount,
          pendingCount,
          revisionCount,
          verificationPct,
        },
        monthlyBreakdown,
      };
    });

    return {
      from: toDayKey(fromDate),
      to: toDayKey(toDate),
      totalDays,
      staff: staffReports,
    };
  });
}
