import { keapRequest, path } from '../client.js';
import { optionalString, requiredId } from '../validate.js';
import { LIST_PROPS, READ_ONLY, idProp, listQuery } from './shared.js';
import type { ToolDef } from './types.js';

export const OPPORTUNITY_TOOLS: ToolDef[] = [
  {
    tier: 'read',
    tool: {
      name: 'keap_list_opportunities',
      description: 'List/search Keap sales opportunities (pipeline deals) with optional filter and paging.',
      annotations: READ_ONLY,
      inputSchema: {
        type: 'object',
        properties: { ...LIST_PROPS },
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => keapRequest(creds, { path: '/opportunities', query: listQuery(args) }),
  },
  {
    tier: 'read',
    tool: {
      name: 'keap_get_opportunity',
      description: 'Retrieve a single Keap opportunity by id.',
      annotations: READ_ONLY,
      inputSchema: {
        type: 'object',
        properties: {
          opportunity_id: idProp('Opportunity id.'),
          fields: LIST_PROPS.fields,
        },
        required: ['opportunity_id'],
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => {
      const opportunityId = requiredId(args, 'opportunity_id');
      return keapRequest(creds, {
        path: path`/opportunities/${opportunityId}`,
        query: { fields: optionalString(args, 'fields', { max: 2000 }) },
      });
    },
  },
  {
    tier: 'read',
    tool: {
      name: 'keap_list_opportunity_stages',
      description: 'List Keap opportunity pipeline stages.',
      annotations: READ_ONLY,
      inputSchema: {
        type: 'object',
        properties: { ...LIST_PROPS },
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => keapRequest(creds, { path: '/opportunities/stages', query: listQuery(args) }),
  },
];
