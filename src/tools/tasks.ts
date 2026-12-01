import { ArgumentError } from '../types.js';
import { keapRequest, path } from '../client.js';
import { optionalObject, optionalString, requiredId } from '../validate.js';
import { LIST_PROPS, READ_ONLY, WRITE, idProp, listQuery } from './shared.js';
import type { ToolDef } from './types.js';

export const TASK_TOOLS: ToolDef[] = [
  {
    tier: 'read',
    tool: {
      name: 'keap_list_tasks',
      description: 'List/search Keap tasks with optional filter (contact_id, user_id, is_completed, ...) and paging.',
      annotations: READ_ONLY,
      inputSchema: {
        type: 'object',
        properties: { ...LIST_PROPS },
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => keapRequest(creds, { path: '/tasks', query: listQuery(args) }),
  },
  {
    tier: 'read',
    tool: {
      name: 'keap_get_task',
      description: 'Retrieve a single Keap task by id.',
      annotations: READ_ONLY,
      inputSchema: {
        type: 'object',
        properties: {
          task_id: idProp('Task id.'),
          fields: LIST_PROPS.fields,
        },
        required: ['task_id'],
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => {
      const taskId = requiredId(args, 'task_id');
      return keapRequest(creds, {
        path: path`/tasks/${taskId}`,
        query: { fields: optionalString(args, 'fields', { max: 2000 }) },
      });
    },
  },
  {
    tier: 'write',
    tool: {
      name: 'keap_create_task',
      description: 'Create a Keap task. Pass the task body (title, contact_id, due_time, assigned_to_user_id, priority, ...).',
      annotations: WRITE,
      inputSchema: {
        type: 'object',
        properties: {
          task: {
            type: 'object',
            description: 'Task payload accepted by POST /crm/rest/v2/tasks.',
            additionalProperties: true,
          },
        },
        required: ['task'],
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => {
      const task = optionalObject(args, 'task');
      if (!task) throw new ArgumentError('"task" is required.');
      return keapRequest(creds, { method: 'POST', path: '/tasks', json: task });
    },
  },
];
