import { keapRequest, path } from '../client.js';
import { optionalString, requiredId } from '../validate.js';
import { LIST_PROPS, READ_ONLY, idProp, listQuery } from './shared.js';
import type { ToolDef } from './types.js';

export const COMPANY_TOOLS: ToolDef[] = [
  {
    tier: 'read',
    tool: {
      name: 'keap_list_companies',
      description: 'List/search Keap companies with optional filter, sorting, and paging.',
      annotations: READ_ONLY,
      inputSchema: {
        type: 'object',
        properties: { ...LIST_PROPS },
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => keapRequest(creds, { path: '/companies', query: listQuery(args) }),
  },
  {
    tier: 'read',
    tool: {
      name: 'keap_get_company',
      description: 'Retrieve a single Keap company by id.',
      annotations: READ_ONLY,
      inputSchema: {
        type: 'object',
        properties: {
          company_id: idProp('Company id.'),
          fields: LIST_PROPS.fields,
        },
        required: ['company_id'],
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => {
      const companyId = requiredId(args, 'company_id');
      return keapRequest(creds, {
        path: path`/companies/${companyId}`,
        query: { fields: optionalString(args, 'fields', { max: 2000 }) },
      });
    },
  },
];
