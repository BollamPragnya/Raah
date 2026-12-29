import { cx } from "@/components/ui/kit";

/**
 * Trekking category icon: a rounded square with a hiker, a snowy mountain and the summit pin, in the same palette
 * as the trekking loader. Flat colours only (no gradient ids), so any number can sit on one page.
 */
export function TrekkingIcon({ size = 40, className, title }: { size?: number; className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={cx("shrink-0", className)}
      // Rounds the square itself, so the ground shapes are clipped to the same corners as the background.
      style={{ borderRadius: "25%", overflow: "hidden" }}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      <rect width="64" height="64" rx="16" fill="#EAF4FD" />
      <circle cx="40" cy="15" r="6" fill="#FCE7A8" />
      <path d="M8 18 H20 A3.4 3.4 0 0 0 20 11.4 A2.8 2.8 0 0 0 17 10.8 A5.4 5.4 0 0 0 8 12 A3 3 0 0 0 8 18 Z" fill="#BCDCF7" />
      {/* mountain with a snowy summit and a shaded right face */}
      <path d="M14 46 L30 24 L36 31 L44 17 L60 46 Z" fill="#7FAEE6" />
      <path d="M44 17 L60 46 H48 L47 30 Z" fill="#5B8FD6" />
      <path d="M44 17 L48 24 L46 23.5 L44.5 26 L43 23.5 L40.6 25 Z" fill="#FFFFFF" />
      {/* trail up to the pin */}
      <path d="M30 44 Q38 38 41 30 Q43 25 44 21" fill="none" stroke="#F04438" strokeWidth="1.6" strokeLinecap="round" strokeDasharray="2.4 2.4" />
      <path d="M44 20 C42.2 17.8 41 16.4 41 14.8 A3 3 0 1 1 47 14.8 C47 16.4 45.8 17.8 44 20 Z" fill="#F04438" />
      <circle cx="44" cy="14.8" r="1.1" fill="#FFFFFF" />
      {/* pine and ground */}
      <path d="M10 46 L14 36 L13 36 L16 31 L19 36 L18 36 L22 46 Z" fill="#2F7D4F" />
      <path d="M4 64 V50 Q18 44 34 48 Q48 52 60 50 V64 Z" fill="#E8D3A8" />
      <path d="M36 64 Q38 54 48 53 Q58 53 60 60 V64 Z" fill="#9AA8BA" />
      {/* hiker with a red pack and a pole */}
      <path d="M24 42 L22 49 L20 55" fill="none" stroke="#1F2A44" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M26.5 42 L30.5 47 L31 52" fill="none" stroke="#26334F" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M23.4 33.4 Q25.4 31.2 28.6 31.6 L30.4 34 L29.6 43 Q26.4 43.8 23.4 43 Z" fill="#2F86D6" />
      <rect x="17.6" y="31" width="8.6" height="13" rx="2.4" fill="#E8452F" />
      <rect x="17.8" y="28.8" width="8.8" height="3.2" rx="1.6" fill="#2F63B8" />
      <circle cx="28.4" cy="27.6" r="2.7" fill="#F0B98F" />
      <path d="M25.8 27.4 Q25.6 24 29 24.2 Q31.2 24.4 30.8 26.6 Q29 25.6 27.4 26.6 L27 28.6 Q25.9 28.6 25.8 27.4 Z" fill="#1D2333" />
      <path d="M29 33.4 L32.6 36.6 L35.4 35.8" fill="none" stroke="#2F86D6" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M35.6 34.4 L36 54" stroke="#2B3445" strokeWidth="0.9" strokeLinecap="round" />
    </svg>
  );
}
