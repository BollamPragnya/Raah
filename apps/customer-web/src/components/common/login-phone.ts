import examples from "libphonenumber-js/examples.mobile.json";
import { AsYouType, getCountryCallingCode, getExampleNumber, isSupportedCountry, parsePhoneNumberFromString, validatePhoneNumberLength, type CountryCode } from "libphonenumber-js/max";
import { countryName } from "@/lib/countries";
import { limitPhoneInput, sanitisePhoneInput } from "./callback-validation";

export const LOGIN_FIRST_DIGIT_ERROR = "Indian mobile numbers start with 6, 7, 8 or 9.";
const FULL_NUMBER_ERROR = "Enter the full number, starting with + and the country code.";
const E164_MAX_LENGTH = 16;

/** Placeholders chosen by the business; every other country uses the library's example mobile number. */
const PLACEHOLDER_DIGITS: Partial<Record<CountryCode, string>> = { IN: "9876543210", US: "2025550123", CA: "4165550123", GB: "7700900123", AE: "501234567", AU: "412345678" };

const known = (country?: string): CountryCode | undefined => (country && isSupportedCountry(country) ? (country as CountryCode) : undefined);
const onlyDigits = (value: string) => value.replace(/\D/gu, "");
const tooLong = (value: string, country?: CountryCode) => validatePhoneNumberLength(value, country) === "TOO_LONG";

/** The "+91" shown beside the field; undefined for dropdown entries that have no dialling data (for example Antarctica). */
export function loginCallingCode(country?: string): string | undefined {
  const code = known(country);
  return code && `+${getCountryCallingCode(code)}`;
}

/** The country's international grouping, without the code the form shows beside the field: "202 555 0123", "50 123 4567". */
function formatNational(digits: string, country: CountryCode): string {
  const code = getCountryCallingCode(country);
  return new AsYouType().input(`+${code}${digits}`).replace(new RegExp(`^\\+${code}\\s*`, "u"), "");
}

/** What the field shows for an entry: national digits grouped for the country, or a "+..." number as typed. */
export function formatLoginPhone(entry: string, country?: string): string {
  if (!entry) return "";
  if (entry.startsWith("+")) return new AsYouType().input(entry);
  const code = known(country);
  return code ? formatNational(entry, code) : entry;
}

export function loginPhonePlaceholder(country?: string): string {
  const code = known(country);
  if (!code) return "+ country code and number";
  return formatNational(PLACEHOLDER_DIGITS[code] ?? getExampleNumber(code, examples)?.nationalNumber ?? "", code);
}

function readIndianDigits(typed: string): { phone: string; blocked: boolean } {
  let digits = typed;
  // A code pasted twice ("91 91 98765 43210") must not be cut down to a different number.
  while (digits.replace(/^0+/u, "").length > 10 && digits.replace(/^0+/u, "").startsWith("91")) digits = digits.replace(/^0*91/u, "");
  const limited = limitPhoneInput(digits, "IN");
  return { phone: limited.replace(/^[0-5]+/u, ""), blocked: !!digits && !/^0*[6-9]/u.test(limited || digits) };
}

/**
 * Valid, and as many digits typed as the country's mobile numbers have. Short local numbers (7 digits in Bermuda) are
 * valid too, and the parser expands them to full length, so this counts what was typed: a mobile carries on past them.
 */
function isComplete(entry: string, country?: CountryCode): boolean {
  const phone = parsePhoneNumberFromString(entry, country);
  if (!phone?.isValid() || !phone.country) return false;
  const typed = onlyDigits(entry).length - (entry.startsWith("+") ? phone.countryCallingCode.length : 0);
  return typed >= (getExampleNumber(phone.country, examples)?.nationalNumber.length ?? Infinity);
}

/** Blocks excess digits: past the numbering plan's maximum, or past a complete number when the extra digit would stop it being one. */
function limitLength(entry: string, country?: CountryCode): string {
  let limited = entry.slice(0, E164_MAX_LENGTH);
  while (limited && tooLong(limited, country)) limited = limited.slice(0, -1);
  if (isComplete(limited, country)) return limited;
  for (let end = limited.length - 1; end > 0; end--) if (isComplete(limited.slice(0, end), country)) return limited.slice(0, end);
  return limited;
}

/** Drops a calling code pasted without its plus ("447911123456"), but only when the rest is what the library reads as the number. */
function withoutCallingCode(digits: string, country: CountryCode): string {
  const code = getCountryCallingCode(country);
  if (!digits.startsWith(code)) return digits;
  const rest = digits.slice(code.length);
  return parsePhoneNumberFromString(digits, country)?.nationalNumber === rest ? rest : digits;
}

/** Drops a trunk prefix ("07911" in the UK, "1202" in the USA). The library also expands short local numbers, so only a shorter ending of what was typed counts. */
function withoutTrunkPrefix(digits: string, country: CountryCode): string {
  const typed = new AsYouType(country);
  typed.input(digits);
  const national = typed.getNumber()?.nationalNumber;
  return national && digits.endsWith(national) ? national : digits;
}

/**
 * Cleans what was typed or pasted into the entry the form keeps: national digits for the selected country, or a "+..."
 * number for any other country, since someone can pay in one country's currency with a phone from another.
 * `blocked` says a first digit India does not allow was dropped.
 */
export function readLoginPhone(value: string, country?: string): { phone: string; blocked: boolean } {
  const code = known(country);
  const clean = sanitisePhoneInput(value);
  const entry = !code && clean && !clean.startsWith("+") ? `+${clean}` : clean;

  if (entry.startsWith("+")) {
    const callingCode = code && getCountryCallingCode(code);
    const digits = entry.slice(1);
    if (!callingCode || !digits.startsWith(callingCode)) {
      if (digits.startsWith("91")) {
        const india = readIndianDigits(digits.slice(2));
        return { phone: `+91${india.phone}`, blocked: india.blocked };
      }
      return { phone: limitLength(entry), blocked: false };
    }
    return readLoginPhone(digits.slice(callingCode.length), country);
  }
  if (code === "IN") return readIndianDigits(entry);
  return { phone: code ? limitLength(withoutTrunkPrefix(withoutCallingCode(entry, code), code), code) : entry, blocked: false };
}

/**
 * A "+..." entry once the library can tell its country, so the selector can follow it and the code is not shown twice.
 * Countries with no dialling data keep the full number, since that is the only way to enter one for them.
 */
export function resolveLoginEntry(entry: string, country?: string): { country: string; phone: string } | undefined {
  if (!entry.startsWith("+") || !known(country)) return undefined;
  const typed = new AsYouType();
  typed.input(entry);
  const found = typed.getCountry();
  return found ? { country: found, phone: typed.getNumber()?.nationalNumber ?? "" } : undefined;
}

/** Keeps the number when the dropdown changes: digits stay and regroup, and a dropdown entry with no dialling data takes the full number instead. */
export function switchLoginCountry(entry: string, from: string | undefined, to: string): string {
  if (!entry) return "";
  if (entry.startsWith("+")) {
    const callingCode = loginCallingCode(to);
    return callingCode && entry.startsWith(callingCode) ? entry.slice(callingCode.length) : entry;
  }
  if (known(to)) return entry;
  const previous = known(from);
  return previous ? parsePhoneNumberFromString(entry, previous)?.number ?? `+${getCountryCallingCode(previous)}${entry}` : entry;
}

/** The E.164 number the OTP API receives. */
export function loginPhoneE164(entry: string, country?: string): string | undefined {
  return parsePhoneNumberFromString(entry, entry.startsWith("+") ? undefined : known(country))?.number;
}

const LANDLINE_TYPES = new Set(["FIXED_LINE", "TOLL_FREE", "PREMIUM_RATE", "SHARED_COST", "VOICEMAIL", "PAGER"]);

export function loginPhoneError(entry: string, country?: string): string | undefined {
  const phone = entry.trim();
  if (!phone) return "Enter your mobile number.";
  const international = phone.startsWith("+");
  if (phone.startsWith("+91") || (country === "IN" && !international)) {
    const national = onlyDigits(phone.replace(/^\+91/u, ""));
    if (!/^[6-9]/u.test(national)) return national ? LOGIN_FIRST_DIGIT_ERROR : "Enter a 10-digit mobile number.";
    return /^[6-9]\d{9}$/u.test(national) ? undefined : "Enter a 10-digit mobile number.";
  }
  const code = known(country);
  if (!international && !code) return FULL_NUMBER_ERROR;
  const parsed = parsePhoneNumberFromString(phone, international ? undefined : code);
  const place = parsed?.country ?? code;
  const label = place ? countryName(place) : "this country";
  const length = validatePhoneNumberLength(phone, international ? undefined : code);
  if (length === "TOO_SHORT") return `This number is too short for ${label}.`;
  if (length === "TOO_LONG") return `This number is too long for ${label}.`;
  if (length === "INVALID_COUNTRY" || length === "NOT_A_NUMBER") return international ? FULL_NUMBER_ERROR : `Enter a valid mobile number for ${label}.`;
  if (!parsed?.isValid()) return `Enter a valid mobile number for ${label}.`;
  return LANDLINE_TYPES.has(parsed.getType() ?? "") ? "Enter a mobile number so we can text your code." : undefined;
}

const digitsBefore = (value: string, position: number) => onlyDigits(value.slice(0, position)).length;

/**
 * Applies an edit from the field. A deleted space or bracket would simply come back when the number regroups, so that
 * removes the digit beside it. `caret` is how many digits sit before the cursor, or undefined at the end of the text.
 */
export function editLoginPhone(typed: string, shown: string, position: number, forward: boolean): { value: string; caret?: number } {
  const digits = onlyDigits(typed);
  let caret = digitsBefore(typed, position);
  let value = typed;
  if (typed.length < shown.length && digits && digits === onlyDigits(shown)) {
    const removed = forward ? caret : caret - 1;
    if (removed >= 0 && removed < digits.length) {
      value = `${typed.trimStart().startsWith("+") ? "+" : ""}${digits.slice(0, removed)}${digits.slice(removed + 1)}`;
      caret = removed;
      return { value, caret: caret < onlyDigits(value).length ? caret : undefined };
    }
  }
  return { value, caret: position < typed.length ? caret : undefined };
}

/** The text position just after `digits` digits, used to put the cursor back after regrouping. */
export function caretAfterDigits(text: string, digits: number): number {
  let seen = 0;
  for (let i = 0; i < text.length; i++) {
    if (seen === digits) return i;
    if (/\d/u.test(text[i]!)) seen++;
  }
  return text.length;
}
