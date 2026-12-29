/**
 * Normalises a phone number to E.164. Indian mobiles (the default market) may
 * be typed as 9876543210, 09876543210, 919876543210 or +919876543210.
 */
export function normalizePhone(input: string, defaultCountryCode = '91'): string | undefined {
  const trimmed = input.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return undefined;

  if (hasPlus) {
    if (digits.startsWith(defaultCountryCode)) return isIndianMobile(digits.slice(defaultCountryCode.length)) ? `+${digits}` : undefined;
    return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : undefined;
  }
  let national = digits;
  if (national.length === 12 && national.startsWith(defaultCountryCode)) national = national.slice(2);
  if (national.length === 11 && national.startsWith('0')) national = national.slice(1);
  return isIndianMobile(national) ? `+${defaultCountryCode}${national}` : undefined;
}

function isIndianMobile(national: string): boolean {
  return /^[6-9]\d{9}$/.test(national);
}

export function maskPhone(phone: string): string {
  return phone.length <= 4 ? '****' : `${'*'.repeat(phone.length - 4)}${phone.slice(-4)}`;
}
