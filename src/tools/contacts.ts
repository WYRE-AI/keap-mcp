import { ArgumentError } from '../types.js';
import { keapRequest, path } from '../client.js';
import { optionalObject, optionalString, requiredId } from '../validate.js';
import { LIST_PROPS, READ_ONLY, WRITE, WRITE_DESTRUCTIVE, idProp, listQuery } from './shared.js';
import type { ToolDef } from './types.js';

export const CONTACT_TOOLS: ToolDef[] = [
  {
    tier: 'read',
    tool: {
      name: 'keap_list_contacts',
      description: 'List/search Keap contacts with optional filter, field selection, sorting, and paging.',
      annotations: READ_ONLY,
      inputSchema: {
        type: 'object',
        properties: { ...LIST_PROPS },
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => keapRequest(creds, { path: '/contacts', query: listQuery(args) }),
  },
  {
    tier: 'read',
    tool: {
      name: 'keap_get_contact',
      description: 'Retrieve a single Keap contact by id.',
      annotations: READ_ONLY,
      inputSchema: {
        type: 'object',
        properties: {
          contact_id: idProp('Contact id.'),
          fields: LIST_PROPS.fields,
        },
        required: ['contact_id'],
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => {
      const contactId = requiredId(args, 'contact_id');
      return keapRequest(creds, {
        path: path`/contacts/${contactId}`,
        query: { fields: optionalString(args, 'fields', { max: 2000 }) },
      });
    },
  },
  {
    tier: 'write',
    tool: {
      name: 'keap_create_contact',
      description: 'Create a Keap contact. Pass the contact body fields Keap REST v2 accepts (email_addresses, given_name, family_name, phone_numbers, etc.).',
      annotations: WRITE,
      inputSchema: {
        type: 'object',
        properties: {
          contact: {
            type: 'object',
            description: 'Contact payload (given_name, family_name, email_addresses, phone_numbers, company, ...).',
            additionalProperties: true,
          },
        },
        required: ['contact'],
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => {
      const contact = optionalObject(args, 'contact');
      if (!contact) throw new ArgumentError('"contact" is required.');
      return keapRequest(creds, { method: 'POST', path: '/contacts', json: contact });
    },
  },
  {
    tier: 'write',
    tool: {
      name: 'keap_update_contact',
      description:
        '⚠ HIGH-IMPACT: Update a Keap contact by id (PATCH). Field changes can trigger Keap automations. Pass only the fields to change.',
      annotations: WRITE_DESTRUCTIVE,
      inputSchema: {
        type: 'object',
        properties: {
          contact_id: idProp('Contact id.'),
          contact: {
            type: 'object',
            description: 'Partial contact payload with fields to update.',
            additionalProperties: true,
          },
          update_mask: {
            type: 'array',
            items: { type: 'string' },
            maxItems: 50,
            description: 'Optional field mask (update_mask query) listing fields to update.',
          },
        },
        required: ['contact_id', 'contact'],
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => {
      const contactId = requiredId(args, 'contact_id');
      const contact = optionalObject(args, 'contact');
      if (!contact) throw new ArgumentError('"contact" is required.');
      const rawMask = args.update_mask;
      if (rawMask !== undefined && (!Array.isArray(rawMask) || rawMask.some((v) => typeof v !== 'string'))) {
        throw new ArgumentError('"update_mask" must be an array of strings.');
      }
      const mask = (rawMask as string[] | undefined)?.slice(0, 50);
      return keapRequest(creds, {
        method: 'PATCH',
        path: path`/contacts/${contactId}`,
        query: mask?.length ? { update_mask: mask.join(',') } : undefined,
        json: contact,
      });
    },
  },
];
