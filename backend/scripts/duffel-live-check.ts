import 'dotenv/config';
import { DuffelClient } from '../src/modules/supplier-adapters/infrastructure/duffel/duffel-client';
import { DuffelFlightSupplier } from '../src/modules/supplier-adapters/infrastructure/duffel/duffel-flight.supplier';
import { DuffelHotelSupplier } from '../src/modules/supplier-adapters/infrastructure/duffel/duffel-hotel.supplier';

const api = new DuffelClient({ apiKey: process.env.DUFFEL_API_KEY!, baseUrl: 'https://api.duffel.com', fxUrl: 'https://open.er-api.com/v6/latest/INR' });
const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);

async function main() {
  const f = new DuffelFlightSupplier(api);
  try {
    const offers = await f.search({ origin: 'LHR', destination: 'JFK', date: day(30), adults: 1, children: 0, infants: 0, cabin: 'ECONOMY' });
    console.log('FLIGHTS', offers.length, offers[0] && { ref: offers[0].offerRef, inr: offers[0].totalPaise / 100, seg: offers[0].outbound[0], refundable: offers[0].refundable, rules: offers[0].fareRules });
    const p = await f.price(offers[0]!.offerRef);
    console.log('REPRICE', p?.totalPaise);
    const b = await f.book(offers[0]!.offerRef, [{ type: 'ADT', title: 'mr', firstName: 'Test', lastName: 'Traveller', dob: '1990-01-01', gender: 'M' }], { email: 'test@example.com', phone: '+442080160509' });
    console.log('HOLD', b);
    console.log('TICKET', JSON.stringify(await f.ticket(b.pnr)));
    console.log('CANCEL', await f.cancel(b.pnr));
  } catch (e) { console.log('FLIGHT ERR', (e as Error).message); }

  const h = new DuffelHotelSupplier(api);
  try {
    const offers = await h.search({ destination: 'London', checkIn: day(30), checkOut: day(32), rooms: 1, adults: 2, children: 0 });
    console.log('HOTELS', offers.length, offers[0] && { name: offers[0].hotelName, inr: offers[0].totalPaise / 100 });
    const p = await h.price(offers[0]!.offerRef);
    console.log('HOTEL PRICE', p && { room: p.roomName, inr: p.totalPaise / 100, free: p.freeCancellationUntil, rules: p.fareRules });
  } catch (e) { console.log('HOTEL ERR', (e as Error).message); }
}
main();
