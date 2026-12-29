import { getCountries, isValidPhoneNumber } from "react-phone-number-input/max";

const COUNTRIES = new Set<string>(getCountries());
const PERSON_NAME = /^(?=.*\p{L})[\p{L}\p{M} .'\u2019-]+$/u;
const EMAIL_LOCAL = /^[A-Z0-9]+(?:\.[A-Z0-9]+)*$/iu;
const EMAIL_DOMAIN_LABEL = /^[A-Z0-9]+$/iu;
const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/u;
const PROFILE_NAME_CHARACTER = /^[\p{L}\p{M} .'\u2019-]$/u;
const PROFILE_EMAIL_CHARACTER = /^[A-Z0-9.@]$/iu;

export function sanitiseProfileNameInput(value: string): string {
  return Array.from(value).filter((character) => PROFILE_NAME_CHARACTER.test(character)).slice(0, 100).join("");
}

export function sanitiseProfileEmailInput(value: string): string {
  let atSeen = false;
  const accepted: string[] = [];
  for (const character of Array.from(value)) {
    if (!PROFILE_EMAIL_CHARACTER.test(character)) continue;
    if (character === "@") {
      if (atSeen) continue;
      atSeen = true;
    }
    accepted.push(character);
    if (accepted.length === 254) break;
  }
  return accepted.join("");
}

/** Sanitise a complete browser edit while keeping the caret beside the same accepted characters. */
export function profileInputEdit(value: string, selectionStart: number | null, sanitise: (text: string) => string): { value: string; caret: number } {
  const before = value.slice(0, selectionStart ?? value.length);
  const cleaned = sanitise(value);
  return { value: cleaned, caret: Math.min(cleaned.length, sanitise(before).length) };
}

export const cleanAccountText = (value: string): string => value.trim().replace(/\s+/gu, " ");

export function accountNameError(value: string, label = "Name"): string | undefined {
  const name = cleanAccountText(value);
  if (!name) return `Enter ${label.toLowerCase()}.`;
  if ((name.match(/\p{L}/gu) ?? []).length < 2) return `${label} must contain at least 2 letters.`;
  if (name.length > 100) return `${label} must be 100 characters or fewer.`;
  return PERSON_NAME.test(name) ? undefined : `${label} can contain letters, spaces, apostrophes, hyphens and periods.`;
}

export function accountEmailError(value: string): string | undefined {
  const email = value.trim();
  if (!email) return "Enter your email address.";
  if (email.length > 254) return "Enter a valid email address.";
  const parts = email.split("@");
  if (parts.length !== 2) return "Enter a valid email address.";
  const [local, domain] = parts;
  const labels = domain.split(".");
  if (!local || local.length > 64 || !EMAIL_LOCAL.test(local) || local.startsWith(".") || local.endsWith(".") || local.includes("..")) return "Enter a valid email address.";
  if (domain.length > 253 || labels.length < 2 || labels.some((label) => !EMAIL_DOMAIN_LABEL.test(label)) || !/^[A-Z]{2,63}$/iu.test(labels.at(-1) ?? "")) return "Enter a valid email address.";
  return undefined;
}

export function accountCountryError(value: string): string | undefined {
  return COUNTRIES.has(value.toUpperCase()) ? undefined : "Select a valid country.";
}

/** The profile number remains read-only; validate it without weakening phone-change security. */
export function accountPhoneError(value: string | null | undefined): string | undefined {
  if (!value) return "A verified mobile number is required.";
  if (!isValidPhoneNumber(value)) return "Your verified mobile number is invalid. Contact support to change it.";
  return undefined;
}

export function duplicateTravellerError(
  travellers: Array<{ firstName: string; lastName: string; dob: string }> | undefined,
  candidate: { firstName: string; lastName: string; dob: string },
): string | undefined {
  const key = `${cleanAccountText(candidate.firstName).toLocaleLowerCase()}|${cleanAccountText(candidate.lastName).toLocaleLowerCase()}|${candidate.dob}`;
  return travellers?.some((t) => `${cleanAccountText(t.firstName).toLocaleLowerCase()}|${cleanAccountText(t.lastName).toLocaleLowerCase()}|${t.dob}` === key)
    ? "This traveller is already saved."
    : undefined;
}

export function giftCardCodeError(value: string): string | undefined {
  const code = value.trim();
  if (!code) return "Enter a gift card code.";
  if (code.length < 6 || code.length > 40 || !/^[A-Z0-9-]+$/iu.test(code)) return "Enter a valid gift card code.";
  return undefined;
}

export function billingErrors(value: { name: string; gstin: string; stateCode: string; address: string }, stateCodes: ReadonlySet<string>) {
  const errors: { name?: string; gstin?: string; stateCode?: string; address?: string } = {};
  const name = cleanAccountText(value.name);
  const gstin = value.gstin.trim().toUpperCase();
  if (!name) errors.name = "Enter the invoice name.";
  else if (name.length > 150) errors.name = "Invoice name must be 150 characters or fewer.";
  if (gstin && !GSTIN.test(gstin)) errors.gstin = "Enter a valid 15-character GSTIN.";
  if (!stateCodes.has(value.stateCode)) errors.stateCode = "Select a valid Indian state.";
  else if (gstin && gstin.slice(0, 2) !== value.stateCode) errors.gstin = "GSTIN must match the selected state.";
  if (value.address.trim().length > 300) errors.address = "Address must be 300 characters or fewer.";
  return errors;
}
