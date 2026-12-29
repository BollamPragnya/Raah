/**
 * Field rules for the New lead form. They follow what the API accepts (CaptureLeadDto and normalizePhone), so a lead that
 * passes here is one the server will take. Nothing here rewrites what someone wrote: an edit that can never be valid is
 * refused whole, keeping the text already there, and the request carries the text as entered (spaces tidied).
 */
import { blockedText, normaliseSearch } from "@/lib/admin-input-validation";
import { blockedPhone } from "@/lib/admin-settings-validation";

const tidy = normaliseSearch;
const LETTER = /\p{L}/u;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

// -- Name ---------------------------------------------------------------------------------------------------------------

const NAME_MAX = 80;
/** The API takes letters and spaces only, each word starting with a letter: an apostrophe, hyphen or dot is refused by it. */
const NAME_SHAPE = /^\p{L}[\p{L}\p{M}]*(?: \p{L}[\p{L}\p{M}]*)*$/u;

export function blockedLeadName(text: string): string | undefined {
  if (text.length > NAME_MAX) return `Use ${NAME_MAX} characters or fewer.`;
  if (/\d/u.test(text)) return "Use letters and spaces only: a name cannot hold numbers.";
  return /[^\p{L}\p{M}\s]/u.test(text) ? "Use letters and spaces only. The lead system does not accept ' - or . in a name." : undefined;
}

export function leadNameError(value: string): string | undefined {
  const name = tidy(value);
  if (!name) return "Enter the customer's name.";
  if (!LETTER.test(name)) return "Use letters in the name, not just numbers or symbols.";
  return blockedLeadName(name) ?? (NAME_SHAPE.test(name) ? undefined : "Start each word of the name with a letter.");
}

// -- Phone --------------------------------------------------------------------------------------------------------------

const isIndianMobile = (national: string) => /^[6-9]\d{9}$/u.test(national);

/** The same test the API applies (identity/domain/phone.ts): an Indian mobile, or a number that begins with + and its country code. */
export function acceptedPhone(input: string): boolean {
  const trimmed = input.trim();
  const digits = trimmed.replace(/\D/gu, "");
  if (!digits) return false;
  if (trimmed.startsWith("+")) return digits.startsWith("91") ? isIndianMobile(digits.slice(2)) : digits.length >= 8 && digits.length <= 15;
  let national = digits;
  if (national.length === 12 && national.startsWith("91")) national = national.slice(2);
  if (national.length === 11 && national.startsWith("0")) national = national.slice(1);
  return isIndianMobile(national);
}

export const blockedLeadPhone = blockedPhone;

export function leadPhoneError(value: string): string | undefined {
  const phone = value.trim();
  if (!phone) return "Enter the customer's phone number.";
  const blocked = blockedPhone(phone);
  if (blocked) return blocked;
  if (/^-|-$/u.test(phone)) return "A phone number cannot start or end with a hyphen.";
  if (phone.split("(").length !== phone.split(")").length) return "Close every bracket.";
  if (acceptedPhone(phone)) return undefined;
  if (phone.startsWith("+91")) return "After +91 an Indian mobile number has 10 digits, starting with 6, 7, 8 or 9.";
  if (phone.startsWith("+")) return "A number with a country code has 8 to 15 digits.";
  return "Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9, or start with + and the country code.";
}

// -- Email --------------------------------------------------------------------------------------------------------------

const EMAIL_MAX = 254;
const LOCAL_MAX = 64;
const DOMAIN_LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/u;

/** Letters, numbers and . _ + - ' around one @. The staff sign-in's stricter letters, numbers and dots rule is not used for customers. */
export function blockedLeadEmail(text: string): string | undefined {
  if (text.length > EMAIL_MAX) return `Use ${EMAIL_MAX} characters or fewer.`;
  if (/\s/u.test(text)) return "An email cannot contain spaces.";
  if (/[^A-Za-z0-9@._+'-]/u.test(text)) return "Use letters, numbers and . _ + - ' with one @ only.";
  if (text.split("@").length > 2) return "An email can only have one @.";
  if (/^[@._+'-]/u.test(text)) return "An email starts with a letter or number.";
  return /[@._+'-]{2}/u.test(text) ? "Remove the repeated symbols." : undefined;
}

/** Optional. When there is one, it must be a whole address. */
export function leadEmailError(value: string): string | undefined {
  const email = value.trim();
  if (!email) return undefined;
  const blocked = blockedLeadEmail(email);
  if (blocked) return blocked;
  const parts = email.split("@");
  if (parts.length === 1) return "Email must include an @ symbol.";
  const [local = "", domain = ""] = parts;
  if (!local) return "Enter the part of the email before the @.";
  if (!domain) return "Enter the domain after the @, like gmail.com.";
  if (local.length > LOCAL_MAX) return `The part before the @ must be ${LOCAL_MAX} characters or fewer.`;
  if (/[._+'-]$/u.test(local)) return "The part before the @ cannot end with a symbol.";
  const labels = domain.split(".");
  if (labels.length < 2) return "Enter the domain with an extension, like gmail.com.";
  if (!/^[A-Za-z]{2,}$/u.test(labels[labels.length - 1]!)) return "The domain must end with an extension of letters, like .com.";
  return labels.every((label) => label.length <= 63 && DOMAIN_LABEL.test(label)) ? undefined : "The domain can only hold letters, numbers, hyphens and dots.";
}

// -- Destination or enquiry ---------------------------------------------------------------------------------------------

const DESTINATION_MAX = 100;
const DESTINATION_SYMBOLS = /[-,'’./()+&₹#:]/u;
const DESTINATION_CHARACTERS = "Use letters, numbers and - , ' . / ( ) + & ₹ # : only.";

export const blockedDestination = (text: string): string | undefined =>
  text.length > DESTINATION_MAX ? `Use ${DESTINATION_MAX} characters or fewer.` : blockedText(text, DESTINATION_SYMBOLS, "(#₹", DESTINATION_CHARACTERS, "Use words or numbers, not just symbols.");

/** Optional. "2 adults + 1 child", "Budget ₹25,000" and "Flight AI-203" are all fine; symbols alone are not. */
export function destinationError(value: string): string | undefined {
  const destination = tidy(value);
  if (!destination) return undefined;
  if (!LETTER_OR_DIGIT.test(destination)) return "Use words or numbers, not just symbols.";
  return blockedDestination(destination);
}

// -- Consent and the whole form -----------------------------------------------------------------------------------------

export const consentError = (agreed: boolean): string | undefined => (agreed ? undefined : "Confirm that the customer agreed to be contacted.");

export interface LeadForm {
  name: string;
  phone: string;
  email: string;
  destination: string;
  consent: boolean;
}
export type LeadErrors = Partial<Record<keyof LeadForm, string>>;

export const leadFormErrors = (f: LeadForm): LeadErrors => ({
  name: leadNameError(f.name),
  phone: leadPhoneError(f.phone),
  email: leadEmailError(f.email),
  destination: destinationError(f.destination),
  consent: consentError(f.consent),
});

/** The request as it has always been, with the text trimmed. Consent is only ever sent once it has been ticked. */
export const leadRequest = (f: LeadForm) => ({ name: tidy(f.name), phone: f.phone.trim(), email: f.email.trim() || undefined, destinationInterest: tidy(f.destination) || undefined, consent: true });
