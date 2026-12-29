// Recreate the eight holidays requested from the reference image.
// Run from backend: node scripts/seed-reference-holidays.mjs
// Existing packages are preserved. No reviews or departure inventory are invented.
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

const holidays = [
  {
    slug: 'bali-bliss-beaches-culture', title: 'Bali Bliss – Beaches & Culture', destination: 'Bali', country: 'Indonesia', price: 52999, tags: ['Bestseller', 'Beach', 'Culture'], photo: 'photo-1537996194471-e657df975ab4',
    summary: 'Six days of Balinese temples, Ubud landscapes and relaxed beach time, with five nights on the island.',
    days: [
      ['Welcome to Bali', 'Arrive at Denpasar airport and transfer to your beach-area hotel. Check in, unwind after your journey and enjoy a relaxed evening by the coast.', ['Airport pickup', 'Hotel check-in', 'Beach walk at leisure']],
      ['Ubud arts and rice terraces', 'After breakfast, explore Ubud’s craft villages and market before continuing to the Tegallalang rice terraces. Return to your hotel in the evening.', ['Ubud art villages', 'Ubud market', 'Tegallalang rice terraces']],
      ['Kintamani and Tirta Empul', 'Travel inland for views of Mount Batur and Lake Batur from Kintamani. Visit Tirta Empul temple and learn about its water rituals; participation is optional.', ['Kintamani viewpoint', 'Lake Batur views', 'Tirta Empul temple']],
      ['South Bali and Uluwatu', 'Spend the morning at leisure, then explore the Bukit coast and Uluwatu temple. Stay for coastal sunset views when conditions permit.', ['Leisure morning', 'South-coast beach stop', 'Uluwatu temple']],
      ['Tanah Lot and beach time', 'Enjoy a slow morning by the beach before a visit to Tanah Lot for its coastal setting and temple viewpoints. Access depends on tides and local rules.', ['Beach leisure', 'Tanah Lot viewpoints', 'Local shopping']],
      ['Farewell Bali', 'Enjoy breakfast and check out. Transfer to Denpasar airport according to your flight schedule.', ['Breakfast', 'Hotel checkout', 'Airport drop-off']],
    ],
  },
  {
    slug: 'dubai-luxury-escape', title: 'Dubai Luxury Escape', destination: 'Dubai', country: 'United Arab Emirates', price: 64999, tags: ['Popular', 'Luxury', 'City'], photo: 'photo-1512453979798-5ea266f8880c',
    summary: 'A five-day Dubai escape combining city landmarks, desert scenery and waterfront evenings, with four hotel nights.',
    days: [
      ['Arrival in Dubai', 'Meet your transfer at Dubai airport and check into your hotel. Spend the evening exploring the nearby waterfront at your own pace.', ['Airport pickup', 'Hotel check-in', 'Waterfront leisure']],
      ['Old Dubai and Downtown', 'Discover Al Fahidi and the Creek area before visiting the gold and spice souks. Continue to Downtown for Dubai Mall and views of the Burj Khalifa from outside.', ['Al Fahidi district', 'Creek and souks', 'Downtown Dubai']],
      ['Desert safari evening', 'Enjoy a leisurely morning, followed by a shared desert excursion with dune driving and a camp dinner. Dune driving is optional and can be skipped in favour of a direct camp transfer arranged in advance.', ['Morning at leisure', 'Desert excursion', 'Camp dinner']],
      ['Palm Jumeirah and Dubai Marina', 'Explore Palm Jumeirah viewpoints and the Jumeirah coastline. Continue to Dubai Marina for a relaxed promenade walk and time for shopping.', ['Palm Jumeirah photo stops', 'Jumeirah coastline', 'Dubai Marina walk']],
      ['Departure from Dubai', 'Have breakfast, check out and transfer to the airport. Any remaining free time depends on your flight schedule.', ['Breakfast', 'Hotel checkout', 'Airport drop-off']],
    ],
  },
  {
    slug: 'goa-beach-holiday', title: 'Goa Beach Holiday', destination: 'Goa', country: 'India', price: 18999, tags: ['Great Deal', 'Beach', 'Family'], photo: 'photo-1512343879784-a960bf40e7f2',
    summary: 'Five days of Goan beaches, Portuguese-era heritage and unhurried coastal evenings, with four nights in Goa.',
    days: [
      ['Welcome to Goa', 'Arrive at the agreed Goa airport or railway station and transfer to your hotel. Spend the evening on a nearby beach at leisure.', ['Arrival transfer', 'Hotel check-in', 'Beach leisure']],
      ['North Goa beaches and forts', 'Explore Fort Aguada and the North Goa coast with stops around Candolim, Calangute and Baga. Beach activities and water sports are optional extras.', ['Fort Aguada', 'Candolim beach', 'Calangute and Baga']],
      ['Old Goa and Panaji', 'Visit the heritage churches of Old Goa, followed by Panaji’s Fontainhas quarter and the Mandovi riverfront. Respect dress codes at religious sites.', ['Old Goa churches', 'Fontainhas walk', 'Mandovi riverfront']],
      ['South Goa coastal day', 'Travel to South Goa for a relaxed day around Colva and Benaulim. Enjoy free time for swimming where safe, local cafés or simply relaxing by the sea.', ['Colva beach', 'Benaulim beach', 'Coastal leisure']],
      ['Departure from Goa', 'Have breakfast and check out before your transfer to the agreed airport or railway station.', ['Breakfast', 'Hotel checkout', 'Departure transfer']],
    ],
  },
  {
    slug: 'maldives-island-getaway', title: 'Maldives Island Getaway', destination: 'Maldives', country: 'Maldives', price: 124999, tags: ['Luxury', 'Beach', 'Honeymoon'], photo: 'photo-1514282401047-d79a71a590e8',
    summary: 'A four-day island retreat with three resort nights, turquoise lagoons and time to relax. Room category is confirmed in your quotation.',
    days: [
      ['Arrive in the Maldives', 'Arrive at Malé airport and connect with your scheduled shared speedboat transfer to the selected resort. Check in and settle into island life.', ['Airport meet-and-greet', 'Shared speedboat transfer', 'Resort check-in']],
      ['Lagoon and island leisure', 'Enjoy breakfast and a full day at the resort. Relax on the beach or explore the lagoon in designated safe areas; guided snorkelling and equipment hire can be arranged at extra cost.', ['Breakfast', 'Beach and pool time', 'Lagoon leisure']],
      ['Your island, your pace', 'Spend another day at leisure with time for beach walks and resort facilities. Spa treatments, sunset cruises and other excursions are optional and charged separately.', ['Resort breakfast', 'Island walk', 'Sunset by the beach']],
      ['Return to Malé', 'Check out after breakfast and take the scheduled shared speedboat to Malé airport. Transfer timing is coordinated with your resort and flight.', ['Breakfast', 'Resort checkout', 'Shared return speedboat']],
    ],
  },
  {
    slug: 'thailand-discovery', title: 'Thailand Discovery', destination: 'Thailand', country: 'Thailand', price: 61999, tags: ['Honeymoon', 'Beach', 'Culture'], photo: 'photo-1528181304800-259b08848526',
    summary: 'Discover Bangkok and Phuket over six days, with temples, island scenery and five hotel nights. The Bangkok–Phuket flight is quoted separately.',
    days: [
      ['Welcome to Bangkok', 'Arrive in Bangkok and transfer to your hotel. Enjoy a free evening to discover nearby markets and local food at your own expense.', ['Airport pickup', 'Hotel check-in', 'Evening at leisure']],
      ['Bangkok temples and riverside', 'Explore Wat Pho and Wat Arun, with time along the Chao Phraya riverside. Wear clothing appropriate for temple visits.', ['Wat Pho', 'Wat Arun', 'Riverside exploration']],
      ['Bangkok to Phuket', 'Check out and transfer to Bangkok airport for your separately booked Phuket flight. Meet your arrival transfer in Phuket and check into your beach-area hotel.', ['Bangkok airport transfer', 'Phuket arrival transfer', 'Beach-area check-in']],
      ['Phuket island excursion', 'Join a shared boat excursion to nearby island viewpoints and beaches, subject to weather and marine access. National park fees are payable separately where applicable.', ['Shared island boat excursion', 'Beach stops', 'Lunch on excursion']],
      ['Phuket Old Town and coast', 'Explore Phuket Old Town’s colourful streets and local shops, then stop at coastal viewpoints. Spend the rest of the day relaxing near your hotel.', ['Phuket Old Town', 'Coastal viewpoints', 'Beach leisure']],
      ['Departure from Phuket', 'Enjoy breakfast, check out and transfer to Phuket airport for your onward journey.', ['Breakfast', 'Hotel checkout', 'Airport drop-off']],
    ],
  },
  {
    slug: 'swiss-alps-getaway', title: 'Swiss Alps Getaway', destination: 'Switzerland', country: 'Switzerland', price: 149999, tags: ['Family Special', 'Family', 'Mountain'], photo: 'photo-1531366936337-7c912a4589a7',
    summary: 'Seven days through Lucerne, the Bernese Oberland and Zurich, with six hotel nights and scenic rail journeys.',
    days: [
      ['Arrival and transfer to Lucerne', 'Arrive at Zurich airport and take the arranged rail connection to Lucerne. Check in and enjoy a relaxed lakeside walk.', ['Zurich airport arrival', 'Rail to Lucerne', 'Lake promenade']],
      ['Lucerne heritage and lakeside', 'Explore Chapel Bridge, Lucerne Old Town and the Lion Monument. Spend the afternoon by Lake Lucerne with time for independent sightseeing.', ['Chapel Bridge', 'Old Town walk', 'Lion Monument']],
      ['Scenic rail to Interlaken', 'Check out and travel by scenic rail towards Interlaken. Settle into your hotel and explore the town between Lakes Thun and Brienz.', ['Scenic rail journey', 'Interlaken check-in', 'Town exploration']],
      ['Lauterbrunnen valley', 'Take a day trip to Lauterbrunnen for its village scenery and waterfall viewpoints. Mountain lifts and summit excursions can be added at extra cost.', ['Rail to Lauterbrunnen', 'Valley walk', 'Waterfall viewpoints']],
      ['Grindelwald alpine village', 'Visit Grindelwald and enjoy alpine village walks and mountain views. Optional cable-car rides depend on seasonal operations and are not included.', ['Grindelwald excursion', 'Village walks', 'Alpine viewpoints']],
      ['Return to Zurich', 'Travel by rail to Zurich, check in and explore the Old Town and lakefront. Enjoy your final evening at leisure.', ['Rail to Zurich', 'Old Town', 'Lake Zurich promenade']],
      ['Departure from Switzerland', 'Have breakfast and check out before the arranged rail transfer to Zurich airport.', ['Breakfast', 'Hotel checkout', 'Airport rail transfer']],
    ],
  },
  {
    slug: 'singapore-explorer', title: 'Singapore Explorer', destination: 'Singapore', country: 'Singapore', price: 56999, tags: ['Adventure', 'City', 'Family'], photo: 'photo-1525625293386-3f8f99389edd',
    summary: 'A four-day Singapore city break with three hotel nights, waterfront landmarks, gardens and Sentosa leisure.',
    days: [
      ['Welcome to Singapore', 'Arrive at Changi airport and transfer to your hotel. After check-in, spend the evening exploring your neighbourhood at leisure.', ['Airport pickup', 'Hotel check-in', 'Evening leisure']],
      ['City icons and Marina Bay', 'Explore Merlion Park, the Civic District and Chinatown. Continue to Marina Bay and the free outdoor areas of Gardens by the Bay; paid conservatories are optional.', ['Merlion Park', 'Chinatown', 'Marina Bay and outdoor gardens']],
      ['Sentosa island day', 'Transfer to Sentosa for beach walks and the island’s public areas. Theme parks, aquarium entry and paid attractions can be booked separately.', ['Sentosa return transfers', 'Island exploration', 'Beach leisure']],
      ['Departure from Singapore', 'Enjoy breakfast and check out. Transfer to Changi airport according to your flight schedule.', ['Breakfast', 'Hotel checkout', 'Airport drop-off']],
    ],
  },
  {
    slug: 'kerala-backwaters', title: 'Kerala Backwaters', destination: 'Kerala', country: 'India', price: 42999, tags: ['New', 'Nature', 'Family'], photo: 'photo-1602216056096-3b40cc0c9944',
    summary: 'Five days from Kochi to Munnar and Alleppey, including three hotel nights and one night aboard a houseboat.',
    days: [
      ['Kochi arrival and heritage', 'Arrive in Kochi and transfer to your hotel. Depending on arrival time, explore Fort Kochi’s lanes and the Chinese fishing-net waterfront.', ['Arrival transfer', 'Fort Kochi walk', 'Fishing-net waterfront']],
      ['Kochi to Munnar', 'After breakfast, travel to Munnar through hill-country scenery, with roadside waterfall stops when safe. Check into your hotel and enjoy the cool evening.', ['Drive to Munnar', 'Scenic stops', 'Hill hotel check-in']],
      ['Munnar tea country', 'Visit tea-country viewpoints, the Tea Museum when open and Mattupetty Dam. Museum closure days may require a change in visit order.', ['Tea landscapes', 'Tea Museum', 'Mattupetty Dam']],
      ['Alleppey houseboat stay', 'Drive to Alleppey and board your houseboat at the scheduled check-in time. Cruise the backwaters during permitted hours, enjoy onboard meals and spend the night moored.', ['Transfer to Alleppey', 'Backwater cruise', 'Houseboat lunch and dinner']],
      ['Backwaters to Kochi departure', 'Enjoy breakfast aboard, disembark and drive to Kochi airport or railway station. Plan a late departure to allow for the road transfer.', ['Houseboat breakfast', 'Disembarkation', 'Kochi departure transfer']],
    ],
  },
];

const prisma = new PrismaClient();
try {
  // This script is deliberately limited to the local development database.
  const url = new URL(process.env.DATABASE_URL ?? '');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Use this script only with a local development database.');
  await prisma.$transaction(async (tx) => {
    for (const h of holidays) {
      if (await tx.package.findUnique({ where: { slug: h.slug } })) {
        console.log(`Preserved existing package: ${h.title}`);
        continue;
      }
      const now = new Date();
      const mediaUrl = `https://images.unsplash.com/${h.photo}?auto=format&fit=crop&w=1400&q=85`;
      const media = await tx.media.upsert({ where: { key: mediaUrl }, update: {}, create: { id: randomUUID(), key: mediaUrl, mime: 'image/jpeg', status: 'READY', alt: `${h.destination} holiday scenery` } });
      const destinationSlug = h.destination.toLowerCase().replaceAll(' ', '-');
      const destination = await tx.destination.upsert({ where: { slug: destinationSlug }, update: {}, create: { id: randomUUID(), slug: destinationSlug, name: h.destination, country: h.country, summary: h.summary, status: 'PUBLISHED', publishedAt: now, heroMediaId: media.id } });
      const id = randomUUID();
      const exclusions = ['International and domestic flights', 'Visa fees', 'Personal expenses, tips and optional activities', 'Meals other than those specified', 'Peak-season supplements and mandatory destination charges, if applicable'];
      if (h.destination === 'Thailand') exclusions.push('Bangkok–Phuket flight and marine national park fees');
      if (h.destination === 'Switzerland') exclusions.push('Mountain railway supplements, cable cars and summit excursions');
      const inclusions = [`${h.days.length - 1} nights accommodation on twin-sharing basis`, 'Daily breakfast', 'Arrival and departure transfers as described', 'Sightseeing and transfers described in the itinerary'];
      if (h.destination === 'Maldives') inclusions[2] = 'Scheduled shared return speedboat transfers';
      if (h.destination === 'Switzerland') inclusions[2] = 'Second-class rail transfers on the described route';
      if (h.destination === 'Dubai') inclusions.push('Shared desert safari with camp dinner');
      if (h.destination === 'Thailand') inclusions.push('Shared island excursion with lunch, weather permitting');
      if (h.destination === 'Kerala') { inclusions[0] = '3 hotel nights and 1 houseboat night on twin-sharing basis'; inclusions.push('Lunch and dinner during the houseboat stay'); }
      await tx.package.create({ data: {
        id, slug: h.slug, title: h.title, summary: h.summary,
        description: `${h.summary} Starting price: INR ${h.price.toLocaleString('en-IN')} per person on twin-sharing basis. Accommodation, transfers and sightseeing follow the itinerary; exact hotels, room categories and dates are confirmed in your quotation. The itinerary may be reordered for weather, opening days or local conditions.`,
        destinationId: destination.id, durationDays: h.days.length, durationNights: h.days.length - 1,
        basePricePaise: h.price * 100, currency: 'INR', isInternational: h.country !== 'India', tags: h.tags,
        inclusions, exclusions, heroMediaId: media.id, gallery: [{ mediaId: media.id, caption: `${h.destination} destination inspiration` }],
        highlights: h.days.slice(1, -1).map(([name, description]) => ({ name, description, mediaId: media.id })),
        status: 'PUBLISHED', publishedAt: now,
        days: { create: h.days.map(([title, description, activities], index) => ({ id: randomUUID(), dayNumber: index + 1, title, description, activities: activities.map(title => ({ title })) })) },
      } });
      for (const [entityType, entityId, slug] of [['destination', destination.id, destination.slug], ['package', id, h.slug]]) {
        await tx.outboxEvent.create({ data: { id: randomUUID(), name: 'catalogue.published', aggregateType: entityType, aggregateId: entityId, payload: { entityType, entityId, slug } } });
      }
      console.log(`Created: ${h.title} | ${h.days.length}D/${h.days.length - 1}N | INR ${h.price} | ${h.days.length} itinerary days`);
    }
  }, { timeout: 30000 });
  const packages = await prisma.package.findMany({ where: { slug: { in: holidays.map(h => h.slug) } }, include: { _count: { select: { days: true } } } });
  for (const p of packages) {
    if (p.status !== 'PUBLISHED' || p._count.days !== p.durationDays) throw new Error(`Incomplete holiday: ${p.title}`);
  }
  console.log(`Verified ${packages.length} published holidays with complete daily itineraries.`);
} finally {
  await prisma.$disconnect();
}
