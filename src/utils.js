export function uid(prefix = 'id') {
  let random;
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    random = crypto.randomUUID();
  } else {
    random = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
  return `${prefix}-${random}`;
}

export function shuffle(items, rng = Math.random) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);
}

export function normalizeWhitespace(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

export function truncate(value, maxLength) {
  const text = String(value ?? '');
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 1))}…`;
}

/**
 * Escape model-generated text, then apply a small, safe subset of markdown
 * (bold and inline code) for feedback rendered in the UI.
 */
export function richText(value) {
  return escapeHtml(value)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\n/g, '<br>');
}

export function formatMinutes(totalMinutes, language = 'en') {
  const minutes = Math.max(0, Math.round(Number(totalMinutes) || 0));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (language === 'fr') return remainder ? `${hours} h ${remainder}` : `${hours} h`;
  return remainder ? `${hours} hr ${remainder} min` : `${hours} hr`;
}

export function formatMark(value) {
  const number = Number(value) || 0;
  return String(Math.round(number * 10) / 10);
}

export function formatDate(timestamp, language = 'en', options = {}) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';
  const locale = language === 'fr' ? 'fr-FR' : 'en-US';
  try {
    return new Intl.DateTimeFormat(locale, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      ...options,
    }).format(date);
  } catch {
    return date.toLocaleDateString();
  }
}

export function pluralize(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function debounce(fn, wait) {
  let handle = null;
  let lastArgs = null;

  const wrapped = (...args) => {
    lastArgs = args;
    if (handle) clearTimeout(handle);
    handle = setTimeout(() => {
      handle = null;
      const argsToUse = lastArgs;
      lastArgs = null;
      fn(...argsToUse);
    }, wait);
  };

  wrapped.flush = () => {
    if (!handle) return;
    clearTimeout(handle);
    handle = null;
    const argsToUse = lastArgs;
    lastArgs = null;
    fn(...argsToUse);
  };

  wrapped.cancel = () => {
    if (handle) clearTimeout(handle);
    handle = null;
    lastArgs = null;
  };

  wrapped.pending = () => handle !== null;
  return wrapped;
}

export function slugify(value) {
  const slug = String(value ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || 'study-session';
}
