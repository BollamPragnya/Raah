import "server-only";
import { DEFAULT_COMMERCE, type Commerce } from "./commerce";
import { publicGet } from "./public-api";

/** The commerce settings for server components, cached five minutes. */
export async function getCommerce(): Promise<Commerce> {
  return (await publicGet<Commerce>("config/commerce", 60)) ?? DEFAULT_COMMERCE;
}
