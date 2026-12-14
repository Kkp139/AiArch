import path from 'path';
import dotenv from 'dotenv';
dotenv.config({ path: path.resolve(__dirname, '../../../.env.local') });
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

import Fastify, { FastifyInstance } from 'fastify';
import cors from '@fastify/cors';

import fastifySwagger from '@fastify/swagger';
import fastifySwaggerUi from '@fastify/swagger-ui';

import { authRoutes } from './modules/auth/auth.controller';
import { chatRoutes } from './modules/chat/chat.controller';
import { projectRoutes } from './modules/projects/projects.controller';
import { vaultRoutes } from './modules/vault/vault.controller';
import { meetingRoutes } from './modules/meetings/meetings.controller';
import { attendanceRoutes } from './modules/attendance/attendance.controller';
import { paymentRoutes } from './modules/payments/payments.controller';
import { verificationRoutes } from './modules/verification/verification.controller';
import { notificationRoutes } from './modules/notifications/notifications.controller';
import { announcementRoutes } from './modules/announcements/announcements.controller';
import { targetRoutes } from './modules/targets/targets.controller';
import { reminderRoutes } from './modules/reminders/reminders.controller';
import { auditRoutes } from './modules/audit/audit.controller';
import { settingsRoutes } from './modules/settings/settings.controller';
import { reportsRoutes } from './modules/reports/reports.controller';
import { portfolioRoutes } from './modules/portfolio/portfolio.controller';
import { backupRoutes } from './modules/backup/backup.controller';
import { startSlotReminderScheduler } from './modules/attendance/slot-reminder.scheduler';
import { startBackupScheduler } from './modules/backup/backup.scheduler';
import { initializeSocketGateway, emitRealtimeUpdate, RealtimeDomain } from './gateway/socket.gateway';
import { securityHeadersHook, getCorsAllowedOrigins } from './lib/security-headers';

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });

  // Allow empty request bodies when clients (e.g. fetch with getAuthHeaders) send Content-Type: application/json
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) => {
    const raw = typeof body === 'string' ? body.trim() : '';
    if (!raw) {
      done(null, {});
      return;
    }
    try {
      done(null, JSON.parse(raw));
    } catch (err: any) {
      err.statusCode = 400;
      done(err, undefined);
    }
  });

  app.addHook('onSend', securityHeadersHook);

  const isProd = process.env.NODE_ENV === 'production';
  const prodOrigins = getCorsAllowedOrigins();
  await app.register(cors, {
    origin: isProd ? (prodOrigins.length > 0 ? prodOrigins : false) : true,
    credentials: true,
  });

  const enableSwagger = !isProd || process.env.ENABLE_SWAGGER === 'true';

  if (enableSwagger) {
    // Register OpenAPI / Swagger specification generator
    await app.register(fastifySwagger, {
    openapi: {
      info: {
        title: 'ProNex-ArchAI Studio Collaboration API',
        description: 'Interactive API documentation for ProNex-ArchAI Studio Collaboration Portal (A&F Design)',
        version: '1.0.0',
      },
      servers: [
        {
          url: '/',
          description: 'Current Server',
        },
      ],
      tags: [
        { name: 'System', description: 'System health & diagnostic endpoints' },
        { name: 'Auth', description: 'Authentication, OTP, Devices & User management' },
        { name: 'Chat', description: 'Real-time studio chat and project discussions' },
        { name: 'Projects', description: 'Project lifecycle, progress and folder structure' },
        { name: 'Vault', description: 'Document vault, drawings and presigned uploads' },
        { name: 'Meetings', description: 'Calendar booking, office visits and slots' },
        { name: 'Attendance', description: 'Staff GPS punch-in/out, work updates and regularizations' },
        { name: 'Payments', description: 'Milestones, billing, ledger and discrepancies' },
        { name: 'Verification', description: 'Design reviews, approvals and markups' },
        { name: 'Notifications', description: 'In-app real-time activity and alerts' },
        { name: 'Announcements', description: 'Studio circulars and acknowledgable policies' },
        { name: 'Targets', description: 'Staff productivity targets and milestones' },
        { name: 'Reminders', description: 'Admin task reminders and deadlines' },
        { name: 'Audit', description: 'Tamper-evident studio activity audit logs' },
        { name: 'Settings', description: 'Studio configuration and governance rules' },
      ],
      components: {
        securitySchemes: {
          bearerAuth: {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'JWT',
          },
        },
      },
    },
  });

    // Register Swagger UI interactive documentation page
    await app.register(fastifySwaggerUi, {
      routePrefix: '/docs',
      uiConfig: {
        docExpansion: 'list',
        deepLinking: false,
      },
      staticCSP: true,
      transformStaticCSP: (header) => header,
    });
  }

  // Real-time data synchronization broadcast after any successful mutation
  const ROUTE_SYNC_RULES: Array<{
    prefix: string;
    domains: RealtimeDomain[];
    roles?: string[];
  }> = [
    { prefix: '/api/verification', domains: ['verification', 'documents', 'projects', 'notifications'] },
    { prefix: '/api/vault', domains: ['documents', 'projects', 'notifications'] },
    { prefix: '/api/projects', domains: ['projects', 'notifications'] },
    { prefix: '/api/meetings', domains: ['meetings', 'notifications'], roles: ['ADMIN', 'CLIENT_LEADER'] },
    { prefix: '/api/payments', domains: ['payments', 'notifications'], roles: ['ADMIN', 'CLIENT_LEADER', 'CLIENT_VIEWER', 'AGENCY'] },
    { prefix: '/api/attendance/holidays', domains: ['attendance', 'meetings', 'notifications'] },
    { prefix: '/api/attendance', domains: ['attendance', 'notifications'], roles: ['ADMIN', 'STAFF'] },
    { prefix: '/api/targets', domains: ['targets', 'notifications'], roles: ['ADMIN', 'STAFF'] },
    { prefix: '/api/announcements', domains: ['announcements', 'notifications'] },
    { prefix: '/api/policies', domains: ['policies', 'notifications'] },
    { prefix: '/api/reminders', domains: ['reminders'], roles: ['ADMIN'] },
    { prefix: '/api/chat', domains: ['chat', 'notifications'], roles: ['ADMIN', 'CLIENT_LEADER'] },
    { prefix: '/api/settings', domains: ['settings'] },
    { prefix: '/api/portfolio', domains: ['portfolio'], roles: ['ADMIN'] },
    { prefix: '/api/backups', domains: ['backups'], roles: ['ADMIN'] },
    { prefix: '/api/auth/users', domains: ['users', 'projects'], roles: ['ADMIN'] },
    { prefix: '/api/auth/devices', domains: ['users'], roles: ['ADMIN'] },
    { prefix: '/api/auth/me', domains: ['users', 'projects'], roles: ['ADMIN'] },
    { prefix: '/api/auth/setup-password', domains: ['users'], roles: ['ADMIN'] },
    { prefix: '/api/notifications', domains: ['notifications'] },
  ];

  app.addHook('onResponse', async (request, reply) => {
    if (reply.statusCode < 200 || reply.statusCode >= 300) return;
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) return;

    const urlPath = request.url.split('?')[0];
    const matched = ROUTE_SYNC_RULES.find((rule) => urlPath.startsWith(rule.prefix));
    if (!matched) return;

    for (const domain of matched.domains) {
      emitRealtimeUpdate(domain, {
        roles: matched.roles,
        action: request.method,
      });
    }
  });

  // Register all system controllers
  await app.register(authRoutes);
  await app.register(chatRoutes);
  await app.register(projectRoutes);
  await app.register(vaultRoutes);
  await app.register(meetingRoutes);
  await app.register(attendanceRoutes);
  await app.register(paymentRoutes);
  await app.register(verificationRoutes);
  await app.register(notificationRoutes);
  await app.register(announcementRoutes);
  await app.register(targetRoutes);
  await app.register(reminderRoutes);
  await app.register(auditRoutes);
  await app.register(settingsRoutes);
  await app.register(reportsRoutes);
  await app.register(portfolioRoutes);
  await app.register(backupRoutes);

  // Health check endpoint
  app.get('/api/health', {
    schema: {
      description: 'API Health Check and service status',
      tags: ['System'],
      response: {
        200: {
          type: 'object',
          properties: {
            status: { type: 'string' },
            timestamp: { type: 'string' },
            service: { type: 'string' },
          },
        },
      },
    },
  }, async () => {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      service: `${process.env.STUDIO_NAME || 'A&F Design'} Portal API`,
    };
  });

  // Convenient redirects for API documentation (only when Swagger UI is enabled)
  if (enableSwagger) {
    app.get('/', async (_req, reply) => {
      return reply.redirect('/docs');
    });
    app.get('/api/docs', async (_req, reply) => {
      return reply.redirect('/docs');
    });
    app.get('/swagger', async (_req, reply) => {
      return reply.redirect('/docs');
    });
  } else {
    app.get('/', async () => {
      return {
        status: 'ok',
        service: `${process.env.STUDIO_NAME || 'A&F Design'} Portal API`,
      };
    });
  }

  return app;
}

if (require.main === module) {
  buildApp().then(app => {
    const port = Number(process.env.PORT) || 4000;
    app.listen({ port, host: '0.0.0.0' }, (err) => {
      if (err) {
        console.error(err);
        process.exit(1);
      }
      initializeSocketGateway(app.server);
      startSlotReminderScheduler();
      startBackupScheduler();
      console.log(`A&F Design API running on port ${port} with real-time Socket.io gateway`);
    });
  });
}
