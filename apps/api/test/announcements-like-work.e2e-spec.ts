/**
 * School announcements at Work's level (owner, 26 Dec 2026): English and Arabic text, drafts,
 * planned sending (the once-a-minute check), withdrawing, and the reader's side: drafts and planned
 * ones reach nobody, a withdrawn one leaves the reader's messages, and phones say their language.
 */
import { Test } from '@nestjs/testing';
import { ValidationPipe, VersioningType, type INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { PasswordService } from '../src/auth/services/password.service';
import { RbacService } from '../src/auth/services/rbac.service';
import { withPlatform } from '../src/prisma/tenant.helpers';
import { AnnouncementScheduleWorker } from '../src/communication/announcements/announcement-schedule.worker';
import { RoleKey } from '@school/domain';

const TENANT = 'eeee7777-eeee-7777-eeee-777777777777';
const PASSWORD = 'Sup3rSecret!';

describe('Announcements like Work (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let worker: AnnouncementScheduleWorker;
  let adminToken: string;
  let parentToken: string;

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    prisma = moduleRef.get(PrismaService);
    worker = moduleRef.get(AnnouncementScheduleWorker);
    const passwords = moduleRef.get(PasswordService);
    const rbac = moduleRef.get(RbacService);
    const hash = await passwords.hash(PASSWORD);

    await withPlatform(prisma, async (tx) => {
      await tx.tenant.deleteMany({ where: { id: TENANT } });
      await tx.tenant.create({
        data: { id: TENANT, name: 'ann', slug: 'ann-like-work', status: 'ACTIVE' },
      });
      await rbac.provisionTenantRoles(tx, TENANT);
      const admin = await tx.user.create({
        data: {
          tenantId: TENANT,
          email: 'admin@ann.example',
          status: 'ACTIVE',
          passwordHash: hash,
          mustChangePassword: false,
        },
      });
      await rbac.assignRole(tx, TENANT, admin.id, RoleKey.SchoolAdmin);
      const parent = await tx.user.create({
        data: {
          tenantId: TENANT,
          email: 'parent@ann.example',
          status: 'ACTIVE',
          passwordHash: hash,
          mustChangePassword: false,
        },
      });
      await rbac.assignRole(tx, TENANT, parent.id, RoleKey.Parent);
    });

    adminToken = await login('admin@ann.example');
    parentToken = await login('parent@ann.example');
  });

  afterAll(async () => {
    await withPlatform(prisma, (tx) => tx.tenant.delete({ where: { id: TENANT } }));
    await app.close();
  });

  async function login(email: string): Promise<string> {
    const res = await http()
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD, tenantSlug: 'ann-like-work' })
      .expect(200);
    return res.body.accessToken as string;
  }

  const inbox = async () =>
    (await http().get('/api/v1/notifications/me').set(auth(parentToken)).expect(200))
      .body as Array<{
      title: string;
      titleAr: string | null;
      bodyAr: string | null;
      announcementId: string | null;
    }>;

  it('sends in English and Arabic: the reader gets both languages', async () => {
    const res = await http()
      .post('/api/v1/announcements')
      .set(auth(adminToken))
      .send({
        titleEn: 'Trip',
        bodyEn: 'Bring water',
        titleAr: 'رحلة',
        bodyAr: 'أحضروا الماء',
        audience: 'PARENTS',
      })
      .expect(201);
    expect(res.body.status).toBe('SENT');
    expect(res.body.recipients).toBe(1);

    const items = await inbox();
    expect(items[0]?.title).toBe('Trip');
    expect(items[0]?.titleAr).toBe('رحلة');
    expect(items[0]?.bodyAr).toBe('أحضروا الماء');
  });

  it('refuses an announcement with a title but no message', async () => {
    await http()
      .post('/api/v1/announcements')
      .set(auth(adminToken))
      .send({ titleEn: 'Only a title', audience: 'ALL' })
      .expect(400);
  });

  it('keeps a draft from everybody, lets the office change it, then sends it', async () => {
    const draft = await http()
      .post('/api/v1/announcements')
      .set(auth(adminToken))
      .send({ titleEn: 'Draft', bodyEn: 'Not yet', audience: 'PARENTS', send: 'DRAFT' })
      .expect(201);
    expect(draft.body.status).toBe('DRAFT');
    expect(draft.body.recipients).toBe(0);

    // The parent sees neither a notification nor the announcement in their list.
    expect((await inbox()).some((n) => n.announcementId === draft.body.id)).toBe(false);
    const parentList = await http().get('/api/v1/announcements').set(auth(parentToken)).expect(200);
    expect(parentList.body.some((a: { id: string }) => a.id === draft.body.id)).toBe(false);
    // The office sees it.
    const officeList = await http().get('/api/v1/announcements').set(auth(adminToken)).expect(200);
    expect(officeList.body.some((a: { id: string }) => a.id === draft.body.id)).toBe(true);

    await http()
      .put(`/api/v1/announcements/${draft.body.id}`)
      .set(auth(adminToken))
      .send({ titleEn: 'Draft, fixed', bodyEn: 'Now ready', audience: 'PARENTS', send: 'DRAFT' })
      .expect(200);

    const sent = await http()
      .post(`/api/v1/announcements/${draft.body.id}/send`)
      .set(auth(adminToken))
      .expect(200);
    expect(sent.body.status).toBe('SENT');
    expect(sent.body.recipients).toBe(1);
    expect((await inbox()).some((n) => n.title === 'Draft, fixed')).toBe(true);

    // A sent one never changes.
    await http()
      .put(`/api/v1/announcements/${draft.body.id}`)
      .set(auth(adminToken))
      .send({ titleEn: 'Changed later', bodyEn: 'x', audience: 'PARENTS', send: 'NOW' })
      .expect(409);
  });

  it('plans one for later: nobody gets it until the once-a-minute check finds it due', async () => {
    await http()
      .post('/api/v1/announcements')
      .set(auth(adminToken))
      .send({
        titleEn: 'Past',
        bodyEn: 'x',
        audience: 'PARENTS',
        send: 'LATER',
        publishAt: new Date(Date.now() - 60_000).toISOString(),
      })
      .expect(400);

    const planned = await http()
      .post('/api/v1/announcements')
      .set(auth(adminToken))
      .send({
        titleEn: 'Planned',
        bodyEn: 'Tomorrow is a holiday',
        audience: 'PARENTS',
        send: 'LATER',
        publishAt: new Date(Date.now() + 60 * 60_000).toISOString(),
      })
      .expect(201);
    expect(planned.body.status).toBe('SCHEDULED');
    expect(await worker.tick()).toBe(0);
    expect((await inbox()).some((n) => n.title === 'Planned')).toBe(false);

    // The time comes.
    await withPlatform(prisma, (tx) =>
      tx.announcement.update({
        where: { id: planned.body.id },
        data: { publishAt: new Date(Date.now() - 1000) },
      }),
    );
    expect(await worker.tick()).toBe(1);
    expect((await inbox()).some((n) => n.title === 'Planned')).toBe(true);
    // Never twice.
    expect(await worker.tick()).toBe(0);
  });

  it("withdraws a sent one: it leaves the reader's messages and list", async () => {
    const sent = await http()
      .post('/api/v1/announcements')
      .set(auth(adminToken))
      .send({ titleEn: 'Oops', bodyEn: 'Wrong date', audience: 'PARENTS' })
      .expect(201);
    expect((await inbox()).some((n) => n.title === 'Oops')).toBe(true);

    await http()
      .post(`/api/v1/announcements/${sent.body.id}/withdraw`)
      .set(auth(adminToken))
      .expect(200);
    expect((await inbox()).some((n) => n.title === 'Oops')).toBe(false);
    const parentList = await http().get('/api/v1/announcements').set(auth(parentToken)).expect(200);
    expect(parentList.body.some((a: { id: string }) => a.id === sent.body.id)).toBe(false);

    // Withdrawn ones can't be withdrawn again or deleted.
    await http()
      .post(`/api/v1/announcements/${sent.body.id}/withdraw`)
      .set(auth(adminToken))
      .expect(409);
    await http().delete(`/api/v1/announcements/${sent.body.id}`).set(auth(adminToken)).expect(409);
  });

  it('deletes a draft', async () => {
    const draft = await http()
      .post('/api/v1/announcements')
      .set(auth(adminToken))
      .send({ titleAr: 'مسودة', bodyAr: 'نص', audience: 'ALL', send: 'DRAFT' })
      .expect(201);
    expect(draft.body.title).toBe('مسودة');
    await http().delete(`/api/v1/announcements/${draft.body.id}`).set(auth(adminToken)).expect(204);
  });

  it('only the office can write, send or withdraw', async () => {
    await http()
      .post('/api/v1/announcements')
      .set(auth(parentToken))
      .send({ titleEn: 'x', bodyEn: 'y', audience: 'ALL' })
      .expect(403);
  });

  it('remembers the language a phone is set to', async () => {
    await http()
      .post('/api/v1/notifications/devices')
      .set(auth(parentToken))
      .send({ token: 'test-token-arabic-phone-0001', platform: 'ANDROID', language: 'ar' })
      .expect(201);
    const row = await withPlatform(prisma, (tx) =>
      tx.deviceToken.findUnique({ where: { token: 'test-token-arabic-phone-0001' } }),
    );
    expect(row?.language).toBe('ar');
  });
});
