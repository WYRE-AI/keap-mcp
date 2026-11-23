import { keapRequest, path } from '../client.js';
import { optionalString, requiredId } from '../validate.js';
import { LIST_PROPS, READ_ONLY, idProp, listQuery } from './shared.js';
import type { ToolDef } from './types.js';

export const USER_TOOLS: ToolDef[] = [
  {
    tier: 'read',
    tool: {
      name: 'keap_list_users',
      description: 'List Keap users (account operators). Useful for assigning tasks/opportunities.',
      annotations: READ_ONLY,
      inputSchema: {
        type: 'object',
        properties: { ...LIST_PROPS },
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => keapRequest(creds, { path: '/users', query: listQuery(args) }),
  },
  {
    tier: 'read',
    tool: {
      name: 'keap_get_user',
      description: 'Retrieve a single Keap user by id.',
      annotations: READ_ONLY,
      inputSchema: {
        type: 'object',
        properties: {
          user_id: idProp('User id.'),
          fields: LIST_PROPS.fields,
        },
        required: ['user_id'],
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => {
      const userId = requiredId(args, 'user_id');
      return keapRequest(creds, {
        path: path`/users/${userId}`,
        query: { fields: optionalString(args, 'fields', { max: 2000 }) },
      });
    },
  },
];
