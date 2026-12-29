/**
 * Demo data for the B2B (franchise + white-label) feature:  npm run db:seed:b2b-demo
 *
 * Creates, for a LOCAL development database only:
 *   - a subscription plan (GROWTH)
 *   - ABC Travels (white-label): branches, team, customers, leads, branding, terms, wallet funds
 *   - AnytymFly Hyderabad (franchise): one branch, owner, an agent, a customer, a lead
 *   - Rahul Travel Agent (lead-based): owner, an agent, a customer, a lead, plus the partner markup rule (10%) and limit (20%)
 *   - one partner application waiting for review (Global Trip Solutions)
 *
 * Idempotent: running it again adds nothing that already exists. It refuses to run against anything but localhost,
 * and when NODE_ENV is production. Every demo login uses the password printed at the end.
 */
import { PrismaClient } from '@prisma/client';
import { config as loadEnv } from 'dotenv';
import { hashPassword } from '../src/common/crypto/hash';
import { uuid7 } from '../src/common/ids/uuid7';

loadEnv();
const prisma = new PrismaClient();
const PASSWORD = 'Demo#Pass12345';
const DAY = 86_400_000;

function assertLocal(): void {
  const url = process.env.DATABASE_URL ?? '';
  const host = (() => {
    try {
      return new URL(url).hostname;
    } catch {
      return '';
    }
  })();
  if (process.env.NODE_ENV === 'production' || !['localhost', '127.0.0.1', '::1', '[::1]'].includes(host)) {
    throw new Error(`Refusing to seed demo data: DATABASE_URL host is "${host || 'unknown'}" (only localhost, and never in production).`);
  }
}

async function user(email: string, name: string, phone: string): Promise<string> {
  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) return existing.id;
  const id = uuid7();
  await prisma.user.create({ data: { id, kind: 'TENANT', email, name, phone, roles: [], staff: { create: { passwordHash: await hashPassword(PASSWORD) } } } });
  return id;
}

async function member(tenantId: string, userId: string, role: string, branchId?: string): Promise<void> {
  await prisma.tenantMembership.upsert({ where: { tenantId_userId: { tenantId, userId } }, create: { id: uuid7(), tenantId, userId, role, branchId, status: 'ACTIVE' }, update: {} });
}

async function branch(tenantId: string, code: string, name: string, city: string): Promise<string> {
  const b = await prisma.branch.upsert({ where: { tenantId_code: { tenantId, code } }, create: { id: uuid7(), tenantId, code, name, city }, update: {} });
  return b.id;
}

/** A customer owned by this business, linked to a global traveller account (created if the phone is new). */
async function customer(tenantId: string, branchId: string, ownerId: string, name: string, phone: string, city: string): Promise<string> {
  const have = await prisma.tenantCustomer.findFirst({ where: { tenantId, phone }, select: { id: true } });
  if (have) return have.id;
  const acct = (await prisma.user.findUnique({ where: { phone }, select: { id: true } })) ?? (await prisma.user.create({ data: { id: uuid7(), kind: 'CUSTOMER', roles: ['CUSTOMER'], name, phone } }));
  const c = await prisma.tenantCustomer.create({ data: { id: uuid7(), tenantId, branchId, userId: acct.id, name, phone, city, ownerId, source: 'DEMO', consentAt: new Date() } });
  return c.id;
}

interface DemoLead { name: string; phone: string; source: string; service: string; destination: string; valueRupees: number; status: 'NEW' | 'ASSIGNED' | 'CONTACTED' | 'FOLLOW_UP' | 'INTERESTED' | 'QUOTATION_SENT' | 'LOST'; assignee?: string; lost?: string; followUpDays?: number }

async function lead(tenantId: string, branchId: string, createdBy: string, assigneeId: string | undefined, l: DemoLead): Promise<void> {
  if (await prisma.tenantLead.findFirst({ where: { tenantId, phone: l.phone }, select: { id: true } })) return;
  const id = uuid7();
  await prisma.tenantLead.create({
    data: { id, tenantId, branchId, name: l.name, phone: l.phone, source: l.source, serviceInterest: l.service, destination: l.destination, expectedValuePaise: l.valueRupees * 100, status: l.status, assigneeId, lostReason: l.lost, followUpAt: l.followUpDays ? new Date(Date.now() + l.followUpDays * DAY) : undefined, closedAt: l.status === 'LOST' ? new Date() : undefined, createdBy },
  });
  await prisma.tenantLeadActivity.create({ data: { id: uuid7(), tenantId, leadId: id, actorId: createdBy, kind: 'CREATED', meta: { source: l.source, demo: true } } });
  if (assigneeId) await prisma.tenantLeadActivity.create({ data: { id: uuid7(), tenantId, leadId: id, actorId: createdBy, kind: 'ASSIGN', meta: { to: assigneeId } } });
}

async function tenant(slug: string, name: string, type: 'FRANCHISE' | 'WHITE_LABEL' | 'LEAD_BASED'): Promise<string> {
  const t = await prisma.tenant.upsert({
    where: { slug },
    create: { id: uuid7(), slug, name, type, status: 'ACTIVE', activatedAt: new Date(), agreementAcceptedAt: new Date(), agreementVersion: 'v1' },
    update: {},
  });
  return t.id;
}

async function subscribe(tenantId: string, planId: string, interval: 'MONTHLY' | 'QUARTERLY' | 'ANNUAL', pricePaise: number): Promise<void> {
  if (await prisma.tenantSubscription.findUnique({ where: { tenantId }, select: { id: true } })) return;
  const start = new Date();
  await prisma.tenantSubscription.create({ data: { id: uuid7(), tenantId, planId, interval, status: 'ACTIVE', pricePaise, currentPeriodStart: start, currentPeriodEnd: new Date(start.getTime() + 30 * DAY) } });
}

/** Funds a wallet through the ledger (never by editing the balance directly). Safe to repeat: the reference is unique. */
async function fund(tenantId: string, paise: number, reference: string, note: string): Promise<void> {
  if (await prisma.tenantLedgerEntry.findUnique({ where: { reference }, select: { id: true } })) return;
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`INSERT INTO tenant_wallets ("tenantId", "balancePaise", "creditLimitPaise", "updatedAt") VALUES (${tenantId}::uuid, 0, 0, now()) ON CONFLICT ("tenantId") DO NOTHING`;
    const [w] = await tx.$queryRaw<Array<{ balance: bigint }>>`SELECT "balancePaise" AS balance FROM tenant_wallets WHERE "tenantId" = ${tenantId}::uuid FOR UPDATE`;
    const next = w!.balance + BigInt(paise);
    await tx.$executeRaw`UPDATE tenant_wallets SET "balancePaise" = ${next}, "updatedAt" = now() WHERE "tenantId" = ${tenantId}::uuid`;
    await tx.tenantLedgerEntry.create({ data: { id: uuid7(), tenantId, type: 'TOPUP', amountPaise: BigInt(paise), balanceAfter: next, reference, note } });
  });
}

async function main(): Promise<void> {
  assertLocal();

  // -- the plan both businesses are on -----------------------------------------------------------------------
  const plan = await prisma.subscriptionPlan.upsert({
    where: { code: 'GROWTH' },
    create: { id: uuid7(), code: 'GROWTH', name: 'Growth', description: 'Demo plan', monthlyPaise: 499_900, quarterlyPaise: 1_349_700, annualPaise: 4_999_000, entitlements: { maxBranches: 3, maxEmployees: 10 } },
    update: {},
  });

  // -- ABC Travels: a white-label business --------------------------------------------------------------------
  const abc = await tenant('abc-travels', 'ABC Travels', 'WHITE_LABEL');
  await subscribe(abc, plan.id, 'MONTHLY', 499_900);
  await prisma.tenantCommercialTerms.upsert({
    where: { tenantId: abc },
    create: { tenantId: abc, commissionBps: 500, serviceCommissionBps: { CRUISE: 800 }, markupShareBps: 3000, maxMarkupBps: 2000, payoutDelayDays: 0 },
    update: {},
  });
  await prisma.tenantBranding.upsert({
    where: { tenantId: abc },
    create: { tenantId: abc, displayName: 'ABC Travels', primaryColor: '#12355b', secondaryColor: '#e07a1f', websiteTitle: 'ABC Travels | Holidays made easy', websiteDescription: 'Family holidays, honeymoons and group tours from Hyderabad.', supportEmail: 'help@abctravels.example', supportPhone: '+919800000001', social: { instagram: 'https://www.instagram.com/abctravels/' }, footerText: 'IATA-accredited travel agent' },
    update: {},
  });
  if (process.env.TENANT_BASE_DOMAIN) {
    const hostname = `abc-travels.${process.env.TENANT_BASE_DOMAIN.toLowerCase()}`;
    await prisma.tenantDomain.upsert({ where: { tenantId_hostname: { tenantId: abc, hostname } }, create: { id: uuid7(), tenantId: abc, hostname, kind: 'SUBDOMAIN', status: 'ACTIVE', verificationToken: uuid7().replace(/-/g, ''), verifiedAt: new Date(), activatedAt: new Date() }, update: {} });
  }

  const abcOwner = await user('owner@abc-travels.demo', 'Asha Rao (ABC owner)', '+919800000011');
  const abcMgr = await user('manager@abc-travels.demo', 'Vikram Reddy (Hyderabad manager)', '+919800000012');
  const abcAgent = await user('agent@abc-travels.demo', 'Nina Shah (Hyderabad agent)', '+919800000013');
  const abcFinance = await user('finance@abc-travels.demo', 'Rohit Jain (finance)', '+919800000014');
  const hyd = await branch(abc, 'HYD-01', 'Hyderabad', 'Hyderabad');
  const blr = await branch(abc, 'BLR-01', 'Bengaluru', 'Bengaluru');
  await member(abc, abcOwner, 'OWNER');
  await member(abc, abcMgr, 'BRANCH_MANAGER', hyd);
  await member(abc, abcAgent, 'AGENT', hyd);
  await member(abc, abcFinance, 'FINANCE_MANAGER');

  await customer(abc, hyd, abcAgent, 'Meera Nair', '+919810000001', 'Hyderabad');
  await customer(abc, hyd, abcMgr, 'Arjun Mehta', '+919810000002', 'Secunderabad');
  await customer(abc, blr, abcOwner, 'Kavya Iyer', '+919810000003', 'Bengaluru');

  await lead(abc, hyd, abcAgent, abcAgent, { name: 'Ravi Kumar', phone: '+919820000001', source: 'PHONE', service: 'HOLIDAY', destination: 'Bali', valueRupees: 240_000, status: 'CONTACTED' });
  await lead(abc, hyd, abcAgent, abcAgent, { name: 'Sneha Patel', phone: '+919820000002', source: 'WEBSITE', service: 'HOLIDAY', destination: 'Goa', valueRupees: 85_000, status: 'FOLLOW_UP', followUpDays: 1 });
  await lead(abc, hyd, abcMgr, abcMgr, { name: 'Imran Khan', phone: '+919820000003', source: 'REFERRAL', service: 'CRUISE', destination: 'Singapore cruise', valueRupees: 310_000, status: 'QUOTATION_SENT' });
  await lead(abc, hyd, abcOwner, undefined, { name: 'Divya Menon', phone: '+919820000004', source: 'WALK_IN', service: 'EXPERIENCE', destination: 'Kerala backwaters', valueRupees: 60_000, status: 'NEW' });
  await lead(abc, blr, abcOwner, abcOwner, { name: 'Sanjay Gupta', phone: '+919820000005', source: 'WHATSAPP', service: 'HOLIDAY', destination: 'Dubai', valueRupees: 180_000, status: 'LOST', lost: 'Bought elsewhere' });
  await fund(abc, 1_000_000, 'demo-topup-abc', 'Demo opening balance (INR 10,000)');

  // -- AnytymFly Hyderabad: a franchise ------------------------------------------------------------------------
  const fr = await tenant('anytymfly-hyderabad', 'AnytymFly Hyderabad Franchise', 'FRANCHISE');
  await subscribe(fr, plan.id, 'ANNUAL', 4_999_000);
  await prisma.tenantCommercialTerms.upsert({ where: { tenantId: fr }, create: { tenantId: fr, commissionBps: 700, markupShareBps: 2000, maxMarkupBps: 1500 }, update: {} });
  const frOwner = await user('owner@anytymfly-hyd.demo', 'Suresh Babu (franchise owner)', '+919800000021');
  const frAgent = await user('agent@anytymfly-hyd.demo', 'Pooja Rao (franchise agent)', '+919800000022');
  const frBranch = await branch(fr, 'HYD-JB', 'Jubilee Hills', 'Hyderabad');
  await member(fr, frOwner, 'OWNER');
  await member(fr, frAgent, 'AGENT', frBranch);
  await customer(fr, frBranch, frAgent, 'Lakshmi Devi', '+919810000011', 'Hyderabad');
  await lead(fr, frBranch, frAgent, frAgent, { name: 'Harish Rao', phone: '+919820000011', source: 'WALK_IN', service: 'HOLIDAY', destination: 'Thailand', valueRupees: 150_000, status: 'INTERESTED' });
  await fund(fr, 250_000, 'demo-topup-fr', 'Demo opening balance (INR 2,500)');

  // -- Rahul Travel Agent: a lead-based partner (no subscription, no fee: it earns the markup it adds) -------------
  const ag = await tenant('rahul-travel-agent', 'Rahul Travel Agent', 'LEAD_BASED');
  await prisma.tenantCommercialTerms.upsert({ where: { tenantId: ag }, create: { tenantId: ag, maxMarkupBps: 2000 }, update: {} });
  const agOwner = await user('owner@rahul-agent.demo', 'Rahul Verma (agent owner)', '+919800000031');
  const agStaff = await user('agent@rahul-agent.demo', 'Divya Iyer (agent)', '+919800000032');
  const agBranch = await branch(ag, 'MAIN', 'Main office', 'Chennai');
  await member(ag, agOwner, 'OWNER');
  await member(ag, agStaff, 'AGENT', agBranch);
  await customer(ag, agBranch, agStaff, 'Priya Raman', '+919810000021', 'Chennai');
  await lead(ag, agBranch, agStaff, agStaff, { name: 'Kiran Shetty', phone: '+919820000021', source: 'WHATSAPP', service: 'HOLIDAY', destination: 'Bali', valueRupees: 120_000, status: 'INTERESTED' });
  // What AnytymFly adds for lead-based partners (10% of the supplier price), and the most a partner may add on top.
  if (!(await prisma.markupRule.findFirst({ where: { audience: 'LEAD_PARTNER', scope: 'GLOBAL', tenantId: null, effectiveTo: null } }))) {
    await prisma.markupRule.create({ data: { id: uuid7(), name: 'Partner markup (default)', audience: 'LEAD_PARTNER', scope: 'GLOBAL', kind: 'PERCENT', valueBps: 1000, effectiveFrom: new Date() } });
  }
  if (!(await prisma.partnerMarkupLimit.findFirst({ where: { tenantId: null, scope: 'DEFAULT', active: true } }))) {
    await prisma.partnerMarkupLimit.create({ data: { id: uuid7(), scope: 'DEFAULT', maxBps: 2000 } });
  }

  // -- an application waiting for you to review (Admin portal -> Partners -> Partner applications) ---------------
  if (!(await prisma.tenantApplication.findFirst({ where: { email: 'owner@globaltrip.example' } }))) {
    const app = await prisma.tenantApplication.create({
      data: {
        id: uuid7(), reference: 'TA-DEMO-0001', businessName: 'Global Trip Solutions', type: 'WHITE_LABEL', ownerName: 'Priya Sharma', email: 'owner@globaltrip.example', phone: '+919876500001',
        address: '12 MG Road', country: 'India', state: 'Karnataka', city: 'Bengaluru', registrationNumber: 'U63040KA2021PTC000123', gstin: '29ABCDE1234F1Z5',
        requestedSubdomain: 'globaltrip', requestedDomain: 'www.globaltripsolutions.example', description: 'Corporate and leisure travel desk for IT companies in Bengaluru.',
      },
    });
    await prisma.tenantApplicationEvent.create({ data: { id: uuid7(), applicationId: app.id, action: 'submitted' } });
  }

  console.log(`
Demo data ready. Every demo login uses the password:  ${PASSWORD}

Business sign-in (http://localhost:3001/business-login)
  ABC Travels (white-label)   owner@abc-travels.demo      OWNER           everything
                              manager@abc-travels.demo    BRANCH_MANAGER  Hyderabad branch only
                              agent@abc-travels.demo      AGENT           only their own leads / customers
                              finance@abc-travels.demo    FINANCE_MANAGER wallet, invoices, bookings (no leads)
  AnytymFly Hyderabad (franchise)
                              owner@anytymfly-hyd.demo    OWNER
                              agent@anytymfly-hyd.demo    AGENT
  Rahul Travel Agent (lead-based: no fee, earns its markup; sells through Quotations)
                              owner@rahul-agent.demo      OWNER
                              agent@rahul-agent.demo      AGENT

Staff side (your normal admin login): Partners -> Partner applications (one waiting: Global Trip Solutions),
Businesses (open ABC Travels), Subscription plans, Partner payouts.
`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
