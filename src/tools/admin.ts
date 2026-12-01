import { ArgumentError } from '../types.js';
import { keapRequest, path } from '../client.js';
import { idList, optionalObject, optionalString, requiredId, requireConfirm } from '../validate.js';
import { ADMIN, CONFIRM_PROP, idProp } from './shared.js';
import type { ToolDef } from './types.js';

/**
 * Admin-tier tools are off by default (KEAP_TOOL_TIERS must include `admin`).
 * User/account/settings changes, destructive deletes, taxonomy creation, and
 * tag apply/remove (which can fan out Keap campaign automations) live here.
 */
export const ADMIN_TOOLS: ToolDef[] = [
  {
    tier: 'admin',
    tool: {
      name: 'keap_apply_tags',
      description:
        '⚠ HIGH-IMPACT: Apply one Keap tag to up to 100 contacts. Tag application can start campaign automations and outbound messages. Requires confirm:true and KEAP_TOOL_TIERS including admin.',
      annotations: ADMIN,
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
          ...CONFIRM_PROP,
        },
        required: ['tag_id', 'contact_ids', 'confirm'],
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => {
      requireConfirm(args);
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
    tier: 'admin',
    tool: {
      name: 'keap_remove_tags',
      description:
        '⚠ DESTRUCTIVE: Remove one Keap tag from up to 100 contacts. Tag removal can stop campaign automations. Requires confirm:true and KEAP_TOOL_TIERS including admin.',
      annotations: ADMIN,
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
          ...CONFIRM_PROP,
        },
        required: ['tag_id', 'contact_ids', 'confirm'],
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => {
      requireConfirm(args);
      const tagId = requiredId(args, 'tag_id');
      const contactIds = idList(args, 'contact_ids', { max: 100 });
      return keapRequest(creds, {
        method: 'POST',
        path: path`/tags/${tagId}/contacts:removeTags`,
        json: { contact_ids: contactIds },
      });
    },
  },
  {
    tier: 'admin',
    tool: {
      name: 'keap_create_tag',
      description:
        '⚠ HIGH-IMPACT: Create a new Keap tag (account taxonomy change). Requires confirm:true and KEAP_TOOL_TIERS including admin.',
      annotations: ADMIN,
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', maxLength: 255, description: 'Tag name.' },
          description: { type: 'string', maxLength: 2000, description: 'Optional tag description.' },
          category_id: idProp('Optional tag category id.'),
          ...CONFIRM_PROP,
        },
        required: ['name', 'confirm'],
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => {
      requireConfirm(args);
      const name = optionalString(args, 'name', { max: 255 });
      if (!name) throw new ArgumentError('"name" is required.');
      const body: Record<string, unknown> = { name };
      const description = optionalString(args, 'description', { max: 2000 });
      if (description) body.description = description;
      const categoryId = optionalString(args, 'category_id', { max: 18, pattern: /^[0-9]{1,18}$/ });
      if (categoryId) body.category = { id: categoryId };
      return keapRequest(creds, { method: 'POST', path: '/tags', json: body });
    },
  },
  {
    tier: 'admin',
    tool: {
      name: 'keap_delete_contact',
      description: '⚠ DESTRUCTIVE: Permanently delete a Keap contact. Requires confirm:true and KEAP_TOOL_TIERS including admin.',
      annotations: ADMIN,
      inputSchema: {
        type: 'object',
        properties: {
          contact_id: idProp('Contact id to delete.'),
          ...CONFIRM_PROP,
        },
        required: ['contact_id', 'confirm'],
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => {
      requireConfirm(args);
      const contactId = requiredId(args, 'contact_id');
      return keapRequest(creds, { method: 'DELETE', path: path`/contacts/${contactId}` });
    },
  },
  {
    tier: 'admin',
    tool: {
      name: 'keap_update_user',
      description:
        '⚠ HIGH-IMPACT: Update a Keap user record (account identity change). Requires confirm:true and KEAP_TOOL_TIERS including admin.',
      annotations: ADMIN,
      inputSchema: {
        type: 'object',
        properties: {
          user_id: idProp('User id.'),
          user: {
            type: 'object',
            description: 'Partial user payload for PATCH /users/{user_id}.',
            additionalProperties: true,
          },
          ...CONFIRM_PROP,
        },
        required: ['user_id', 'user', 'confirm'],
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => {
      requireConfirm(args);
      const userId = requiredId(args, 'user_id');
      const user = optionalObject(args, 'user');
      if (!user) throw new ArgumentError('"user" is required.');
      return keapRequest(creds, { method: 'PATCH', path: path`/users/${userId}`, json: user });
    },
  },
  {
    tier: 'admin',
    tool: {
      name: 'keap_delete_tag',
      description: '⚠ DESTRUCTIVE: Delete a Keap tag from the account. Requires confirm:true and KEAP_TOOL_TIERS including admin.',
      annotations: ADMIN,
      inputSchema: {
        type: 'object',
        properties: {
          tag_id: idProp('Tag id to delete.'),
          ...CONFIRM_PROP,
        },
        required: ['tag_id', 'confirm'],
        additionalProperties: false,
      },
    },
    handler: async (args, creds) => {
      requireConfirm(args);
      const tagId = requiredId(args, 'tag_id');
      return keapRequest(creds, { method: 'DELETE', path: path`/tags/${tagId}` });
    },
  },
];
