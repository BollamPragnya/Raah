/** Local demo fixtures only. Re-running preserves existing fixtures and adds no duplicates. */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chooseDemoDatabase } = require('../dist/testing/demo-database.js');
const selected = await chooseDemoDatabase({ ...process.env, DEMO_ENV_DATABASE_URL: process.env.DATABASE_URL });
const target = new URL(selected.url);
if (!['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) || !target.pathname.endsWith('_demo')) throw new Error('This seed only runs against a local database ending in _demo.');
const db = new PrismaClient({ datasources: { db: { url: selected.url } } });
const id = key => { const s = createHash('sha256').update(`admin-sample-v1:${key}`).digest('hex'); return `${s.slice(0,8)}-${s.slice(8,12)}-4${s.slice(13,16)}-a${s.slice(17,20)}-${s.slice(20,32)}`; };
const names = ['Rohan Sharma','Priya Kapoor','Arjun Mehta','Ananya Rao','Vikram Singh','Sneha Nair','Aditya Joshi','Meera Iyer','Rahul Verma','Kavya Reddy','Karan Patel','Nisha Gupta','Siddharth Das','Pooja Menon','Aarav Shah'];
const destinations = ['Goa','Kerala','Bali','Dubai','Maldives','Himachal Pradesh','Andaman Islands','Singapore','Thailand','Rajasthan','Switzerland','Vietnam','Sikkim','Sri Lanka','Kashmir'];
const statuses = ['CONFIRMED','COMPLETED','FULFILLED','PAYMENT_PENDING','CANCELLED','CONFIRMED','REFUNDED','EXPIRED','COMPLETED','CONFIRMED','FULFILLED','PAYMENT_PENDING','COMPLETED','CONFIRMED','CANCELLED'];
const leadStatuses = ['NEW','CONTACTED','QUOTED','NEW','WON','CONTACTED','LOST','QUOTED','NEW','CONTACTED','WON','NEW','QUOTED','LOST','CONTACTED'];
const now = Date.now(), day = 86400000;
try {
  const products = await db.package.findMany({ where: { status: 'PUBLISHED', deletedAt: null }, take: 15, orderBy: { title: 'asc' } });
  if (!products.length) throw new Error('Seed the demo catalogue first. No published packages found.');
  const result = await db.$transaction(async tx => {
    let addedLeads = 0, addedBookings = 0;
    for (let i=0; i<15; i++) {
      const email = `sample.traveller.${i+1}@example.test`, phone = `+919000009${String(i+1).padStart(3,'0')}`;
      const createdAt = new Date(now - (i % 14) * day - (i+1) * 3600000);
      const leadId = id(`lead-${i}`), ref = `AF-26-DEMO${String(i+1).padStart(2,'0')}`;
      if (!await tx.lead.findUnique({where:{id:leadId}})) {
        await tx.lead.create({ data: { id:leadId, name:`Demo ${names[i]}`, phone, email, source:['WEB_FORM','CALLBACK','MANUAL'][i%3], status:leadStatuses[i], destinationInterest:destinations[i], language:['English','Hindi','Telugu'][i%3], travellers:2+i%4, budgetPaise:(25000+i*7500)*100, notes:'Dummy admin preview record. Not a real customer enquiry.', createdAt, firstResponseAt:leadStatuses[i] === 'NEW' ? null : new Date(createdAt.getTime()+3600000) } });
        addedLeads++;
      }
      if (await tx.booking.findUnique({where:{ref}})) continue;
      const user = await tx.user.upsert({ where:{email}, update:{}, create:{id:id(`user-${i}`),name:`Demo ${names[i]}`,email,phone,roles:['CUSTOMER']} });
      const product = products[i%products.length], status = statuses[i], qty = 2+i%3;
      const unitPricePaise = product.basePricePaise, totalPaise = unitPricePaise * qty;
      const paid = ['CONFIRMED','COMPLETED','FULFILLED','REFUNDED'].includes(status);
      const start = new Date(now + (i+10)*day);
      const travelDate = ['COMPLETED','FULFILLED'].includes(status) ? new Date(now-(i+3)*day) : start;
      const [firstName,...last] = names[i].split(' ');
      await tx.booking.create({data:{id:id(`booking-${i}`),ref,userId:user.id,status,totalPaise,paidPaise:paid?totalPaise:0,refundedPaise:status==='REFUNDED'?totalPaise:0,contactPhone:phone,contactEmail:email,createdAt,confirmedAt:paid?createdAt:null,completedAt:status==='COMPLETED'?new Date(now-day):null,cancelledAt:status==='CANCELLED'?new Date():null,cancelReason:status==='CANCELLED'?'Demo cancellation':null,tripStartDate:travelDate,tripEndDate:new Date(travelDate.getTime()+product.durationNights*day),items:{create:{id:id(`item-${i}`),productType:'PACKAGE',productId:product.id,title:product.title,qty,unitPricePaise,totalPaise,status:['CONFIRMED','COMPLETED','FULFILLED'].includes(status)?status:['CANCELLED','REFUNDED','EXPIRED'].includes(status)?'CANCELLED':'PENDING',meta:{demo:true,seed:'admin-sample-v1'}}},travellers:{create:Array.from({length:qty},(_,j)=>({id:id(`traveller-${i}-${j}`),firstName:j===0?`Demo ${firstName}`:`Demo Guest ${j+1}`,lastName:last.join(' '),dob:new Date('1992-06-15'),status:'ACTIVE'}))}}});
      addedBookings++;
    }
    return {addedLeads,addedBookings};
  }, {timeout:60000});
  console.log(JSON.stringify({database:target.pathname.slice(1),...result,dummyLeads:await db.lead.count({where:{id:{in:Array.from({length:15},(_,i)=>id(`lead-${i}`))}}}),dummyBookings:await db.booking.count({where:{ref:{startsWith:'AF-26-DEMO'}}})},null,2));
} finally { await db.$disconnect(); }
