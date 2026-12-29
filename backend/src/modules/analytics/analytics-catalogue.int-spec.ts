/* eslint-disable @typescript-eslint/no-explicit-any */
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { hashPassword } from '../../common/crypto/hash';
import { uuid7 } from '../../common/ids/uuid7';
import { createTestApp, TestApp } from '../../testing/app-harness';

const API = '/api/v1';
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

/** K25: the analytics event catalogue (list, create, edit, enable) and its audit trail. */
describe('analytics event catalogue (full stack, real PostgreSQL)', () => {
  let t: TestApp;
  let http: ReturnType<typeof request>;
  let admin: string;
  let adminId: string;
  let ops: string;

  async function staff(roles: string[]) {
    const email = `staff-${randomUUID().slice(0, 8)}@example.com`;
    const id = uuid7();
    await t.prisma.user.create({ data: { id, kind: 'STAFF', email, name: 'Ops', roles: roles as any, staff: { create: { passwordHash: await hashPassword('Staff#12345678') } } } });
    const token = (await http.post(`${API}/auth/staff/login`).send({ email, password: 'Staff#12345678' }).expect(200)).body.accessToken as string;
    return { id, token };
  }

  const ingest = (name: string, props: Record<string, unknown>) =>
    http.post(`${API}/analytics/events`).send({ anonId: 'anon-1', consent: { analytics: true }, events: [{ name, props }] });

  beforeAll(async () => {
    t = await createTestApp();
    http = request(t.app.getHttpServer());
    const a = await staff(['ADMIN']);
    admin = a.token;
    adminId = a.id;
    ops = (await staff(['OPS_MANAGER'])).token;
  });
  afterAll(async () => t.close());

  it('lists built-in events as enabled and built in', async () => {
    const list = (await http.get(`${API}/admin/analytics/events`).set(auth(admin)).expect(200)).body as any[];
    expect(list.find((e) => e.name === 'purchase')).toMatchObject({ builtIn: true, enabled: true, version: 1 });
  });

  it('creates a custom event that ingestion then accepts, with the change audited', async () => {
    const name = `quote_requested_${randomUUID().slice(0, 6).replace(/-/g, '')}`;
    const created = await http.post(`${API}/admin/analytics/events`).set(auth(admin)).send({ name, properties: { destination: { type: 'string', required: true, maxLength: 60 }, party_size: { type: 'number' } } }).expect(201);
    expect(created.body).toMatchObject({ name, version: 1, builtIn: false, enabled: true });

    const ok = await ingest(name, { destination: 'Goa', party_size: 4 });
    expect(ok.body.accepted).toBe(1);
    const bad = await ingest(name, { party_size: 4 });
    expect(bad.body.rejected[0].violations).toEqual([{ prop: 'destination', problem: 'required' }]);

    const rows = await t.prisma.auditLog.findMany({ where: { action: 'analytics.event.created', actorId: adminId } });
    expect(rows.find((r) => (r.after as any)?.name === name)).toBeTruthy();
  });

  it('edits a custom event, and the edit is audited with before and after', async () => {
    const name = `edit_me_${randomUUID().slice(0, 6).replace(/-/g, '')}`;
    await http.post(`${API}/admin/analytics/events`).set(auth(admin)).send({ name, properties: { a: { type: 'string' } } }).expect(201);
    const edited = await http.put(`${API}/admin/analytics/events/${name}/1`).set(auth(admin)).send({ properties: { a: { type: 'string' }, b: { type: 'boolean' } } }).expect(200);
    expect(Object.keys(edited.body.props)).toEqual(['a', 'b']);
    expect((await ingest(name, { a: 'x', b: true })).body.accepted).toBe(1);
    const audit = (await t.prisma.auditLog.findMany({ where: { action: 'analytics.event.updated', actorId: adminId } })).find((r) => (r.after as any)?.name === name);
    expect((audit!.before as any).props).toEqual({ a: { type: 'string' } });
    expect(Object.keys((audit!.after as any).props)).toEqual(['a', 'b']);
  });

  it('switches events off and on: ingestion drops a disabled event, built-ins included', async () => {
    const name = `toggle_${randomUUID().slice(0, 6).replace(/-/g, '')}`;
    await http.post(`${API}/admin/analytics/events`).set(auth(admin)).send({ name, properties: { a: { type: 'string' } } }).expect(201);
    expect((await http.put(`${API}/admin/analytics/events/${name}/1`).set(auth(admin)).send({ enabled: false }).expect(200)).body.enabled).toBe(false);
    expect((await ingest(name, { a: 'x' })).body.rejected[0].violations[0].problem).toMatch(/unknown event/);
    expect((await http.put(`${API}/admin/analytics/events/${name}/1`).set(auth(admin)).send({ enabled: true }).expect(200)).body.enabled).toBe(true);
    expect((await ingest(name, { a: 'x' })).body.accepted).toBe(1);

    // a built-in can be switched off and back on, but its contract cannot be edited
    await http.put(`${API}/admin/analytics/events/lead_submit/1`).set(auth(admin)).send({ enabled: false }).expect(200);
    expect((await ingest('lead_submit', { source: 'web' })).body.rejected).toHaveLength(1);
    await http.put(`${API}/admin/analytics/events/lead_submit/1`).set(auth(admin)).send({ properties: { x: { type: 'string' } } }).expect(409);
    await http.put(`${API}/admin/analytics/events/lead_submit/1`).set(auth(admin)).send({ enabled: true }).expect(200);
    expect((await ingest('lead_submit', { source: 'web' })).body.accepted).toBe(1);

    const actions = (await t.prisma.auditLog.findMany({ where: { actorId: adminId, action: { startsWith: 'analytics.event.' } } })).map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(['analytics.event.disabled', 'analytics.event.enabled']));
  });

  it('refuses a malformed schema, a built-in redefinition, an unknown event, and non-admins', async () => {
    await http.post(`${API}/admin/analytics/events`).set(auth(admin)).send({ name: 'bad_one', properties: { 'Not Valid': { type: 'string' } } }).expect(400);
    await http.post(`${API}/admin/analytics/events`).set(auth(admin)).send({ name: 'bad_two', properties: { a: { type: 'date' } } }).expect(400);
    await http.post(`${API}/admin/analytics/events`).set(auth(admin)).send({ name: 'purchase', version: 1, properties: { a: { type: 'string' } } }).expect(409);
    await http.put(`${API}/admin/analytics/events/nope/1`).set(auth(admin)).send({ enabled: false }).expect(404);
    // ops can read the catalogue but not change it
    await http.get(`${API}/admin/analytics/events`).set(auth(ops)).expect(200);
    await http.post(`${API}/admin/analytics/events`).set(auth(ops)).send({ name: 'ops_try', properties: { a: { type: 'string' } } }).expect(403);
    await http.put(`${API}/admin/analytics/events/purchase/1`).set(auth(ops)).send({ enabled: false }).expect(403);
  });

  it('still accepts the original request shape (props)', async () => {
    const name = `legacy_${randomUUID().slice(0, 6).replace(/-/g, '')}`;
    await http.post(`${API}/admin/analytics/events`).set(auth(admin)).send({ name, version: 1, props: { a: { type: 'string' } } }).expect(201);
  });
});
