import { ArgumentError } from './types.js';

type Args = Record<string, unknown>;

/**
 * Rejects path segments that could change which Keap endpoint is hit:
 * empty, `.`, `..`, anything containing `/` or `\`, percent-encoded
 * separators, or control characters. Callers still encodeURIComponent.
 */
export function assertSafePathSegment(value: string, label = 'path parameter'): string {
  if (
    value.length === 0 ||
    value === '.' ||
    value === '..' ||
    /[/\\]/.test(value) ||
    /%(2f|5c|2e)/i.test(value) ||
    // eslint-disable-next-line no-control-regex
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    throw new ArgumentError(`Invalid ${label}: must be a single path segment without ".", "..", or "/".`);
  }
  return value;
}

export function optionalString(args: Args, key: string, opts: { max?: number; pattern?: RegExp } = {}): string | undefined {
  const v = args[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string') throw new ArgumentError(`"${key}" must be a string.`);
  const trimmed = v.trim();
  if (trimmed.length === 0) return undefined;
  if (trimmed.length > (opts.max ?? 1000)) throw new ArgumentError(`"${key}" is too long (max ${opts.max ?? 1000}).`);
  if (opts.pattern && !opts.pattern.test(trimmed)) throw new ArgumentError(`"${key}" has an invalid format.`);
  return trimmed;
}

export function requiredString(args: Args, key: string, opts: { max?: number; pattern?: RegExp } = {}): string {
  const v = optionalString(args, key, opts);
  if (v === undefined) throw new ArgumentError(`"${key}" is required.`);
  return v;
}

const KEAP_ID = /^[0-9]{1,18}$/;

/** Keap object ids are numeric strings. Accepts a number or digit string. */
export function requiredId(args: Args, key: string): string {
  const v = args[key];
  const s = typeof v === 'number' && Number.isInteger(v) && v >= 0 ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (!s) throw new ArgumentError(`"${key}" is required.`);
  assertSafePathSegment(s, key);
  if (!KEAP_ID.test(s)) throw new ArgumentError(`"${key}" must be a numeric Keap id.`);
  return s;
}

export function optionalId(args: Args, key: string): string | undefined {
  if (args[key] === undefined || args[key] === null || args[key] === '') return undefined;
  return requiredId(args, key);
}

export function idList(args: Args, key: string, opts: { min?: number; max: number }): string[] {
  const v = args[key];
  if (!Array.isArray(v)) throw new ArgumentError(`"${key}" must be an array of numeric Keap ids.`);
  const ids = v.map((item, i) => requiredId({ [`${key}[${i}]`]: item }, `${key}[${i}]`));
  const unique = [...new Set(ids)];
  if (unique.length < (opts.min ?? 1)) throw new ArgumentError(`"${key}" needs at least ${opts.min ?? 1} id(s).`);
  if (unique.length > opts.max) throw new ArgumentError(`"${key}" accepts at most ${opts.max} ids per call.`);
  return unique;
}

export function optionalInt(args: Args, key: string, opts: { min: number; max: number }): number | undefined {
  const v = args[key];
  if (v === undefined || v === null) return undefined;
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isInteger(n)) throw new ArgumentError(`"${key}" must be an integer.`);
  if (n < opts.min || n > opts.max) throw new ArgumentError(`"${key}" must be between ${opts.min} and ${opts.max}.`);
  return n;
}

export function optionalBool(args: Args, key: string): boolean | undefined {
  const v = args[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'boolean') throw new ArgumentError(`"${key}" must be a boolean.`);
  return v;
}

export function optionalObject(args: Args, key: string): Record<string, unknown> | undefined {
  const v = args[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'object' || Array.isArray(v)) throw new ArgumentError(`"${key}" must be an object.`);
  return v as Record<string, unknown>;
}

/** Requires the explicit `confirm: true` flag on admin-tier tools. */
export function requireConfirm(args: Args): void {
  if (args.confirm !== true) {
    throw new ArgumentError('This is an admin-tier action. Confirm with the user, then call again with "confirm": true.');
  }
}
