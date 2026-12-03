/**
 * Inline SVG icons. Monochrome, drawn on a 24px grid with one stroke weight, coloured by `currentColor`.
 * Network marks are simplified outlines, not official logos.
 */

const svg = (body: string, label?: string) =>
  `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" ${
    label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'
  } focusable="false">${body}</svg>`;

const NETWORK: Record<string, string> = {
  bluesky:
    '<path d="M12 11.2C10.8 8.8 7.6 4.4 4.6 4.3 3.3 4.2 3 5.3 3 6.1c0 .9.5 4.6.8 5.3.9 2.3 3.4 2.9 5.6 2.6-3.3.6-5 2.4-2.3 5 2.9 2.8 4.2-.6 4.9-2.6.7 2 2 5.4 4.9 2.6 2.7-2.6 1-4.4-2.3-5 2.2.3 4.7-.3 5.6-2.6.3-.7.8-4.4.8-5.3 0-.8-.3-1.9-1.6-1.8-3 .1-6.2 4.5-7.4 6.9z"/>',
  reddit:
    '<ellipse cx="12" cy="14.5" rx="7.5" ry="5.2"/><circle cx="5.2" cy="10.6" r="1.6"/><circle cx="18.8" cy="10.6" r="1.6"/><path d="M12 9.3l1.3-5 3.6 1"/><circle cx="18.4" cy="5.4" r="1.3"/><circle cx="9.3" cy="13.8" r=".6" fill="currentColor"/><circle cx="14.7" cy="13.8" r=".6" fill="currentColor"/><path d="M9.6 16.8c1.4.9 3.4.9 4.8 0"/>',
  threads:
    '<path d="M18.6 8.4A7.5 7.5 0 1 0 19.5 13"/><path d="M15.8 11.6c-.5-2-1.9-3-3.8-3-2.2 0-3.6 1.5-3.6 3.6s1.4 3.6 3.4 3.6c1.9 0 3.2-1.1 3.2-2.7 0-1.9-1.8-2.6-3.6-2.2"/>',
  x: '<path d="M4.5 4h4l11 16h-4z"/><path d="M19.5 4l-6.3 7.2M10.8 12.8L4.5 20"/>',
  linkedin:
    '<rect x="3" y="3" width="18" height="18" rx="3.5"/><path d="M8 10.5V17M8 7.3v.1M12 17v-6.5M12 13.3c0-1.7 1-2.8 2.4-2.8s2.1 1 2.1 2.6V17"/>',
  instagram: '<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.1" cy="6.9" r=".6" fill="currentColor"/>',
  mastodon:
    '<path d="M20 9.3c0-3.9-2.6-5-2.6-5C16 3.6 14.3 3.4 12 3.4s-4 .2-5.4.9c0 0-2.6 1.1-2.6 5 0 3.7-.3 8.2 3.6 9.3 1.6.5 3.2.5 4.6.4 1.5-.1 2.4-.6 2.4-.6v-1.8s-1.1.4-2.4.3c-1.3 0-2.6-.1-2.8-1.7 2 .5 4.4.6 6.2.3 2.6-.4 4.1-1.9 4.3-3.4.2-1.1.1-2.8.1-2.8z"/><path d="M8.7 13.2V9.6c0-1 .7-1.7 1.6-1.7S12 8.6 12 9.7v2.1M15.3 13.2V9.6c0-1-.7-1.7-1.6-1.7S12 8.6 12 9.7"/>',
  telegram: '<path d="M21.3 4.4L2.8 11.6l5.9 2.1 2.2 6 3.3-3.7 4.9 3.5z"/><path d="M8.7 13.7l8.1-6.4"/>',
  discord:
    '<path d="M8.6 6.4c-1.7.3-3.1.9-4.3 1.8-1.5 2.4-2 5-1.7 8.3 1.4 1.1 3 1.8 4.6 2.2l1.1-1.8M15.4 6.4c1.7.3 3.1.9 4.3 1.8 1.5 2.4 2 5 1.7 8.3-1.4 1.1-3 1.8-4.6 2.2l-1.1-1.8M6.9 15.9c3.3 1.5 6.9 1.5 10.2 0M8 8.3c2.6-.9 5.4-.9 8 0"/><circle cx="9.3" cy="12.6" r="1.1" fill="currentColor" stroke="none"/><circle cx="14.7" cy="12.6" r="1.1" fill="currentColor" stroke="none"/>',
};

const UI: Record<string, string> = {
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2.2"/><path d="M15.5 8.5V6.7c0-1.2-1-2.2-2.2-2.2H6.7c-1.2 0-2.2 1-2.2 2.2v6.6c0 1.2 1 2.2 2.2 2.2h1.8"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  lock: '<rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l8.5-8.5M16 7l2.5 2.5M14 9l2 2"/>',
  unplug: '<path d="M6 18l-2.5 2.5M18 6l2.5-2.5M9.5 9.5L7.4 11.6a3.5 3.5 0 0 0 5 5l2.1-2.1zM14.5 14.5l2.1-2.1a3.5 3.5 0 0 0-5-5L9.5 9.5"/><path d="M3 3l18 18"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v4.5c0 .8-.7 1.5-1.5 1.5h-11c-.8 0-1.5-.7-1.5-1.5v-11C4 6.7 4.7 6 5.5 6H10"/>',
  alert: '<path d="M12 8.5v4.5M12 16.4v.1"/><path d="M10.3 3.9L2.6 17.5c-.8 1.3.2 3 1.7 3h15.4c1.5 0 2.5-1.7 1.7-3L13.7 3.9c-.8-1.3-2.6-1.3-3.4 0z"/>',
  github:
    '<path d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"/>',
};

export function networkIcon(id: string, label?: string): string {
  return svg(NETWORK[id] ?? '<circle cx="12" cy="12" r="8"/>', label);
}

export function icon(name: keyof typeof UI | string): string {
  return svg(UI[name] ?? "");
}

/** The hub mark: one line in, several out. */
export const LOGO = `<svg class="logo" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><rect width="32" height="32" rx="8" fill="var(--accent)"/><path d="M9 21.5V10.5l7 6.2 7-6.2v11" fill="none" stroke="var(--accent-ink)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/** Disclosure chevron for <details> summaries. */
export const CHEV = `<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 6l6 6-6 6"/></svg>`;
