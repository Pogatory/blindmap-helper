const PATHS = {
  gear: '<path d="M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z"/><path d="M19.4 13.5a7.7 7.7 0 0 0 0-3l1.7-1.3-1.9-3.3-2 .8a7.5 7.5 0 0 0-2.6-1.5L14.2 3h-3.8l-.4 2.2a7.5 7.5 0 0 0-2.6 1.5l-2-.8-1.9 3.3 1.7 1.3a7.7 7.7 0 0 0 0 3l-1.7 1.3 1.9 3.3 2-.8a7.5 7.5 0 0 0 2.6 1.5l.4 2.2h3.8l.4-2.2a7.5 7.5 0 0 0 2.6-1.5l2 .8 1.9-3.3-1.7-1.3Z"/>',
  pause: '<path d="M8.5 5.5v13M15.5 5.5v13"/>',
  play: '<path d="M8 5.5v13l10-6.5-10-6.5Z" fill="currentColor" stroke="none"/>',
  arrowRight: '<path d="M4 12h15M13 6l6 6-6 6"/>',
  arrowUpRight: '<path d="M7 17 17 7M8 7h9v9"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  grip: '<circle cx="9" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.2" fill="currentColor" stroke="none"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  download: '<path d="M12 4v11M7.5 11 12 15.5 16.5 11M5 19.5h14"/>',
  external: '<path d="M13 5h6v6M19 5l-8 8M11 6H6.5A1.5 1.5 0 0 0 5 7.5v10A1.5 1.5 0 0 0 6.5 19h10a1.5 1.5 0 0 0 1.5-1.5V13"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4.2h-4.2"/>',
  sparkles: '<path d="m12 3 1.4 4.1L17.5 8.5l-4.1 1.4L12 14l-1.4-4.1L6.5 8.5l4.1-1.4L12 3ZM18.5 14.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2ZM5.5 14l.6 1.7 1.7.6-1.7.6-.6 1.7-.6-1.7-1.7-.6 1.7-.6.6-1.7Z"/>',
  lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  move: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.8h5V7M7 7l.8 12.2h8.4L17 7M10.2 10.5v5.2M13.8 10.5v5.2"/>',
  book: '<path d="M4.5 5.5A2 2 0 0 1 6.5 3.5H19v14.2H6.5a2 2 0 0 0-2 2V5.5ZM4.5 19.7a2 2 0 0 0 2 1.8H19"/><path d="M8.5 7.5h6M8.5 11h4"/>',
  branch: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="9" r="2"/><path d="M6 7v10M8 16h3a5 5 0 0 0 5-5v-.2"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5"/><circle cx="12" cy="7.8" r="1" fill="currentColor" stroke="none"/>',
  pencil: '<path d="M4.5 19.5 5.5 15 15.5 5a2 2 0 0 1 3.5 3.5L9 18.5 4.5 19.5ZM14 6.5l3.5 3.5"/>',
  arrowDown: '<path d="M12 4v15M6 13l6 6 6-6"/>',
};

export function icon(name, { size = 18, className = '' } = {}) {
  const content = PATHS[name] ?? '';
  return `<svg class="icon ${className}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${content}</svg>`;
}

export const LOGO_MARK = `<svg class="brand-mark" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
  <rect x="2" y="2" width="60" height="60" rx="17" fill="#174a3b"/>
  <path d="M32 34 17 19M32 34l14-14M32 34 20 47M32 34l14 10" stroke="#faf3e3" stroke-width="4.2" stroke-linecap="round" fill="none"/>
  <circle cx="17" cy="19" r="5.4" fill="#e06a4f"/>
  <circle cx="46" cy="20" r="5.4" fill="#faf3e3"/>
  <circle cx="20" cy="47" r="5.4" fill="#faf3e3"/>
  <circle cx="46" cy="44" r="5.4" fill="#74c69d"/>
  <circle cx="32" cy="34" r="8" fill="#faf3e3"/>
  <circle cx="32" cy="34" r="3.4" fill="#174a3b"/>
</svg>`;

export const TRAFFIC_LIGHT = `<span class="traffic-light" aria-hidden="true"><i class="tl-red"></i><i class="tl-amber"></i><i class="tl-green"></i></span>`;
