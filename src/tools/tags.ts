import { keapRequest, path } from '../client.js';
import { idList, optionalString, requiredId } from '../validate.js';
import { LIST_PROPS, READ_ONLY, WRITE, idProp, listQuery } from './shared.js';
import type { ToolDef } from './types.js';

export const TAG_TOOLS: ToolDef[] = [
  {
    tier: 'read',
    tool: {
      name: 'keap_list_tags',
      description: 'List/search Keap tags with optional filter and paging.',
      annotations: READ_ONLY,
      inputSchema: {
        type: 'object',
        properties: { ...LIST_PROPS },
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => keapRequest(creds, { path: '/tags', query: listQuery(args) }),
  },
  {
    tier: 'read',
    tool: {
      name: 'keap_get_tag',
      description: 'Retrieve a single Keap tag by id.',
      annotations: READ_ONLY,
      inputSchema: {
        type: 'object',
        properties: {
          tag_id: idProp('Tag id.'),
        },
        required: ['tag_id'],
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => {
      const tagId = requiredId(args, 'tag_id');
      return keapRequest(creds, { path: path`/tags/${tagId}` });
    },
  },
  {
    tier: 'read',
    tool: {
      name: 'keap_list_contact_tags',
      description: 'List tags currently applied to a Keap contact.',
      annotations: READ_ONLY,
      inputSchema: {
        type: 'object',
        properties: {
          contact_id: idProp('Contact id.'),
          filter: LIST_PROPS.filter,
          order_by: LIST_PROPS.order_by,
          page_size: LIST_PROPS.page_size,
          page_token: LIST_PROPS.page_token,
        },
        required: ['contact_id'],
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => {
      const contactId = requiredId(args, 'contact_id');
      return keapRequest(creds, {
        path: path`/contacts/${contactId}/tags`,
        query: {
          filter: optionalString(args, 'filter', { max: 2000 }),
          order_by: optionalString(args, 'order_by', { max: 100 }),
          page_size: listQuery(args).page_size,
          page_token: optionalString(args, 'page_token', { max: 500 }),
        },
      });
    },
  },
  {
    tier: 'write',
    tool: {
      name: 'keap_apply_tags',
      description: 'Apply one Keap tag to one or more contacts (POST /tags/{tag_id}/contacts:applyTags).',
      annotations: WRITE,
      inputSchema: {
        type: 'object',
        properties: {
          tag_id: idProp('Tag id to apply.'),
          contact_ids: {
            type: 'array',
            items: { type: 'string', pattern: '^[0-9]{1,18}$' },
            minItems: 1,
            maxItems: 100,
            description: 'Contact ids that should receive the tag.',
          },
        },
        required: ['tag_id', 'contact_ids'],
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => {
      const tagId = requiredId(args, 'tag_id');
      const contactIds = idList(args, 'contact_ids', { max: 100 });
      return keapRequest(creds, {
        method: 'POST',
        path: path`/tags/${tagId}/contacts:applyTags`,
        json: { contact_ids: contactIds },
      });
    },
  },
  {
    tier: 'write',
    tool: {
      name: 'keap_remove_tags',
      description: 'Remove one Keap tag from one or more contacts (POST /tags/{tag_id}/contacts:removeTags).',
      annotations: WRITE,
      inputSchema: {
        type: 'object',
        properties: {
          tag_id: idProp('Tag id to remove.'),
          contact_ids: {
            type: 'array',
            items: { type: 'string', pattern: '^[0-9]{1,18}$' },
            minItems: 1,
            maxItems: 100,
            description: 'Contact ids that should lose the tag.',
          },
        },
        required: ['tag_id', 'contact_ids'],
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => {
      const tagId = requiredId(args, 'tag_id');
      const contactIds = idList(args, 'contact_ids', { max: 100 });
      return keapRequest(creds, {
        method: 'POST',
        path: path`/tags/${tagId}/contacts:removeTags`,
        json: { contact_ids: contactIds },
      });
    },
  },
];
