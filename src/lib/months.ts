// Plain helpers, safe to import from both server and client components.

export const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** "2026-11" → "November 2026" */
export const monthLabel = (key: string) => `${MONTHS[+key.slice(5) - 1]} ${key.slice(0, 4)}`;
