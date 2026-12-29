import { createPrisma } from '../../../testing/integration-env';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { InvoiceService } from './invoice.service';

describe('invoice numbering (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: InvoiceService;
  const fy = `T${Date.now() % 100000}`; // isolated sequence per run

  beforeAll(async () => {
    prisma = await createPrisma();
    service = new InvoiceService(prisma, undefined as never, undefined as never, undefined as never, undefined as never, undefined as never, undefined as never, undefined as never);
  });
  afterAll(async () => prisma.$disconnect());

  it('issues strictly 1..N with no gaps or duplicates under concurrency', async () => {
    const numbers = await Promise.all(Array.from({ length: 30 }, () => prisma.inTransaction((tx) => service.nextNumber(tx, 'INVOICE', fy))));
    expect([...numbers].sort((a, b) => a - b)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
  }, 60_000);

  it('does not burn a number when the invoice transaction rolls back (gap-free)', async () => {
    const before = await prisma.inTransaction((tx) => service.nextNumber(tx, 'INVOICE', `${fy}-rb`));
    await expect(
      prisma.inTransaction(async (tx) => {
        await service.nextNumber(tx, 'INVOICE', `${fy}-rb`);
        throw new Error('invoice creation failed');
      }),
    ).rejects.toThrow('invoice creation failed');
    const after = await prisma.inTransaction((tx) => service.nextNumber(tx, 'INVOICE', `${fy}-rb`));
    expect(after).toBe(before + 1);
  });

  it('keeps invoice and credit-note series separate', async () => {
    const inv = await prisma.inTransaction((tx) => service.nextNumber(tx, 'INVOICE', `${fy}-sep`));
    const cn = await prisma.inTransaction((tx) => service.nextNumber(tx, 'CREDIT_NOTE', `${fy}-sep`));
    expect([inv, cn]).toEqual([1, 1]);
  });
});
