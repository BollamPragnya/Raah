import 'dotenv/config';
import { DuffelClient } from '../src/modules/supplier-adapters/infrastructure/duffel/duffel-client';
import { DuffelFlightSupplier } from '../src/modules/supplier-adapters/infrastructure/duffel/duffel-flight.supplier';
const api = new DuffelClient({ apiKey: process.env.DUFFEL_API_KEY!, baseUrl: 'https://api.duffel.com', fxUrl: 'https://open.er-api.com/v6/latest/INR' });
const date = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
new DuffelFlightSupplier(api).search({ origin: 'LHR', destination: 'JFK', date, adults: 1, children: 0, infants: 0, cabin: 'ECONOMY' }).then((o) => {
  console.log(`\nFETCHED ${o.length} flights for LHR->JFK on ${date}`);
  console.table(o.slice(0, 8).map((x) => ({ ref: x.offerRef, flight: x.outbound[0]!.flightNumber, dep: x.outbound[0]!.departAt.slice(0, 16), inr: x.totalPaise / 100, refundable: x.refundable })));
});
