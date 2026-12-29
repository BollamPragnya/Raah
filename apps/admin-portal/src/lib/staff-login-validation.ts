const EMAIL_MAX = 254;
const LOCAL_MAX = 64;
const LABEL_MAX = 63;
const INVALID = "Enter a valid email address, like name@company.com.";
const SPACES = "Email cannot contain spaces.";
const CHARACTERS = "Use only letters, numbers, @ and dots.";

const LOCAL_PART = /^[A-Za-z0-9]+(?:\.[A-Za-z0-9]+)*$/u;
const DOMAIN_LABEL = /^[A-Za-z0-9]+$/u;
const TOP_LEVEL = /^[A-Za-z]{2,}$/u;

function characterError(email: string): string | undefined {
  if (/\s/u.test(email)) return SPACES;
  return /[^A-Za-z0-9@.]/u.test(email) ? CHARACTERS : undefined;
}

export function staffEmailError(value: string): string | undefined {
  const email = value.trim();
  if (!email) return "Work email is required.";
  if (email.length > EMAIL_MAX) return `Email must be ${EMAIL_MAX} characters or fewer.`;
  const parts = email.split("@");
  if (parts.length === 1) return "Email must include an @ symbol.";
  if (parts.length > 2) return "Email can only contain one @ symbol.";
  const characters = characterError(email);
  if (characters) return characters;
  const [local, domain] = parts as [string, string];
  if (!local) return "Enter the part of the email before the @.";
  if (!domain) return "Enter the domain after the @, like company.com.";
  if (local.length > LOCAL_MAX) return `The part before the @ must be ${LOCAL_MAX} characters or fewer.`;
  if (local.startsWith(".") || local.endsWith(".")) return "The part before the @ cannot start or end with a dot.";
  if (email.includes("..")) return "Email cannot contain consecutive dots.";
  if (!LOCAL_PART.test(local)) return INVALID;
  const labels = domain.split(".");
  if (labels.length < 2 || !TOP_LEVEL.test(labels[labels.length - 1]!)) return INVALID;
  return labels.every((label) => label.length <= LABEL_MAX && DOMAIN_LABEL.test(label)) ? undefined : INVALID;
}

/**
 * Applies an edit to the field. A typed character that is not allowed is dropped and explained.
 */
export function readStaffEmail(input: string, current: string, typing: boolean, shownError?: string): { value: string; error?: string } {
  const text = input.trim();
  const problem = characterError(text);
  if (!typing) return problem ? { value: current, error: problem } : { value: text, error: staffEmailError(text) };
  if (problem) return { value: text.replace(/[^A-Za-z0-9@.]/gu, ""), error: problem };
  return { value: text, error: shownError && shownError !== SPACES && shownError !== CHARACTERS ? staffEmailError(text) : undefined };
}

/** Sign-in only checks that a password was entered. */
export function staffPasswordError(value: string): string | undefined {
  return value ? undefined : "Password is required.";
}

export function staffCodeError(value: string): string | undefined {
  return /^\d{6}$/u.test(value) ? undefined : "Enter the 6-digit code.";
}

export function staffPhoneError(value: string): string | undefined {
  const phone = value.trim();
  if (!phone) return undefined;
  if (!/^\+?[\d\s-]+$/u.test(phone)) {
    return "Use only digits, spaces, hyphens, and an optional leading '+'.";
  }
  const digits = phone.replace(/\D/gu, "");
  if (!digits) return "Enter a valid phone number.";

  // Strict check for Indian numbers (+91 or starting with 91 or 10 digits without +)
  if (phone.startsWith("+91") || phone.startsWith("91")) {
    if (digits.length > 12) {
      return "Indian mobile number (+91) cannot exceed 10 digits.";
    }
    if (digits.length < 12) {
      return "Indian mobile number (+91) must have exactly 10 digits.";
    }
    const mobile = digits.slice(2);
    if (!/^[6-9]\d{9}$/u.test(mobile)) {
      return "Indian mobile numbers must be 10 digits starting with 6, 7, 8, or 9.";
    }
    return undefined;
  }

  // Non-+ numbers (local 10-digit numbers)
  if (!phone.startsWith("+")) {
    if (digits.length > 10) {
      return "Indian mobile number cannot exceed 10 digits (include '+' for international numbers).";
    }
    if (digits.length < 10) {
      return "Mobile number must be 10 digits.";
    }
    if (!/^[6-9]\d{9}$/u.test(digits)) {
      return "10-digit mobile number must start with 6, 7, 8, or 9.";
    }
    return undefined;
  }

  // Generic International E.164 numbers (starting with + other than +91)
  if (digits.length < 7) {
    return "Phone number is too short (minimum 7 digits).";
  }
  if (digits.length > 15) {
    return "Phone number cannot exceed 15 digits.";
  }

  return undefined;
}

export function readStaffPhone(input: string, current: string): { value: string; error?: string } {
  if (!input) return { value: "" };
  if (!/^\+?[\d\s-]*$/u.test(input)) {
    return { value: current, error: "Only digits, spaces, hyphens, and leading '+' are allowed." };
  }
  const digits = input.replace(/\D/gu, "");

  // Prevent typing or pasting more than 10 digits for Indian numbers
  if (input.startsWith("+91") || input.startsWith("91")) {
    if (digits.length > 12) {
      return { value: current, error: "Indian mobile number (+91) cannot exceed 10 digits." };
    }
  } else if (!input.startsWith("+")) {
    if (digits.length > 10) {
      return { value: current, error: "Indian mobile number cannot exceed 10 digits." };
    }
  } else if (digits.length > 15) {
    return { value: current, error: "Phone number cannot exceed 15 digits." };
  }

  return { value: input, error: staffPhoneError(input) };
}
