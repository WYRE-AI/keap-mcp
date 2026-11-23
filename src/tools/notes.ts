import { ArgumentError } from '../types.js';
import { keapRequest, path } from '../client.js';
import { optionalObject, optionalString, requiredId } from '../validate.js';
import { LIST_PROPS, READ_ONLY, WRITE, idProp, listQuery } from './shared.js';
import type { ToolDef } from './types.js';

export const NOTE_TOOLS: ToolDef[] = [
  {
    tier: 'read',
    tool: {
      name: 'keap_list_notes',
      description:
        'List Keap notes. Prefer contact_id to list notes for one contact; omit it to list across the account (GET /notes).',
      annotations: READ_ONLY,
      inputSchema: {
        type: 'object',
        properties: {
          contact_id: idProp('Optional contact id. When set, lists notes for that contact.'),
          ...LIST_PROPS,
        },
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => {
      const contactId = optionalString(args, 'contact_id', { max: 18, pattern: /^[0-9]{1,18}$/ });
      const query = listQuery(args);
      if (contactId) {
        return keapRequest(creds, { path: path`/contacts/${contactId}/notes`, query });
      }
      return keapRequest(creds, { path: '/notes', query });
    },
  },
  {
    tier: 'read',
    tool: {
      name: 'keap_get_note',
      description: 'Retrieve a single Keap note. Requires contact_id and note_id.',
      annotations: READ_ONLY,
      inputSchema: {
        type: 'object',
        properties: {
          contact_id: idProp('Contact id that owns the note.'),
          note_id: idProp('Note id.'),
        },
        required: ['contact_id', 'note_id'],
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => {
      const contactId = requiredId(args, 'contact_id');
      const noteId = requiredId(args, 'note_id');
      return keapRequest(creds, { path: path`/contacts/${contactId}/notes/${noteId}` });
    },
  },
  {
    tier: 'write',
    tool: {
      name: 'keap_create_note',
      description: 'Create a note on a Keap contact. Pass contact_id plus a note body (title, body/text, type, ...).',
      annotations: WRITE,
      inputSchema: {
        type: 'object',
        properties: {
          contact_id: idProp('Contact id to attach the note to.'),
          note: {
            type: 'object',
            description: 'Note payload accepted by POST /crm/rest/v2/contacts/{contact_id}/notes.',
            additionalProperties: true,
          },
          title: {
            type: 'string',
            maxLength: 500,
            description: 'Optional shorthand: note title when not using the full note object.',
          },
          body: {
            type: 'string',
            maxLength: 20_000,
            description: 'Optional shorthand: note body/text when not using the full note object.',
          },
        },
        required: ['contact_id'],
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => {
      const contactId = requiredId(args, 'contact_id');
      let note = optionalObject(args, 'note');
      if (!note) {
        const title = optionalString(args, 'title', { max: 500 });
        const body = optionalString(args, 'body', { max: 20_000 });
        if (!title && !body) {
          throw new ArgumentError('Provide "note" or at least one of "title" / "body".');
        }
        note = {};
        if (title) note.title = title;
        if (body) note.body = body;
      }
      return keapRequest(creds, {
        method: 'POST',
        path: path`/contacts/${contactId}/notes`,
        json: note,
      });
    },
  },
];
