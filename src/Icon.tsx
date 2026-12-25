import type { ReactNode } from 'react';

const paths = {
  box: <><rect x="4" y="4" width="16" height="5" rx="1"/><path d="M5.5 9v10a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V9M10 13h4"/></>,
  transfer: <path d="M3 8h17m-4-4 4 4-4 4M21 16H4m4-4-4 4 4 4"/>,
  report: <><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4m8-4v4M4 10h16m-12 4h3m2 3h3"/></>,
  upload: <path d="M12 16V3m-5 5 5-5 5 5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>,
  search: <><circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4 4"/></>,
  plus: <path d="M12 5v14M5 12h14"/>, arrow: <path d="M4 12h15m-6-6 6 6-6 6"/>, close: <path d="m6 6 12 12m0-12L6 18"/>,
  download: <path d="M12 3v13m-5-5 5 5 5-5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>,
  alert: <><path d="m12 3 9 17H3L12 3Z"/><path d="M12 9v4m0 3v.2"/></>, check: <path d="m4 12 5 5L20 6"/>,
} satisfies Record<string, ReactNode>;

export function Icon({ name }: { name: keyof typeof paths }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
