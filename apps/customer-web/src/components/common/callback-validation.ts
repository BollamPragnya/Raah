import { isPossiblePhoneNumber, isValidPhoneNumber, parsePhoneNumber } from "react-phone-number-input/max";
import type { Country, Value } from "react-phone-number-input";

export const CALLBACK_NAME_MAX = 80;

/** Names are deliberately strict for this form: Unicode letters and spaces only. */
export function cleanCallbackName(value: string): string {
  return value.trim().replace(/\s+/gu, " ");
}

/** Live name entry: drops digits and symbols as they are typed or pasted, and caps the length. */
export function sanitiseNameInput(value: string): string {
  return value.replace(/[^\p{L}\p{M}\s]/gu, "").replace(/\s+/gu, " ").trimStart().slice(0, CALLBACK_NAME_MAX).replace(/[\uD800-\uDBFF]$/u, "");
}

/** Live whole-number entry: no signs, decimals or exponents. */
export function sanitiseWholeNumberInput(value: string, maxDigits = 15): string {
  return value.replace(/\D/gu, "").slice(0, maxDigits);
}

/** Country picker search matches names, ISO codes and calling codes such as +91. */
export function sanitiseCountrySearch(value: string): string {
  return value
    .replace(/[^\p{L}\p{M}\p{N}\s+'’.,()&-]/gu, "")
    .replace(/^[^\p{L}\p{N}+]+/u, "")
    .replace(/([^\p{L}\p{M}\p{N}\s])[^\p{L}\p{M}\p{N}\s]+/gu, "$1")
    .slice(0, 60);
}

export function callbackNameError(value: string): string | undefined {
  const name = cleanCallbackName(value);
  if (!name) return "Enter your name.";
  if (name.length > CALLBACK_NAME_MAX) return `Name must be ${CALLBACK_NAME_MAX} characters or fewer.`;
  if (!/^\p{L}[\p{L}\p{M}]*(?: \p{L}[\p{L}\p{M}]*)*$/u.test(name)) return "Use letters and spaces only.";
  return undefined;
}

export function callbackPhoneError(value: string): string | undefined {
  if (!value) return "Enter your mobile number.";
  if (!isPossiblePhoneNumber(value) || (value.startsWith("+91") && value.length !== 13)) return "Check the number length for the selected country.";
  if (!isValidPhoneNumber(value)) return "Enter a valid mobile number.";
  return undefined;
}

/** Converts a formatted paste to E.164; the selected country handles national-number pastes. */
export function normalisePastedPhone(value: string, country: Country = "IN"): Value | undefined {
  const phone = parsePhoneNumber(limitPhoneInput(value, country), country);
  return phone?.number as Value | undefined;
}

/** Keeps phone entry paste-friendly while allowing only digits and one leading plus. */
export function sanitisePhoneInput(value: string): string {
  const startsInternational = value.trimStart().startsWith("+");
  const digits = value.replace(/\D/gu, "");
  return `${startsInternational ? "+" : ""}${digits}`;
}

const indiaNational = (digits: string) => digits.replace(/^0+/u, "").slice(0, 10);

/** Blocks excess digits: India is 10 national digits (the metadata alone allows 13), anything else stops at the E.164 maximum. */
export function limitPhoneInput(value: string, country?: string): string {
  const clean = sanitisePhoneInput(value);
  if (clean.startsWith("+")) {
    const digits = clean.slice(1);
    return digits.startsWith("91") ? `+91${indiaNational(digits.slice(2))}` : `+${digits.slice(0, 15)}`;
  }
  if (country === "IN") {
    const national = clean.replace(/^0+/u, "");
    return indiaNational(national.length === 12 && national.startsWith("91") ? national.slice(2) : national);
  }
  return clean.slice(0, 15);
}

export function callbackEmailError(value: string): string | undefined {
  const email = value.trim();
  if (!email) return undefined;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/u.test(email) ? undefined : "Enter a valid email address.";
}

export function callbackTravellersError(value: string): string | undefined {
  const travellers = value.trim();
  if (!travellers) return "Enter the number of travellers.";
  if (!/^\d+$/u.test(travellers)) return "Enter a whole number from 1 to 100.";
  const count = Number(travellers);
  return count >= 1 && count <= 100 ? undefined : "Enter a whole number from 1 to 100.";
}

export function callbackDestinationError(value: string): string | undefined {
  return value.trim() ? undefined : "Enter where you would like to go.";
}
