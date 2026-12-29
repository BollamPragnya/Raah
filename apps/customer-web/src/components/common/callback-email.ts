"use client";
import { useGuardedEntry } from "./callback-entry";

/**
 * Optional email in the "Request a callback" popup.
 * While typing or pasting, an edit that would put something other than an English letter, digit, @ or . into the box (or a second @)
 * is refused whole: the text and the caret stay exactly where they were, and nothing is stripped or rewritten.
 * Half-typed addresses are fine; the full address is checked on blur and on submit.
 */
export const EMAIL_MAX = 254;
const ENTRY_CHARS = /^[A-Za-z0-9@.]*$/u;
const LOCAL = /^[A-Za-z0-9]+(?:\.[A-Za-z0-9]+)*$/u;
const DOMAIN = /^(?:[A-Za-z0-9]{1,63}\.)+[A-Za-z]{2,}$/u;

export const EMAIL_CHARS_MESSAGE = "Email can only contain English letters, numbers, @ and .";
export const EMAIL_INVALID_MESSAGE = "Enter a valid email address, for example name@example.com.";

/** Why an edit that would leave the box holding `text` must be refused, or undefined when it is fine to type. */
export function emailEntryRefusal(text: string): string | undefined {
  if (text.length > EMAIL_MAX) return `Email can be at most ${EMAIL_MAX} characters.`;
  if (!ENTRY_CHARS.test(text)) return EMAIL_CHARS_MESSAGE;
  if (text.split("@").length > 2) return "An email address has only one @.";
  return undefined;
}

/** The finished address. Empty is valid (the field is optional); anything else must be a well-formed name@domain.tld, untouched. */
export function emailError(value: string): string | undefined {
  if (!value) return undefined;
  if (value.length > EMAIL_MAX || !ENTRY_CHARS.test(value)) return EMAIL_INVALID_MESSAGE;
  const parts = value.split("@");
  if (parts.length !== 2) return EMAIL_INVALID_MESSAGE;
  const [local, domain] = parts as [string, string];
  if (local.length > 64 || !LOCAL.test(local) || !DOMAIN.test(domain)) return EMAIL_INVALID_MESSAGE;
  return undefined;
}

/** Wires an input to the email entry rules (see useGuardedEntry). */
export function useEmailEntry(onValue: (value: string) => void, onRefused: (message: string) => void) {
  return useGuardedEntry(emailEntryRefusal, onValue, onRefused);
}
