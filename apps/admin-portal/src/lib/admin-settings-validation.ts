/**
 * Field rules for Settings: Consultant shifts (team hours), Audit log filters and My profile. They mirror what the API
 * enforces so a request that would be refused is caught first, and each field has rules of its own. Nothing here rewrites
 * what someone wrote: an edit that can never be valid is refused whole, keeping the text already there. Dates and times
 * are left to the browser's own pickers; passwords are never trimmed, restricted or changed.
 */
import { blockedName, nameError } from "@/lib/admin-form-validation";

// -- Team hours ---------------------------------------------------------------------------------------------------------

const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/u;
/** The form's end of day: the picker cannot say 24:00, so 23:59 is saved as minute 1440, as it always has been. */
export const END_OF_DAY = "23:59";

export const minutesOf = (time: string): number => {
  const [h, m] = time.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
export const endMinutesOf = (time: string): number => (time === END_OF_DAY ? 1440 : minutesOf(time));

export function timeError(value: string, label: "opening" | "closing"): string | undefined {
  if (!value) return `Enter ${label === "opening" ? "an" : "a"} ${label} time.`;
  return TIME.test(value) ? undefined : `Enter a valid ${label} time, like 09:00.`;
}

/** The API refuses a day that does not end after it starts, so a shift past midnight cannot be saved. */
export function teamTimesError(start: string, end: string): { start?: string; end?: string } {
  const errors = { start: timeError(start, "opening"), end: timeError(end, "closing") };
  if (!errors.start && !errors.end && endMinutesOf(end) <= minutesOf(start)) return { end: "Closing time must be after opening time. Hours cannot run past midnight." };
  return errors;
}

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
/** A real calendar date written YYYY-MM-DD: 2026-02-30 and 2026-13-40 are not. */
export function isRealDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (year < 1 || month < 1 || month > 12) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return day >= 1 && day <= (month === 2 && leap ? 29 : DAYS_IN_MONTH[month - 1]!);
}

const HOLIDAY_CHARACTERS = "Use digits, hyphens and commas only, like 2026-11-08, 2026-12-25.";

/** What cannot become a list of dates however much more is typed: other characters, empty entries and over-long dates. */
export function blockedHolidays(text: string): string | undefined {
  if (/[^0-9\s,-]/u.test(text)) return HOLIDAY_CHARACTERS;
  if (/^\s*,/u.test(text) || /,\s*,/u.test(text)) return "Add a date before each comma.";
  if (/--/u.test(text)) return "Write each date like 2026-11-08.";
  return text.split(",").some((entry) => entry.trim().length > 10) ? "Write each date like 2026-11-08." : undefined;
}

/** The dates as the API receives them: trimmed, with nothing else changed. */
export const holidayList = (value: string): string[] => value.split(",").map((entry) => entry.trim()).filter(Boolean);
/** Leaving the field only tidies the spaces around each date. */
export const tidyHolidays = (value: string): string => holidayList(value).join(", ");

export function holidaysError(value: string): string | undefined {
  if (!value.trim()) return undefined;
  const blocked = blockedHolidays(value);
  if (blocked) return blocked;
  const entries = value.split(",").map((entry) => entry.trim());
  if (entries.at(-1) === "") entries.pop();
  const seen = new Set<string>();
  for (const entry of entries) {
    if (!entry) return "Remove the empty entry between commas.";
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(entry)) return `"${entry}" is not a date written like 2026-11-08.`;
    if (!isRealDate(entry)) return `"${entry}" is not a real date.`;
    if (seen.has(entry)) return `"${entry}" is listed twice.`;
    seen.add(entry);
  }
  return undefined;
}

export type TeamErrors = { start?: string; end?: string; days?: string; holidays?: string };

/** Open 24 hours needs no times, days or holidays. Otherwise all of them are checked. */
export function teamErrors(team: { allHours: boolean; start: string; end: string; workDays: number[]; holidays: string }): TeamErrors {
  if (team.allHours) return {};
  return { ...teamTimesError(team.start, team.end), days: team.workDays.length ? undefined : "Choose at least one working day.", holidays: holidaysError(team.holidays) };
}

// -- Audit log filters --------------------------------------------------------------------------------------------------

export type AuditFilterFields = { action: string; entity: string; actor: string; from: string; to: string };
export type AuditErrors = Partial<Record<keyof AuditFilterFields, string>>;

const ACTION_MAX = 80;
const ENTITY_MAX = 170;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/** Actions are dotted lower-case keys such as site.service.set and identity.staff.2fa_disable: no hyphens, no empty parts. */
export function blockedAuditAction(text: string): string | undefined {
  if (text.length > ACTION_MAX) return `Use ${ACTION_MAX} characters or fewer.`;
  if (/[^A-Za-z0-9._]/u.test(text)) return "Use letters, numbers, dots and underscores only.";
  if (/^[._]/u.test(text)) return "An action starts with a letter, like catalogue.package.";
  return /[._]{2}/u.test(text) ? "Remove the repeated dots or underscores." : undefined;
}

export function auditActionError(value: string): string | undefined {
  const action = value.trim();
  if (!action) return undefined;
  return blockedAuditAction(action) ?? (/[A-Za-z0-9]/u.test(action) ? undefined : "Enter an action, like catalogue.package.");
}

/** "Type" or "Type:id". Only the first colon is read by the API, so a second would silently drop the rest. */
export function blockedAuditEntity(text: string): string | undefined {
  if (text.length > ENTITY_MAX) return `Use ${ENTITY_MAX} characters or fewer.`;
  if (/[^A-Za-z0-9._:-]/u.test(text)) return "Use letters, numbers and . _ - with one colon between the type and the id.";
  if (text.split(":").length > 2) return "Use one colon only, between the type and the id.";
  if (/^[._-]/u.test(text)) return "An entity starts with a letter, like booking:ABC123.";
  return /[._:-]{2}/u.test(text.replace(/^:/u, "")) ? "Remove the repeated symbols." : undefined;
}

export function auditEntityError(value: string): string | undefined {
  const entity = value.trim();
  if (!entity) return undefined;
  return blockedAuditEntity(entity) ?? (/[A-Za-z0-9]/u.test(entity) ? undefined : "Enter an entity, like booking:ABC123.");
}

/** Actor ids are UUIDs, and the API only matches a whole one: so every prefix typed must still be able to become one. */
export function blockedActor(text: string): string | undefined {
  if (text.length > 36) return "An actor ID is 36 characters long.";
  for (let i = 0; i < text.length; i++) {
    const hyphen = i === 8 || i === 13 || i === 18 || i === 23;
    if (hyphen ? text[i] !== "-" : !/[0-9a-f]/iu.test(text[i]!)) return "Use the ID as shown, like 0193c5e2-7b1f-7a2c-9d4e-1234567890ab.";
  }
  return undefined;
}

export function actorError(value: string): string | undefined {
  const actor = value.trim();
  if (!actor) return undefined;
  return blockedActor(actor) ?? (UUID.test(actor) ? undefined : "Enter the whole 36-character actor ID: a partial ID matches nothing.");
}

/** A date from the picker. Anything but a real four-digit-year date would be dropped from the request without a word. */
export function auditDateError(value: string): string | undefined {
  if (!value) return undefined;
  return isRealDate(value) ? undefined : "Enter a real date.";
}

export function auditRangeError(from: string, to: string): string | undefined {
  return from && to && isRealDate(from) && isRealDate(to) && from > to ? "To must not be earlier than From." : undefined;
}

export function auditFilterErrors(f: AuditFilterFields): AuditErrors {
  return { action: auditActionError(f.action), entity: auditEntityError(f.entity), actor: actorError(f.actor), from: auditDateError(f.from), to: auditDateError(f.to) ?? auditRangeError(f.from, f.to) };
}

// -- My profile ---------------------------------------------------------------------------------------------------------

export const PROFILE_LOCALES = ["en", "hi"] as const;
const NAME_MAX = 120;
const PHONE_MAX = 20;

export const blockedProfileName = (text: string) => (text.length > NAME_MAX ? `Use ${NAME_MAX} characters or fewer.` : blockedName(text));
export const profileNameError = (value: string) => nameError(value, { required: true, label: "full name", min: 2, max: NAME_MAX });

/** Digits, spaces, a leading +, brackets and hyphens: how people write numbers, local or international. */
export function blockedPhone(text: string): string | undefined {
  if (text.length > PHONE_MAX) return `Use ${PHONE_MAX} characters or fewer.`;
  if (/[^0-9+()\s-]/u.test(text)) return "Use digits, spaces, + ( ) and - only.";
  const trimmed = text.trimStart();
  if (trimmed.slice(1).includes("+") || (trimmed.includes("+") && !trimmed.startsWith("+"))) return "A + can only come at the start of the number.";
  if (/--|-\s*-|\(\(|\)\)/u.test(text)) return "Remove the repeated symbols.";
  let open = false;
  for (const c of text) {
    if (c === "(") open = true;
    if (c === ")") {
      if (!open) return "Close a bracket only after opening one.";
      open = false;
    }
  }
  return undefined;
}

/** Optional. 7 to 15 digits with a +, 6 to 15 without: E.164 allows 15, and short numbers exist, so it is not always 10. */
export function phoneError(value: string): string | undefined {
  const phone = value.trim();
  if (!phone) return undefined;
  const blocked = blockedPhone(phone);
  if (blocked) return blocked;
  const digits = phone.replace(/\D/gu, "").length;
  if (/^-|-$/u.test(phone)) return "A phone number cannot start or end with a hyphen.";
  if (phone.split("(").length !== phone.split(")").length) return "Close every bracket.";
  if (phone.startsWith("+")) return digits >= 7 && digits <= 15 ? undefined : "Enter the whole international number, like +91 98765 43210.";
  return digits >= 6 && digits <= 15 ? undefined : "Enter a phone number with 6 to 15 digits, or start with + and the country code.";
}

export const localeError = (value: string) => ((PROFILE_LOCALES as readonly string[]).includes(value) ? undefined : "Choose a language from the list.");

export type ProfileErrors = Partial<Record<"name" | "phone" | "locale", string>>;
export const profileErrors = (f: { name: string; phone: string; locale: string }): ProfileErrors => ({ name: profileNameError(f.name), phone: phoneError(f.phone), locale: localeError(f.locale) });

const PASSWORD_MIN = 12;
const PASSWORD_MAX = 200;
export type PasswordErrors = Partial<Record<"currentPassword" | "newPassword" | "confirm", string>>;

export const currentPasswordError = (current: string) => (!current ? "Enter your current password." : current.length > PASSWORD_MAX ? `Use ${PASSWORD_MAX} characters or fewer.` : undefined);

/** Length, the API's own rule that the new password differs, and nothing else: no character is ever disallowed. */
export function newPasswordError(next: string, current: string): string | undefined {
  if (!next) return "Enter a new password.";
  if (next.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (next.length > PASSWORD_MAX) return `Use ${PASSWORD_MAX} characters or fewer.`;
  return next === current ? "The new password must differ from the current one." : undefined;
}

export const confirmPasswordError = (confirm: string, next: string) => (!confirm ? "Confirm your new password." : confirm !== next ? "Passwords do not match" : undefined);

export const passwordErrors = (f: { currentPassword: string; newPassword: string; confirm: string }): PasswordErrors => ({
  currentPassword: currentPasswordError(f.currentPassword),
  newPassword: newPasswordError(f.newPassword, f.currentPassword),
  confirm: confirmPasswordError(f.confirm, f.newPassword),
});
