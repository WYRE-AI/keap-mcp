import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import { optionalInt, optionalString } from '../validate.js';
import type { ToolArgs } from './types.js';

export const READ_ONLY: ToolAnnotations = { readOnlyHint: true, openWorldHint: true };

export const WRITE: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: true,
};

export const WRITE_DESTRUCTIVE: ToolAnnotations = { ...WRITE, destructiveHint: true };

export const ADMIN: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: true,
};

export const MAX_PAGE_SIZE = 1000;

export const LIST_PROPS = {
  filter: {
    type: 'string',
    maxLength: 2000,
    description:
      'Optional Keap filter expression, e.g. email==john* or given_name==Mar*. Operators must be URL-safe; this server sends the value as a query parameter.',
  },
  order_by: {
    type: 'string',
    maxLength: 100,
    description: 'Attribute and direction, e.g. "create_time desc" or "id asc".',
  },
  page_size: {
    type: 'integer',
    minimum: 1,
    maximum: MAX_PAGE_SIZE,
    description: `Results per page (1-${MAX_PAGE_SIZE}). Default 50.`,
  },
  page_token: {
    type: 'string',
    maxLength: 500,
    description: 'Opaque page token from a previous list response.',
  },
  fields: {
    type: 'string',
    maxLength: 2000,
    description: 'Comma-delimited list of fields to include in the response.',
  },
} as const;

export const CONFIRM_PROP = {
  confirm: {
    type: 'boolean',
    description: 'Must be true. Set only after the user has explicitly confirmed this exact action and target.',
  },
} as const;

export function idProp(description: string) {
  return { type: 'string', pattern: '^[0-9]{1,18}$', description } as const;
}

/** Shared list query params from tool args. */
export function listQuery(args: ToolArgs, defaultSize = 50): Record<string, string | number | undefined> {
  return {
    filter: optionalString(args, 'filter', { max: 2000 }),
    order_by: optionalString(args, 'order_by', { max: 100 }),
    page_size: optionalInt(args, 'page_size', { min: 1, max: MAX_PAGE_SIZE }) ?? defaultSize,
    page_token: optionalString(args, 'page_token', { max: 500 }),
    fields: optionalString(args, 'fields', { max: 2000 }),
  };
}
