// Read-only smoke check against the same API used by the website and mobile.
// Unlike widget fixtures, this catches pending migrations and an empty index.
const base = (process.env.CUSTOMER_API_URL ?? 'http://127.0.0.1:8000/api/v1').replace(/\/$/, '');

async function get(path) {
  const response = await fetch(`${base}/${path}`, { signal: AbortSignal.timeout(45_000) });
  if (!response.ok) throw new Error(`GET ${path}: HTTP ${response.status}. Check database migrations and API logs.`);
  return response.json();
}

try {
  const [home, search, commerce] = await Promise.all([
    get('home'), get('search?type=package&pageSize=2'), get('config/commerce'),
  ]);
  if (!(home.stats?.trips > 0)) throw new Error('Home has no published holidays. Check catalogue publication and migrations.');
  if (!(search.total > 0) || !search.hits?.length) throw new Error('Holiday search is empty. Check the search index before diagnosing the app UI.');
  if (!commerce.paymentEnabled?.includes('packages')) throw new Error('Holiday online booking is disabled in config/commerce.');
  const product = await get(`packages/${encodeURIComponent(search.hits[0].slug)}`);
  if (!product.id || !product.title) throw new Error('Holiday detail is missing its booking ID or title.');
  console.log(`PASS: Home HTTP 200, ${home.stats.trips} Home holidays, ${search.total} searchable holidays, holiday payments enabled, product detail reachable.`);
} catch (error) {
  console.error(`Catalogue check failed: ${error.message}${error.cause?.code ? ` (${error.cause.code})` : ''}`);
  process.exitCode = 1;
}
