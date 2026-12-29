import { AppError } from '../../../common/errors/app-error';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { createPrisma, fakeRedis, outbox, uid } from '../../../testing/integration-env';
import { InventoryService } from './inventory.service';

describe('InventoryService (PostgreSQL)', () => {
  let prisma: PrismaService;
  let inventory: InventoryService;

  beforeAll(async () => {
    prisma = await createPrisma();
    inventory = new InventoryService(prisma, outbox(), fakeRedis());
  });
  afterAll(async () => prisma.$disconnect());

  const newDeparture = (total: number, over: { date?: Date } = {}) =>
    inventory.createDeparture({
      itemType: 'PACKAGE',
      itemId: uid(),
      date: over.date ?? new Date(Date.now() + 30 * 86_400_000),
      total,
    });

  const capacity = async (departureId: string) => prisma.batchCapacity.findUniqueOrThrow({ where: { departureId } });

  it('never oversells under 40 concurrent buyers for 7 seats', async () => {
    const dep = await newDeparture(7);
    const results = await Promise.allSettled(Array.from({ length: 40 }, () => inventory.hold({ departureId: dep.id, qty: 1 })));
    const ok = results.filter((r) => r.status === 'fulfilled').length;
    const soldOut = results.filter((r) => r.status === 'rejected' && (r.reason as AppError).code === 'INV_SOLD_OUT').length;
    expect(ok).toBe(7);
    expect(soldOut).toBe(33);
    expect(await capacity(dep.id)).toMatchObject({ total: 7, held: 7, sold: 0 });
  }, 60_000);

  it('hold -> commit -> return moves seats held -> sold -> available', async () => {
    const dep = await newDeparture(5);
    const hold = await inventory.hold({ departureId: dep.id, qty: 3 });
    await inventory.commit(hold.id, uid());
    expect(await capacity(dep.id)).toMatchObject({ held: 0, sold: 3 });

    await inventory.returnSeats(hold.id, 1); // one traveller cancels
    expect(await capacity(dep.id)).toMatchObject({ sold: 2 });
    await inventory.returnSeats(hold.id); // the rest
    expect(await capacity(dep.id)).toMatchObject({ sold: 0 });
    await inventory.returnSeats(hold.id); // idempotent
    expect(await capacity(dep.id)).toMatchObject({ sold: 0 });
  });

  it('commit is idempotent for the same booking and rejects another booking', async () => {
    const dep = await newDeparture(2);
    const hold = await inventory.hold({ departureId: dep.id, qty: 2 });
    const bookingId = uid();
    await inventory.commit(hold.id, bookingId);
    await inventory.commit(hold.id, bookingId);
    expect(await capacity(dep.id)).toMatchObject({ held: 0, sold: 2 });
    await expect(inventory.commit(hold.id, uid())).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('release is idempotent and frees seats', async () => {
    const dep = await newDeparture(2);
    const hold = await inventory.hold({ departureId: dep.id, qty: 2 });
    expect(await inventory.release(hold.id)).toBe(true);
    expect(await inventory.release(hold.id)).toBe(false);
    expect(await capacity(dep.id)).toMatchObject({ held: 0 });
  });

  it('expiry job releases lapsed holds; a late payment re-acquires seats if still free', async () => {
    const dep = await newDeparture(2);
    const hold = await inventory.hold({ departureId: dep.id, qty: 2, ttlSeconds: 1 });
    await prisma.hold.update({ where: { id: hold.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await inventory.expireDueHolds()).toBeGreaterThanOrEqual(1);
    expect(await capacity(dep.id)).toMatchObject({ held: 0 });

    await inventory.commit(hold.id, uid()); // paid late, seats still free
    expect(await capacity(dep.id)).toMatchObject({ held: 0, sold: 2 });
  });

  it('a late payment fails when the seats were resold meanwhile', async () => {
    const dep = await newDeparture(1);
    const first = await inventory.hold({ departureId: dep.id, qty: 1, ttlSeconds: 1 });
    await prisma.hold.update({ where: { id: first.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await inventory.expireDueHolds();
    await inventory.hold({ departureId: dep.id, qty: 1 }); // someone else takes the seat
    await expect(inventory.commit(first.id, uid())).rejects.toMatchObject({ code: 'INV_SOLD_OUT' });
  });

  it('refuses to shrink below commitments and heals drift in the consistency job', async () => {
    const dep = await newDeparture(5);
    await inventory.hold({ departureId: dep.id, qty: 3 });
    await expect(inventory.resize(dep.id, 2)).rejects.toBeInstanceOf(AppError);

    await prisma.batchCapacity.update({ where: { departureId: dep.id }, data: { held: 5 } }); // simulate drift
    const report = await inventory.checkConsistency();
    expect(report.healed).toBeGreaterThanOrEqual(1);
    expect(await capacity(dep.id)).toMatchObject({ held: 3 });
  });

  it('emits low-stock and sold-out events exactly when crossing thresholds', async () => {
    const dep = await newDeparture(6); // lowThreshold 3
    await inventory.hold({ departureId: dep.id, qty: 2 }); // 4 left
    await inventory.hold({ departureId: dep.id, qty: 1 }); // 3 left -> LOW
    await inventory.hold({ departureId: dep.id, qty: 1 }); // 2 left, no new low event
    await inventory.hold({ departureId: dep.id, qty: 2 }); // 0 left -> SOLD OUT
    const events = await prisma.outboxEvent.findMany({ where: { aggregateId: dep.id }, orderBy: { id: 'asc' } });
    expect(events.map((e) => e.name)).toEqual(['inventory.low', 'inventory.soldout']);
  });

  it('rejects holds on closed or past departures', async () => {
    const closed = await newDeparture(5);
    await inventory.setStatus(closed.id, 'CLOSED');
    await expect(inventory.hold({ departureId: closed.id, qty: 1 })).rejects.toMatchObject({ code: 'INV_SOLD_OUT' });
    const past = await newDeparture(5, { date: new Date('2020-01-01') });
    await expect(inventory.hold({ departureId: past.id, qty: 1 })).rejects.toMatchObject({ code: 'INV_SOLD_OUT' });
  });
});
