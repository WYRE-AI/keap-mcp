/**
 * Output hygiene for anything returned to the model or written to logs.
 * Redact first, then truncate, so a secret straddling the truncation
 * boundary can never survive as a partial prefix.
 */

export const REDACTED = '[REDACTED]';

const SENSITIVE_KEY_FRAGMENTS = [
  'password',
  'passcode',
  'passphrase',
  'secret',
  'token',
  'apikey',
  'authorization',
  'cookie',
  'credential',
];

// Opaque pagination cursors that callers must echo back unchanged as page_token.
const PAGINATION_KEYS = new Set(['nextpagetoken', 'pagetoken', 'previouspagetoken']);

function isSensitiveKey(key: string): boolean {
  const k = key.toLowerCase().replace(/[_-]/g, '');
  if (PAGINATION_KEYS.has(k)) return false;
  return SENSITIVE_KEY_FRAGMENTS.some((f) => k.includes(f));
}

/** Recursively replaces string values under sensitive keys. Returns a new value; the input is not mutated. */
export function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 64) return REDACTED;
  if (Array.isArray(value)) return value.map((v) => redactValue(v, depth + 1));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveKey(key) && (typeof v === 'string' || Array.isArray(v))) {
        out[key] = typeof v === 'string' && v.length === 0 ? v : REDACTED;
      } else {
        out[key] = redactValue(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

const BEARER = /\bBearer\s/gi;
const NON_SPACE = /\S/g;

function isBearerChar(c: number): boolean {
  return (
    (c >= 0x61 && c <= 0x7a) ||
    (c >= 0x41 && c <= 0x5a) ||
    (c >= 0x30 && c <= 0x39) ||
    c === 0x2e ||
    c === 0x2d ||
    c === 0x5f ||
    c === 0x7e ||
    c === 0x2b ||
    c === 0x2f
  );
}

function redactBearer(text: string): string {
  const out: string[] = [];
  let copied = 0;
  BEARER.lastIndex = 0;
  for (let m = BEARER.exec(text); m; m = BEARER.exec(text)) {
    NON_SPACE.lastIndex = m.index + m[0].length;
    let j = NON_SPACE.exec(text)?.index ?? text.length;
    const valueStart = j;
    while (j < text.length && isBearerChar(text.charCodeAt(j))) j++;
    if (j > valueStart) {
      while (text.charCodeAt(j) === 0x3d) j++;
      out.push(text.slice(copied, m.index), REDACTED);
      copied = j;
    }
    BEARER.lastIndex = j;
  }
  out.push(text.slice(copied));
  return out.join('');
}

/** Pattern-based redaction plus exact removal of any secrets known for this request. */
export function redactText(text: string, knownSecrets: readonly (string | undefined)[] = []): string {
  let out = text;
  for (const secret of knownSecrets) {
    if (secret && secret.length >= 4) out = out.split(secret).join(REDACTED);
  }
  return redactBearer(out);
}

export function truncate(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const omitted = text.length - maxChars;
  return `${text.slice(0, maxChars)}\n\n[truncated: ${omitted} more characters omitted. Narrow the query with filter, page_size, or page_token.]`;
}

const PAGE_KEYS = ['records', 'contacts', 'companies', 'opportunities', 'tags', 'tasks', 'notes', 'users'];

function pageKey(value: unknown): string | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return PAGE_KEYS.find((k) => Array.isArray((value as Record<string, unknown>)[k]));
}

function shrinkPage(text: string, key: string, maxChars: number, redact: (s: string) => string): string | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (pageKey(parsed) !== key) return undefined;
  const page = parsed as Record<string, unknown>;
  const list = page[key] as unknown[];
  const total = list.length;
  const fields = JSON.stringify({ ...page, [key]: undefined }).slice(1, -1);
  const items = list.map((v) => JSON.stringify(v) ?? 'null');
  const build = (n: number, hint: string) => {
    const meta = JSON.stringify({
      truncated: true,
      returned_items: n,
      total_items_in_page: total,
      truncation_hint: hint,
    }).slice(1, -1);
    return redact(`{${fields ? `${fields},` : ''}${meta},${JSON.stringify(key)}:[${items.slice(0, n).join(',')}]}`);
  };
  const fitHint = (n: number) =>
    `Only the first ${n} of ${total} items in this page fit in the response. Repeat with a smaller page_size, or narrow the filter.`;

  let lo = 0;
  let hi = total;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (build(mid, fitHint(mid)).length <= maxChars) lo = mid;
    else hi = mid - 1;
  }
  if (lo > 0) return build(lo, fitHint(lo));
  return undefined;
}

/** Serializes, redacts, then fits the cap. The single exit path for tool output. */
export function renderSafe(value: unknown, maxChars: number, knownSecrets: readonly (string | undefined)[] = []): string {
  const redact = (text: string) => redactText(text, knownSecrets);
  if (typeof value === 'string') return truncate(redact(value), maxChars);
  const redacted = redactValue(value);
  const text = redact(JSON.stringify(redacted, null, 2) ?? 'null');
  if (text.length <= maxChars) return text;
  const key = pageKey(redacted);
  return (key && shrinkPage(text, key, maxChars, redact)) || truncate(text, maxChars);
}
