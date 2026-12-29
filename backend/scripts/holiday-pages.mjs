// Maps each reference listing page to [place key, trip style]. Shared by the holiday seed scripts.
// Reference listing page -> [place key, trip style]
export const PAGE = {};
const tour = { Ladakh: 'ladakh', Spiti: 'spiti', Kashmir: 'kashmir', Kerala: 'kerala', Andaman: 'andaman', 'North East': 'north-east', Sikkim: 'sikkim', Meghalaya: 'meghalaya', Rajasthan: 'rajasthan', Himachal: 'himachal', Manali: 'manali', Uttarakhand: 'uttarakhand', Darjeeling: 'darjeeling', Europe: 'europe', Switzerland: 'switzerland', Italy: 'italy', France: 'france', Turkey: 'turkey', Iceland: 'iceland', USA: 'usa', Norway: 'norway', Finland: 'finland', Kenya: 'kenya', 'South Africa': 'south-africa', Japan: 'japan', Mauritius: 'mauritius', 'New Zealand': 'new-zealand', Egypt: 'egypt', Australia: 'australia', Dubai: 'dubai', Thailand: 'thailand', Singapore: 'singapore', Bali: 'bali', Vietnam: 'vietnam', Malaysia: 'malaysia', Maldives: 'maldives', Bhutan: 'bhutan', 'Sri Lanka': 'sri-lanka', Qatar: 'qatar' };
const LONG = new Set(['europe', 'switzerland', 'italy', 'france', 'turkey', 'iceland', 'usa', 'norway', 'finland', 'kenya', 'south-africa', 'japan', 'mauritius', 'new-zealand', 'egypt', 'australia']);
const SHORT = new Set(['dubai', 'thailand', 'singapore', 'bali', 'vietnam', 'malaysia', 'maldives', 'bhutan', 'sri-lanka', 'qatar']);
for (const [stem, key] of Object.entries(tour)) PAGE[`${stem} Tour Packages`] = [key, LONG.has(key) ? 'long' : SHORT.has(key) ? 'short' : 'tour'];
const honey = ['kerala', 'kashmir', 'andaman', 'sikkim', 'meghalaya', 'rajasthan', 'ladakh', 'munnar', 'manali', 'shimla', 'darjeeling', 'nainital', 'ooty', 'bali', 'maldives', 'europe', 'switzerland', 'paris', 'turkey', 'dubai', 'thailand', 'singapore', 'vietnam', 'malaysia', 'japan', 'greece', 'mauritius', 'seychelles'];
for (const key of honey) PAGE[`${key[0].toUpperCase()}${key.slice(1)} Honeymoon Packages`] = [key, 'honeymoon'];
const fam = { Kerala: 'kerala', Kashmir: 'kashmir', Andaman: 'andaman', Rajasthan: 'rajasthan', Sikkim: 'sikkim', Meghalaya: 'meghalaya', Ladakh: 'ladakh', Himachal: 'himachal', Manali: 'manali', Shimla: 'shimla', Uttarakhand: 'uttarakhand', Darjeeling: 'darjeeling', Ooty: 'ooty' };
for (const [stem, key] of Object.entries(fam)) PAGE[`${stem} Family Packages`] = [key, 'family'];
Object.assign(PAGE, {
  'Ladakh Bike Trip Packages': ['ladakh-bike', 'trending'], 'Spiti Bike Trip Packages': ['spiti-bike', 'trending'], 'Kaziranga Tour Packages': ['kaziranga', 'trending'],
  'South India Tour Packages': ['south-india', 'trending'], 'Golden Triangle Tour Packages': ['golden-triangle', 'trending'], 'Shimla Manali Tour Packages': ['shimla-manali', 'trending'],
  'Disney Cruise Singapore': ['sg-cruise', 'trending'], 'Masai Mara Tour Packages': ['masai-mara', 'trending'], 'Scandinavia Tour Packages': ['scandinavia', 'trending'], 'Africa Tour Packages': ['africa', 'trending'],
  'Philippines Tour Packages': ['philippines', 'trending'], 'Seychelles Tour Packages': ['seychelles-island', 'trending'], 'Singapore Malaysia Thailand Tour Packages': ['sg-my-th', 'trending'],
  'Singapore And Malaysia Tour Packages': ['sg-my', 'trending'], 'Abu Dhabi Tour Packages': ['abu-dhabi', 'trending'],
});
