// Fetch licensed, itinerary-related destination photos; retain attribution.
// Run from apps/customer-web: node scripts/source-holiday-photos.mjs
import { mkdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const sharp = createRequire(import.meta.url)('../../../backend/node_modules/sharp');

const locations = {
  bali: ['File:Tegallalang rice terraces SF0001.jpg', 'File:Tanah Lot Sunset.jpg', 'Mount Batur'],
  dubai: ['Dubai Marina', 'Burj Khalifa', 'Palm Jumeirah'],
  goa: ['Fort Aguada', 'Basilica of Bom Jesus', 'Colva'],
  maldives: ['File:Diamonds Thudufushi Beach and Water Villas, May 2017 -04.jpg', 'File:Maldives-resort-island.jpg', 'File:Landaa Giraavaru vue du ciel.JPG'],
  thailand: ['Wat Arun', 'Wat Pho', 'Phuket (city)'],
  switzerland: ['Chapel Bridge', 'Lauterbrunnen', 'Grindelwald'],
  singapore: ['Merlion Park', 'Gardens by the Bay', 'Sentosa'],
  kerala: ['Fort Kochi', 'Munnar', 'Alappuzha'],
};
const headers = { 'User-Agent': 'AnytymflyHolidayPhotos/1.0 (destination photo attribution)' };
const get = async url => { for (let n = 0; n < 5; n++) { const r = await fetch(url, { headers }); if (r.ok) return r; if (r.status !== 429) throw Error(`${r.status}: ${url}`); await new Promise(resolve => setTimeout(resolve, 8000 * (n + 1))); } throw Error(`Rate limited: ${url}`); };
const clean = html => (html ?? '').replace(/<[^>]+>/g, '').replaceAll('&amp;', '&').replaceAll('&#039;', "'").replaceAll('&quot;', '"').trim();
mkdirSync('public/images/holidays', { recursive: true });
const galleries = existsSync('src/lib/holiday-photos.json') ? JSON.parse(readFileSync('src/lib/holiday-photos.json', 'utf8')) : {};
if (galleries.bali?.some(p => p.alt === 'Uluwatu Temple')) galleries.bali = [];
if (galleries.maldives?.some(p => ['Maldives', 'Atolls of the Maldives'].includes(p.alt))) galleries.maldives = [];
for (const [destination, titles] of Object.entries(locations)) {
  galleries[destination] ??= [];
  for (const title of titles) {
    if (galleries[destination].some(p => p.alt === title)) continue;
    const query = new URLSearchParams({ action: 'query', format: 'json', prop: 'pageimages', piprop: 'thumbnail|name', pithumbsize: '1000', redirects: '1', titles: title });
    const data = title.startsWith('File:') ? null : await (await get(`https://en.wikipedia.org/w/api.php?${query}`)).json();
    const page = data ? Object.values(data.query.pages)[0] : { pageimage: title.slice(5), thumbnail: {} };
    if (!page.thumbnail || !page.pageimage) { console.log(`No photograph: ${title}`); continue; }
    const infoQuery = new URLSearchParams({ action: 'query', format: 'json', prop: 'imageinfo', iiprop: 'extmetadata|url', iiurlwidth: '1000', titles: `File:${page.pageimage}` });
    const info = await (await get(`https://commons.wikimedia.org/w/api.php?${infoQuery}`)).json();
    const image = Object.values(info.query.pages)[0].imageinfo?.[0];
    const meta = image?.extmetadata;
    const license = clean(meta?.LicenseShortName?.value);
    if (!meta || !/CC BY|CC0|Public domain/i.test(license) || /NC|ND/i.test(license)) { console.log(`Skipped unconfirmed license: ${title} (${license})`); continue; }
    const filename = `${destination}${destination === "bali" ? "-v2" : ""}-${galleries[destination].length + 1}.webp`;
    const bytes = Buffer.from(await (await get(page.thumbnail.source ?? image.thumburl)).arrayBuffer());
    await sharp(bytes).rotate().resize({ width: 1000, withoutEnlargement: true }).webp({ quality: 84 }).toFile(`public/images/holidays/${filename}`);
    galleries[destination].push({ id: filename, url: `/images/holidays/${filename}`, alt: title, caption: title.startsWith('File:') && destination === 'bali' ? ['Tegallalang rice terraces', 'Tanah Lot at sunset'][galleries[destination].length] : title.startsWith('File:') ? ['Maldives overwater villas', 'Maldives resort island', 'Maldives lagoon and beaches'][galleries[destination].length] + ' (destination inspiration)' : title, width: null, height: null, variants: [], author: clean(meta.Artist?.value), license, licenseUrl: meta.LicenseUrl?.value ?? 'https://creativecommons.org/publicdomain/mark/1.0/', source: image.descriptionurl, changes: 'Resized and converted to WebP; displayed cropped to fit.' });
    writeFileSync('src/lib/holiday-photos.json', JSON.stringify(galleries, null, 2) + '\n');
    console.log(`${destination}: ${title} (${license})`);
    await new Promise(resolve => setTimeout(resolve, 1500));
  }
  if (galleries[destination].length < 2) throw Error(`Need at least two licensed photos for ${destination}`);
}
writeFileSync('src/lib/holiday-photos.json', JSON.stringify(galleries, null, 2) + '\n');
writeFileSync('public/images/holidays/credits.json', JSON.stringify(galleries, null, 2) + '\n');
console.log('Saved all holiday galleries and credits.');
