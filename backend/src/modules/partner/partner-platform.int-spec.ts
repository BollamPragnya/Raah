/* eslint-disable @typescript-eslint/no-explicit-any */
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { hashPassword } from '../../common/crypto/hash';
import { uuid7 } from '../../common/ids/uuid7';
import { createTestApp, TestApp } from '../../testing/app-harness';

const API = '/api/v1';
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

/** Dev 4 platform features that live on the partner side: KYC (K22), team (K23), bell (K24). */
describe('partner KYC, team and notifications (full stack, real PostgreSQL)', () => {
  let t: TestApp;
  let http: ReturnType<typeof request>;
  let admin: string;

  async function staffToken(roles: string[]) {
    const email = `staff-${randomUUID().slice(0, 8)}@example.com`;
    await t.prisma.user.create({ data: { id: uuid7(), kind: 'STAFF', email, name: 'Ops', roles: roles as any, staff: { create: { passwordHash: await hashPassword('Staff#12345678') } } } });
    return (await http.post(`${API}/auth/staff/login`).send({ email, password: 'Staff#12345678' }).expect(200)).body.accessToken as string;
  }

  async function newPartner() {
    const email = `p-${randomUUID().slice(0, 8)}@example.com`;
    const reg = await http.post(`${API}/partner/register`).send({ legalName: `Wave ${randomUUID().slice(0, 4)} Pvt Ltd`, displayName: 'Wave', type: 'ACTIVITY', ownerName: 'Ravi', email, password: 'Partner#12345' }).expect(201);
    const login = await http.post(`${API}/auth/partner/login`).send({ email, password: 'Partner#12345' }).expect(200);
    return { id: reg.body.partnerId as string, email, token: login.body.accessToken as string };
  }

  /** A KYC file the media pipeline has already accepted (the pipeline itself is covered by the media tests). */
  async function readyAsset(partnerId: string, over: Record<string, unknown> = {}) {
    const id = uuid7();
    await t.prisma.media.create({
      data: { id, key: `uploads/kyc_document/${partnerId}/${id}.pdf`, mime: 'application/pdf', sizeBytes: 1200, status: 'READY', purpose: 'KYC_DOCUMENT', bucket: 'private', ownerType: 'PARTNER', ownerId: partnerId, originalName: 'pan.pdf', ...over },
    });
    return id;
  }

  beforeAll(async () => {
    t = await createTestApp();
    http = request(t.app.getHttpServer());
    admin = await staffToken(['ADMIN']);
  });
  afterAll(async () => t.close());

  describe('KYC (K22)', () => {
    it('shows every kind as not submitted, then submits, is reviewed, and can resubmit only after a rejection', async () => {
      const p = await newPartner();
      const first = await http.get(`${API}/partner/kyc`).set(auth(p.token)).expect(200);
      expect(first.body.find((d: any) => d.kind === 'PAN')).toMatchObject({ status: 'NOT_SUBMITTED', canSubmit: true, attempts: 0 });

      const a1 = await readyAsset(p.id);
      const sub = await http.post(`${API}/partner/kyc`).set(auth(p.token)).send({ kind: 'PAN', assetId: a1 }).expect(201);
      expect(sub.body).toMatchObject({ kind: 'PAN', status: 'PENDING', resubmission: false });

      // waiting for review: a second submission is refused, even with another file
      const a2 = await readyAsset(p.id);
      await http.post(`${API}/partner/kyc`).set(auth(p.token)).send({ kind: 'PAN', assetId: a2 }).expect(409);

      // admin rejects with a reason; the partner sees it
      await http.post(`${API}/admin/partner-accounts/documents/${sub.body.id}/review`).set(auth(admin)).send({ verdict: 'REJECTED', note: 'Scan is blurry' }).expect(200);
      const rejected = (await http.get(`${API}/partner/kyc`).set(auth(p.token)).expect(200)).body.find((d: any) => d.kind === 'PAN');
      expect(rejected).toMatchObject({ status: 'REJECTED', rejectionReason: 'Scan is blurry', canSubmit: true });

      // resubmit with a new file: back to PENDING, the reason is gone, history is kept
      const again = await http.post(`${API}/partner/kyc`).set(auth(p.token)).send({ kind: 'PAN', assetId: a2 }).expect(201);
      expect(again.body.resubmission).toBe(true);
      const after = (await http.get(`${API}/partner/kyc`).set(auth(p.token)).expect(200)).body.find((d: any) => d.kind === 'PAN');
      expect(after).toMatchObject({ status: 'PENDING', rejectionReason: null, attempts: 2, canSubmit: false });

      // verified documents are final
      await http.post(`${API}/admin/partner-accounts/documents/${again.body.id}/review`).set(auth(admin)).send({ verdict: 'VERIFIED' }).expect(200);
      await http.post(`${API}/partner/kyc`).set(auth(p.token)).send({ kind: 'PAN', assetId: await readyAsset(p.id) }).expect(409);
    });

    it('refuses someone else\'s upload, the wrong purpose, an unfinished or reused file, and an unknown kind', async () => {
      const p = await newPartner();
      const other = await newPartner();
      const theirs = await readyAsset(other.id);
      await http.post(`${API}/partner/kyc`).set(auth(p.token)).send({ kind: 'GST', assetId: theirs }).expect(404);
      await http.post(`${API}/partner/kyc`).set(auth(p.token)).send({ kind: 'GST', assetId: await readyAsset(p.id, { purpose: 'PARTNER_PHOTO' }) }).expect(404);
      await http.post(`${API}/partner/kyc`).set(auth(p.token)).send({ kind: 'GST', assetId: await readyAsset(p.id, { status: 'PENDING' }) }).expect(400);
      await http.post(`${API}/partner/kyc`).set(auth(p.token)).send({ kind: 'NOPE', assetId: await readyAsset(p.id) }).expect(400);
      const ok = await readyAsset(p.id);
      await http.post(`${API}/partner/kyc`).set(auth(p.token)).send({ kind: 'GST', assetId: ok }).expect(201);
      await http.post(`${API}/partner/kyc`).set(auth(p.token)).send({ kind: 'LICENCE', assetId: ok }).expect(409);
    });
  });

  describe('team (K23)', () => {
    it('invites a viewer who can read but not edit, and keeps owner-only things with the owner', async () => {
      const owner = await newPartner();
      const email = `v-${randomUUID().slice(0, 8)}@example.com`;
      const inv = await http.post(`${API}/partner/team`).set(auth(owner.token)).send({ email, role: 'VIEWER' }).expect(201);
      expect(inv.body.token).toBeTruthy();
      // token is stored only as a hash
      const stored = await t.prisma.partnerInvite.findUniqueOrThrow({ where: { id: inv.body.id } });
      expect(stored.tokenHash).not.toBe(inv.body.token);

      await http.post(`${API}/partner/team/accept`).send({ token: 'not-a-real-token-at-all', name: 'Viv', password: 'Viewer#12345' }).expect(404);
      await http.post(`${API}/partner/team/accept`).send({ token: inv.body.token, name: 'Viv', password: 'Viewer#12345' }).expect(200);
      await http.post(`${API}/partner/team/accept`).send({ token: inv.body.token, name: 'Viv', password: 'Viewer#12345' }).expect(404); // one use

      const viewer = (await http.post(`${API}/auth/partner/login`).send({ email, password: 'Viewer#12345' }).expect(200)).body.accessToken as string;
      const me = await http.get(`${API}/partner/me`).set(auth(viewer)).expect(200);
      expect(me.body.role).toBe('VIEWER');
      await http.get(`${API}/partner/documents`).set(auth(viewer)).expect(200);
      // every kind of change is refused
      await http.put(`${API}/partner/me`).set(auth(viewer)).send({ displayName: 'Hacked' }).expect(403);
      await http.post(`${API}/partner/kyc`).set(auth(viewer)).send({ kind: 'PAN', assetId: await readyAsset(owner.id) }).expect(403);
      await http.post(`${API}/partner/listings`).set(auth(viewer)).send({ entityType: 'experience', data: {} }).expect(403);
      await http.post(`${API}/partner/team`).set(auth(viewer)).send({ email: 'x@example.com', role: 'MANAGER' }).expect(403);

      const team = await http.get(`${API}/partner/team`).set(auth(owner.token)).expect(200);
      expect(team.body.members.map((m: any) => m.role).sort()).toEqual(['OWNER', 'VIEWER']);
      expect(team.body.invites).toHaveLength(0);
    });

    it('lets a manager edit but not touch bank details or the team; the owner can promote and remove', async () => {
      const owner = await newPartner();
      const email = `m-${randomUUID().slice(0, 8)}@example.com`;
      const inv = await http.post(`${API}/partner/team`).set(auth(owner.token)).send({ email, role: 'MANAGER' }).expect(201);
      await http.post(`${API}/partner/team/accept`).send({ token: inv.body.token, name: 'Mia', password: 'Manager#12345' }).expect(200);
      const mgr = (await http.post(`${API}/auth/partner/login`).send({ email, password: 'Manager#12345' }).expect(200)).body.accessToken as string;
      await http.put(`${API}/partner/me`).set(auth(mgr)).send({ displayName: 'Wave Adventures' }).expect(200);
      await http.put(`${API}/partner/me/bank`).set(auth(mgr)).send({ holder: 'x', bankName: 'HDFC', ifsc: 'HDFC0001234', accountNumber: '123456789012' }).expect(403);
      await http.get(`${API}/partner/team`).set(auth(mgr)).expect(200);
      await http.post(`${API}/partner/team`).set(auth(mgr)).send({ email: 'z@example.com', role: 'VIEWER' }).expect(403);

      const members = (await http.get(`${API}/partner/team`).set(auth(owner.token))).body.members as any[];
      const mia = members.find((m) => m.email === email);
      await http.put(`${API}/partner/team/${mia.userId}`).set(auth(owner.token)).send({ role: 'VIEWER' }).expect(200);
      await http.put(`${API}/partner/me`).set(auth(mgr)).send({ displayName: 'again' }).expect(403); // role is read live, not from the token
      const ownerRow = members.find((m) => m.role === 'OWNER');
      await http.delete(`${API}/partner/team/${ownerRow.userId}`).set(auth(owner.token)).expect(409);
      await http.delete(`${API}/partner/team/${mia.userId}`).set(auth(owner.token)).expect(204);
      await http.get(`${API}/partner/me`).set(auth(mgr)).expect(403);
    });

    it('refuses to invite an existing account or an unknown role, and an invite can be revoked', async () => {
      const owner = await newPartner();
      const other = await newPartner();
      await http.post(`${API}/partner/team`).set(auth(owner.token)).send({ email: other.email, role: 'VIEWER' }).expect(409);
      await http.post(`${API}/partner/team`).set(auth(owner.token)).send({ email: 'q@example.com', role: 'OWNER' }).expect(400);
      const inv = await http.post(`${API}/partner/team`).set(auth(owner.token)).send({ email: `r-${randomUUID().slice(0, 6)}@example.com`, role: 'VIEWER' }).expect(201);
      await http.delete(`${API}/partner/team/invites/${inv.body.id}`).set(auth(owner.token)).expect(204);
      await http.post(`${API}/partner/team/accept`).send({ token: inv.body.token, name: 'Gone', password: 'Viewer#12345' }).expect(404);
    });
  });

  describe('notifications (K24)', () => {
    it('shows an unread count, marks one or all as read per person, and never leaks across partners', async () => {
      const p = await newPartner();
      const other = await newPartner();
      const bell = t.app.get((await import('./application/partner-notifications.service')).PartnerNotificationsService);
      await bell.notify(p.id, { kind: 'confirmation.requested', title: 'New booking to confirm', link: '/requests' });
      await bell.notify(p.id, { kind: 'kyc.rejected', title: 'PAN document rejected', body: 'Blurry', link: '/account' });
      await bell.notify(other.id, { kind: 'x', title: 'Not yours' });

      const list = await http.get(`${API}/partner/notifications`).set(auth(p.token)).expect(200);
      expect(list.body.unreadCount).toBe(2);
      expect(list.body.items.map((i: any) => i.title)).not.toContain('Not yours');
      expect(list.body.items[0]).toMatchObject({ read: false });

      const first = list.body.items[0];
      await http.post(`${API}/partner/notifications/${first.id}/read`).set(auth(p.token)).expect(204);
      await http.post(`${API}/partner/notifications/${first.id}/read`).set(auth(p.token)).expect(204); // idempotent
      const after = await http.get(`${API}/partner/notifications`).set(auth(p.token)).expect(200);
      expect(after.body.unreadCount).toBe(1);
      expect(after.body.items.find((i: any) => i.id === first.id).read).toBe(true);
      expect((await http.get(`${API}/partner/notifications?unreadOnly=true`).set(auth(p.token))).body.items).toHaveLength(1);

      await http.post(`${API}/partner/notifications/${first.id}/read`).set(auth(other.token)).expect(404); // someone else's
      const all = await http.post(`${API}/partner/notifications/read-all`).set(auth(p.token)).expect(200);
      expect(all.body.marked).toBe(1);
      expect((await http.get(`${API}/partner/notifications`).set(auth(p.token))).body.unreadCount).toBe(0);
    });

    it('tells the partner when ops reviews a KYC document, and drops links that leave the portal', async () => {
      const p = await newPartner();
      const sub = await http.post(`${API}/partner/kyc`).set(auth(p.token)).send({ kind: 'GST', assetId: await readyAsset(p.id) }).expect(201);
      await http.post(`${API}/admin/partner-accounts/documents/${sub.body.id}/review`).set(auth(admin)).send({ verdict: 'REJECTED', note: 'Number unreadable' }).expect(200);
      const n = (await http.get(`${API}/partner/notifications`).set(auth(p.token))).body.items[0];
      expect(n).toMatchObject({ kind: 'kyc.rejected', body: 'Number unreadable', link: '/account' });

      const bell = t.app.get((await import('./application/partner-notifications.service')).PartnerNotificationsService);
      await bell.notify(p.id, { kind: 'x', title: 'Phish', link: 'https://evil.example/login' });
      await bell.notify(p.id, { kind: 'x', title: 'Phish2', link: '//evil.example' });
      const items = (await http.get(`${API}/partner/notifications`).set(auth(p.token))).body.items as any[];
      expect(items.find((i) => i.title === 'Phish').link).toBeNull();
      expect(items.find((i) => i.title === 'Phish2').link).toBeNull();
    });
  });
});
