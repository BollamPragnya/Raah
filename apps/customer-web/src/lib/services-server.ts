import "server-only";
import { publicGet } from "./public-api";
import type { ServiceMap } from "./service-routes";

/** Which services the business offers right now (cached a minute). Empty when the API cannot say, which shows everything. */
export async function getServices(): Promise<ServiceMap> {
  return (await publicGet<{ services: ServiceMap }>("site/services", 60))?.services ?? {};
}
