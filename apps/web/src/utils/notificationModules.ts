import { InAppNotificationItem } from '../components/layout/Shell';

const CATEGORY_TO_MODULES: Record<string, string[]> = {
  PAYMENT: ['payments'],
  VERIFICATION: ['verification'],
  CHAT: ['chats', 'chat'],
  MEETING: ['meetings'],
  ANNOUNCEMENT: ['announcements'],
  POLICY: ['policies'],
  TARGET: ['targets'],
  ATTENDANCE: ['attendance'],
  HOLIDAY: ['attendance'],
  DAILY_UPDATE_RATED: ['updates'],
  PROJECT_UPDATE: ['projects'],
  DOCUMENT_UPLOADED: ['projects'],
  REMINDER: ['reminders'],
};

/**
 * Computes unread notification counts keyed by dashboard module ID.
 * Only notifications with `isRead === false` are counted, so counts decrease
 * only when the user reads / marks notifications as read.
 */
export function computeUnreadByModule(
  notifications: InAppNotificationItem[],
): Record<string, number> {
  const counts: Record<string, number> = {};

  for (const n of notifications) {
    if (n.isRead) continue;
    const cat = (n.category || '').toUpperCase();
    const mapped = CATEGORY_TO_MODULES[cat];
    if (mapped) {
      for (const modId of mapped) {
        counts[modId] = (counts[modId] || 0) + 1;
      }
      continue;
    }

    // Fallback by deepLink if category is custom
    const link = (n.deepLink || '').toLowerCase();
    if (link.includes('payment')) counts.payments = (counts.payments || 0) + 1;
    else if (link.includes('verif')) counts.verification = (counts.verification || 0) + 1;
    else if (link.includes('chat')) {
      counts.chats = (counts.chats || 0) + 1;
      counts.chat = (counts.chat || 0) + 1;
    } else if (link.includes('meeting')) counts.meetings = (counts.meetings || 0) + 1;
    else if (link.includes('announce')) counts.announcements = (counts.announcements || 0) + 1;
    else if (link.includes('polic')) counts.policies = (counts.policies || 0) + 1;
    else if (link.includes('target')) counts.targets = (counts.targets || 0) + 1;
    else if (link.includes('attend')) counts.attendance = (counts.attendance || 0) + 1;
    else if (link.includes('project')) counts.projects = (counts.projects || 0) + 1;
  }

  return counts;
}
