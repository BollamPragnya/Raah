import englishCountryLabels from "react-phone-number-input/locale/en.json";

/** ISO 3166-1 alpha-2 codes, kept in step with the API's validation list (identity/domain/countries.ts). */
const CODES = `AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ
CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR
GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP
KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ
NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW
SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ
UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW`.split(/\s+/);

export const DEFAULT_COUNTRY = "IN";

const CODE_SET = new Set(CODES);

export const isCountryCode = (v: string | null | undefined): v is string => !!v && CODE_SET.has(v.toUpperCase());

/** Fixed English labels avoid browser/Node ICU differences during hydration. */
export function countryName(code: string): string {
  const normalized = code.toUpperCase();
  return (englishCountryLabels as Record<string, string>)[normalized] ?? normalized;
}

/** Every country as { code, name }, India first and the rest alphabetical by name. */
export function countryOptions(): Array<{ code: string; name: string }> {
  const all = CODES.map((code) => ({ code, name: countryName(code) }));
  all.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : a.code < b.code ? -1 : 1);
  const home = all.findIndex((c) => c.code === DEFAULT_COUNTRY);
  return home > 0 ? [all[home], ...all.slice(0, home), ...all.slice(home + 1)] : all;
}

/** Best guess from a BCP-47 language tag such as "en-GB"; falls back to India. */
export function guessCountry(languages: readonly string[] | undefined): string {
  for (const tag of languages ?? []) {
    const region = tag.split("-")[1]?.toUpperCase();
    if (isCountryCode(region)) return region;
  }
  return DEFAULT_COUNTRY;
}
