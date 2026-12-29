import type { NextRequest } from "next/server";
import { FIRST_PAGE, MORE_PAGE, parseHolidayQuery } from "@/lib/holiday-filters";
import { loadHolidayPage } from "@/lib/holiday-search";

/**
 * The next holidays for the list on /search?type=package: the first FIRST_PAGE, then MORE_PAGE more each time "Load more"
 * is pressed. Takes the same filters as the page URL (plus `ids` for saved holidays, `page` and `pageSize`).
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const query = parseHolidayQuery((key) => params.get(key) ?? undefined);
  const pageSize = Number(params.get("pageSize")) === FIRST_PAGE ? FIRST_PAGE : MORE_PAGE;
  const page = Math.min(500, Math.max(1, Math.floor(Number(params.get("page"))) || 1));
  const result = await loadHolidayPage(query, page, pageSize);
  return Response.json(result, { status: result.unavailable ? 503 : 200, headers: { "cache-control": "no-store" } });
}
