import { describe, it, expect } from 'vitest';
import { canUserReadAnnouncement, getAudiencesForRole } from '../src/modules/announcements/announcements.service';
import { AnnouncementAudience, UserRole } from '../src/lib/enums';

describe('Announcements & Studio Policies System (Master Spec Section 9)', () => {
  describe('Audience-based Access Control', () => {
    it('allows ALL authenticated roles to read announcements with audience=ALL', () => {
      expect(canUserReadAnnouncement(UserRole.ADMIN, AnnouncementAudience.ALL)).toBe(true);
      expect(canUserReadAnnouncement(UserRole.STAFF, AnnouncementAudience.ALL)).toBe(true);
      expect(canUserReadAnnouncement(UserRole.CLIENT_LEADER, AnnouncementAudience.ALL)).toBe(true);
      expect(canUserReadAnnouncement(UserRole.CLIENT_VIEWER, AnnouncementAudience.ALL)).toBe(true);
    });

    it('restricts STAFF-audience announcements to Staff and Admin only', () => {
      expect(canUserReadAnnouncement(UserRole.STAFF, AnnouncementAudience.STAFF)).toBe(true);
      expect(canUserReadAnnouncement(UserRole.ADMIN, AnnouncementAudience.STAFF)).toBe(true);

      // Clients cannot see internal staff announcements
      expect(canUserReadAnnouncement(UserRole.CLIENT_LEADER, AnnouncementAudience.STAFF)).toBe(false);
      expect(canUserReadAnnouncement(UserRole.CLIENT_VIEWER, AnnouncementAudience.STAFF)).toBe(false);
    });

    it('restricts CLIENT_LEADERS-audience announcements to Client Leaders and Admin only', () => {
      expect(canUserReadAnnouncement(UserRole.CLIENT_LEADER, AnnouncementAudience.CLIENT_LEADERS)).toBe(true);
      expect(canUserReadAnnouncement(UserRole.ADMIN, AnnouncementAudience.CLIENT_LEADERS)).toBe(true);

      expect(canUserReadAnnouncement(UserRole.STAFF, AnnouncementAudience.CLIENT_LEADERS)).toBe(false);
      expect(canUserReadAnnouncement(UserRole.CLIENT_VIEWER, AnnouncementAudience.CLIENT_LEADERS)).toBe(false);
    });

    it('restricts CLIENT_VIEWERS-audience announcements to Client Viewers and Admin only', () => {
      expect(canUserReadAnnouncement(UserRole.CLIENT_VIEWER, AnnouncementAudience.CLIENT_VIEWERS)).toBe(true);
      expect(canUserReadAnnouncement(UserRole.ADMIN, AnnouncementAudience.CLIENT_VIEWERS)).toBe(true);

      expect(canUserReadAnnouncement(UserRole.STAFF, AnnouncementAudience.CLIENT_VIEWERS)).toBe(false);
      expect(canUserReadAnnouncement(UserRole.CLIENT_LEADER, AnnouncementAudience.CLIENT_VIEWERS)).toBe(false);
    });

    it('returns correct audience query filters per user role', () => {
      const adminFilters = getAudiencesForRole(UserRole.ADMIN);
      expect(adminFilters).toHaveLength(4);

      const staffFilters = getAudiencesForRole(UserRole.STAFF);
      expect(staffFilters).toContain(AnnouncementAudience.ALL);
      expect(staffFilters).toContain(AnnouncementAudience.STAFF);
      expect(staffFilters).not.toContain(AnnouncementAudience.CLIENT_LEADERS);

      const clientLeaderFilters = getAudiencesForRole(UserRole.CLIENT_LEADER);
      expect(clientLeaderFilters).toContain(AnnouncementAudience.ALL);
      expect(clientLeaderFilters).toContain(AnnouncementAudience.CLIENT_LEADERS);
      expect(clientLeaderFilters).not.toContain(AnnouncementAudience.STAFF);

      const clientViewerFilters = getAudiencesForRole(UserRole.CLIENT_VIEWER);
      expect(clientViewerFilters).toContain(AnnouncementAudience.ALL);
      expect(clientViewerFilters).toContain(AnnouncementAudience.CLIENT_VIEWERS);
    });
  });

  describe('HTTP Fastify Route Security & RBAC', () => {
    it('HTTP 401: rejects unauthenticated requests to announcements and policies', async () => {
      const { buildApp } = await import('../src/server');
      const app = await buildApp();

      const resAnn = await app.inject({ method: 'GET', url: '/api/announcements' });
      expect(resAnn.statusCode).toBe(401);

      const resPol = await app.inject({ method: 'GET', url: '/api/policies' });
      expect(resPol.statusCode).toBe(401);

      await app.close();
    });

    it('HTTP 403 FORBIDDEN: strictly blocks non-Admin from publishing announcements', async () => {
      const { buildApp } = await import('../src/server');
      const app = await buildApp();

      const res = await app.inject({
        method: 'POST',
        url: '/api/announcements',
        headers: { authorization: 'Bearer mock-staff-token' },
        payload: {
          title: 'Unauthorized Circular',
          body: 'Staff should not be able to publish studio circulars.',
        },
      });
      expect(res.statusCode).toBe(403);
      expect(JSON.parse(res.body).error).toContain('Only studio Admins can publish announcements');

      await app.close();
    });

    it('HTTP 403 FORBIDDEN: strictly blocks non-Admin from publishing studio policies', async () => {
      const { buildApp } = await import('../src/server');
      const app = await buildApp();

      const res = await app.inject({
        method: 'POST',
        url: '/api/policies',
        headers: { authorization: 'Bearer mock-leader-token' },
        payload: {
          title: 'Unauthorized Policy',
          content: 'Clients cannot publish studio policies.',
        },
      });
      expect(res.statusCode).toBe(403);
      expect(JSON.parse(res.body).error).toContain('Only studio Admins can publish studio policies');

      await app.close();
    });
  });

  describe('Web Push Notification Queue Integration (BullMQ & Resilient Fallback)', () => {
    it('enqueues push notification jobs with privacy sanitization', async () => {
      const { notificationQueueService, sanitizePushText } = await import('../src/lib/queue.service');
      notificationQueueService.clearEnqueuedPushJobs();

      // Test privacy sanitizer directly
      const paymentMsg = 'Payment of Rs 1,50,000 received for Project A';
      expect(sanitizePushText(paymentMsg, 'PROJ-A')).toBe('A payment update has been recorded for Project PROJ-A. Log in to view details.');

      const normalMsg = 'Studio meeting scheduled at 4:00 PM';
      expect(sanitizePushText(normalMsg, 'PROJ-A')).toBe(normalMsg);

      // Enqueue push notification
      const result = await notificationQueueService.enqueuePushNotification({
        recipientId: 'user-staff-1',
        title: 'New Studio Policy Published',
        rawBody: 'Payment of Rs 25,000 allowance policy update',
        projectCode: 'STUDIO',
      });

      expect(result.success).toBe(true);
      const enqueued = notificationQueueService.getEnqueuedPushJobs();
      expect(enqueued.length).toBeGreaterThan(0);
      expect(enqueued[0].recipientId).toBe('user-staff-1');
      expect(enqueued[0].rawBody).toBe('A payment update has been recorded for Project STUDIO. Log in to view details.');
    });

    it('enqueues batch push notifications for multiple recipients', async () => {
      const { notificationQueueService } = await import('../src/lib/queue.service');
      notificationQueueService.clearEnqueuedPushJobs();

      const batchResult = await notificationQueueService.enqueueBatchPushNotifications([
        {
          recipientId: 'user-1',
          title: 'Office Circular',
          rawBody: 'Diwali studio holiday schedule announced',
          projectCode: 'GENERAL',
        },
        {
          recipientId: 'user-2',
          title: 'Office Circular',
          rawBody: 'Diwali studio holiday schedule announced',
          projectCode: 'GENERAL',
        },
      ]);

      expect(batchResult.success).toBe(true);
      expect(batchResult.count).toBe(2);
      expect(notificationQueueService.getEnqueuedPushJobs()).toHaveLength(2);
    });
  });

  describe('Announcement & Policy Attachment Upload & Validation', () => {
    it('validates allowed extensions, rejects external URLs, and sanitizes legacy attachments', async () => {
      const {
        resolveAllowedAttachmentMime,
        isValidAnnouncementFileKey,
        sanitizeStoredAttachments,
        MAX_ANNOUNCEMENT_ATTACHMENTS,
      } = await import('../src/modules/announcements/announcements.service');

      expect(resolveAllowedAttachmentMime('policy.pdf')).toBe('application/pdf');
      expect(resolveAllowedAttachmentMime('photo.PNG')).toBe('image/png');
      expect(resolveAllowedAttachmentMime('scan.jpg')).toBe('image/jpeg');
      expect(resolveAllowedAttachmentMime('scan.jpeg')).toBe('image/jpeg');
      expect(resolveAllowedAttachmentMime('malware.exe')).toBeNull();
      expect(resolveAllowedAttachmentMime('notes.docx')).toBeNull();

      expect(isValidAnnouncementFileKey('announcements/170000_handbook.pdf')).toBe(true);
      expect(isValidAnnouncementFileKey('https://example.com/policy.pdf')).toBe(false);
      expect(isValidAnnouncementFileKey('announcements/../secret.pdf')).toBe(false);
      expect(isValidAnnouncementFileKey('data:application/pdf;base64,abc')).toBe(false);

      const sanitized = sanitizeStoredAttachments([
        { url: 'https://legacy.example.com/old.pdf', label: 'Old Link' },
        'https://legacy.example.com/string.pdf',
        { key: 'announcements/170000_valid.pdf', name: 'Valid.pdf', mimeType: 'application/pdf', sizeBytes: 1024 },
      ]);
      expect(sanitized).toHaveLength(1);
      expect(sanitized[0].key).toBe('announcements/170000_valid.pdf');
      expect(MAX_ANNOUNCEMENT_ATTACHMENTS).toBe(5);
    });

    it('HTTP 403/400/200: enforces role, file type, 0 KB rejection, upload & retrieval', async () => {
      const { buildApp } = await import('../src/server');
      const app = await buildApp();

      // Non-admin cannot upload
      const forbiddenRes = await app.inject({
        method: 'POST',
        url: '/api/announcements/upload',
        headers: { authorization: 'Bearer mock-staff-token' },
        payload: {
          filename: 'notice.pdf',
          contentBase64: Buffer.from('%PDF-1.4 test').toString('base64'),
        },
      });
      expect(forbiddenRes.statusCode).toBe(403);

      // Unsupported extension rejected
      const badExtRes = await app.inject({
        method: 'POST',
        url: '/api/announcements/upload',
        headers: { authorization: 'Bearer mock-admin-token' },
        payload: {
          filename: 'script.sh',
          contentBase64: Buffer.from('echo hi').toString('base64'),
        },
      });
      expect(badExtRes.statusCode).toBe(400);

      // Empty 0 KB file rejected
      const emptyRes = await app.inject({
        method: 'POST',
        url: '/api/announcements/upload',
        headers: { authorization: 'Bearer mock-admin-token' },
        payload: {
          filename: 'empty.pdf',
          contentBase64: 'data:application/pdf;base64,',
        },
      });
      expect(emptyRes.statusCode).toBe(400);

      // Valid PDF upload succeeds
      const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');
      const okRes = await app.inject({
        method: 'POST',
        url: '/api/announcements/upload',
        headers: { authorization: 'Bearer mock-admin-token' },
        payload: {
          filename: 'Studio Handbook.pdf',
          mimeType: 'application/pdf',
          contentBase64: pdfBytes.toString('base64'),
        },
      });
      expect(okRes.statusCode).toBe(200);
      const uploaded = JSON.parse(okRes.body).attachment;
      expect(uploaded.key).toMatch(/^announcements\/\d+_Studio_Handbook\.pdf$/);
      expect(uploaded.mimeType).toBe('application/pdf');
      expect(uploaded.sizeBytes).toBe(pdfBytes.length);

      // Authenticated user can retrieve the uploaded file
      const fileRes = await app.inject({
        method: 'GET',
        url: `/api/announcements/file?key=${encodeURIComponent(uploaded.key)}`,
        headers: { authorization: 'Bearer mock-staff-token' },
      });
      expect(fileRes.statusCode).toBe(200);
      expect(fileRes.headers['content-type']).toContain('application/pdf');

      // External URLs rejected on POST /api/policies & POST /api/announcements
      const extUrlPolicyRes = await app.inject({
        method: 'POST',
        url: '/api/policies',
        headers: { authorization: 'Bearer mock-admin-token' },
        payload: {
          title: 'External URL Policy',
          content: 'Should be rejected',
          attachments: [{ url: 'https://example.com/file.pdf', label: 'Bad' }],
        },
      });
      expect(extUrlPolicyRes.statusCode).toBe(400);

      await app.close();
    });
  });
});

