/** Indian digit grouping: 1234567 paise -> "₹12,345.67". Input is paise. */
export function formatInr(paise: number): string {
  const rupees = Math.trunc(Math.abs(paise) / 100);
  const frac = Math.abs(paise) % 100;
  const s = String(rupees);
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
  return `${paise < 0 ? '-' : ''}₹${grouped}${frac ? `.${String(frac).padStart(2, '0')}` : ''}`;
}

const HTML = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as const;
export const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => HTML[c as keyof typeof HTML]);
