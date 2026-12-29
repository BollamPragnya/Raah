import type { ReactElement } from "react";

/** Brand marks as inline SVG (lucide no longer ships brand icons). Each follows the text colour. */
const PATHS: Record<string, ReactElement> = {
  Facebook: <path d="M13.5 21v-8h2.7l.5-3.2h-3.2V7.9c0-.9.4-1.7 1.8-1.7h1.5V3.4S15.5 3 14.3 3C11.7 3 10 4.6 10 7.4v2.4H7.3V13H10v8h3.5z" />,
  Instagram: (
    <>
      <rect x="3.5" y="3.5" width="17" height="17" rx="5" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="17.2" cy="6.8" r="1.1" />
    </>
  ),
  LinkedIn: <path d="M4.5 9h3.4v11H4.5V9zM6.2 3.6a2 2 0 110 4 2 2 0 010-4zM10 9h3.2v1.5c.5-.9 1.7-1.8 3.4-1.8 3.4 0 4 2.2 4 5.100V20h-3.400v-5.300c0-1.300 0-2.900-1.800-2.900s-2 1.400-2 2.800V20H10V9z" />,
  YouTube: <path d="M21.6 7.2a2.5 2.5 0 00-1.8-1.8C18.200 5 12 5 12 5s-6.200 0-7.800.4A2.500 2.500 0 002.400 7.200C2 8.800 2 12 2 12s0 3.200.4 4.800a2.500 2.500 0 001.800 1.800C5.800 19 12 19 12 19s6.200 0 7.800-.4a2.500 2.500 0 001.800-1.800C22 15.200 22 12 22 12s0-3.200-.4-4.800zM10 15V9l5.200 3L10 15z" />,
  X: <path d="M17.8 3h3l-6.5 7.5L22 21h-6l-4.7-6.1L5.9 21h-3l7-8L2.5 3h6.1l4.2 5.6L17.8 3zm-1 16.2h1.7L7.8 4.7H6l10.8 14.5z" />,
  Threads: (
    <path fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" d="M17.8 9C17 5.9 14.9 4.4 12.1 4.4C8.3 4.4 6 7.3 6 12C6 16.7 8.3 19.6 12.1 19.6C15 19.6 16.9 18.3 16.9 16.2C16.9 13.6 14.6 12.6 12.5 12.7C10.7 12.8 9.8 13.6 9.8 14.7C9.8 15.9 10.9 16.5 12 16.4C14 16.3 15.4 14.8 15.2 11.8C15 9.8 13.9 9 12.3 9C11.2 9 10.3 9.5 9.8 10.3" />
  ),
};

export function SocialIcon({ label, className }: { label: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      {PATHS[label]}
    </svg>
  );
}
