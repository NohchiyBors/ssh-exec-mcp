import { getGroups, getGroup, getHost, saveGroup, deleteGroup, resolveTargets } from '../config.js';
import type { HostGroup } from '../types.js';

export const groupTools = {
  group_create: {
    description: 'Create a named group of hosts for batch operations',
    inputSchema: {
      type: 'object',
      properties: {
        name:        { type: 'string', description: 'Group name (e.g. "web-servers", "prod")' },
        hosts:       { type: 'array', items: { type: 'string' }, description: 'List of host aliases to include' },
        description: { type: 'string', description: 'What this group represents', default: '' },
      },
      required: ['name', 'hosts'],
    },
    async handler(args: Record<string, unknown>) {
      const name   = String(args.name);
      const hosts  = (args.hosts as string[]).map(String);
      const desc   = String(args.description ?? '');

      const group: HostGroup = { name, hosts, description: desc, createdAt: new Date().toISOString() };
      saveGroup(group);
      return { success: true, message: `Group "${name}" created with ${hosts.length} host(s)`, group };
    },
  },

  group_add_host: {
    description: 'Add one or more hosts to an existing group',
    inputSchema: {
      type: 'object',
      properties: {
        group: { type: 'string', description: 'Group name' },
        hosts: { type: 'array', items: { type: 'string' }, description: 'Host aliases to add' },
      },
      required: ['group', 'hosts'],
    },
    async handler(args: Record<string, unknown>) {
      const groupName = String(args.group);
      const toAdd     = (args.hosts as string[]).map(String);
      const existing  = getGroup(groupName);
      if (!existing) return { success: false, error: `Group "${groupName}" not found` };

      const updated = { ...existing, hosts: [...new Set([...existing.hosts, ...toAdd])] };
      saveGroup(updated);
      return { success: true, message: `Added ${toAdd.join(', ')} to group "${groupName}"`, hosts: updated.hosts };
    },
  },

  group_remove_host: {
    description: 'Remove one or more hosts from a group',
    inputSchema: {
      type: 'object',
      properties: {
        group: { type: 'string', description: 'Group name' },
        hosts: { type: 'array', items: { type: 'string' }, description: 'Host aliases to remove' },
      },
      required: ['group', 'hosts'],
    },
    async handler(args: Record<string, unknown>) {
      const groupName = String(args.group);
      const toRemove  = new Set((args.hosts as string[]).map(String));
      const existing  = getGroup(groupName);
      if (!existing) return { success: false, error: `Group "${groupName}" not found` };

      const updated = { ...existing, hosts: existing.hosts.filter((h) => !toRemove.has(h)) };
      saveGroup(updated);
      return { success: true, message: `Removed from group "${groupName}"`, hosts: updated.hosts };
    },
  },

  group_delete: {
    description: 'Delete a host group (hosts themselves are not affected)',
    inputSchema: {
      type: 'object',
      properties: { name: { type: 'string', description: 'Group name to delete' } },
      required: ['name'],
    },
    async handler(args: Record<string, unknown>) {
      const name    = String(args.name);
      const deleted = deleteGroup(name);
      if (!deleted) return { success: false, error: `Group "${name}" not found` };
      return { success: true, message: `Group "${name}" deleted` };
    },
  },

  group_list: {
    description: 'List all host groups with their members',
    inputSchema: { type: 'object', properties: {} },
    async handler(_args: Record<string, unknown>) {
      const groups = getGroups();
      const list   = Object.values(groups).map((g) => ({
        name:        g.name,
        description: g.description,
        hostCount:   g.hosts.length,
        hosts:       g.hosts,
        createdAt:   g.createdAt,
      }));
      return { count: list.length, groups: list };
    },
  },

  group_resolve: {
    description: 'Preview which hosts a list of aliases/hostnames/groups resolves to',
    inputSchema: {
      type: 'object',
      properties: {
        targets: { type: 'array', items: { type: 'string' }, description: 'Mix of host aliases, hostnames/IPs, or group names' },
      },
      required: ['targets'],
    },
    async handler(args: Record<string, unknown>) {
      const targets  = (args.targets as string[]).map(String);
      const resolved = resolveTargets(targets);
      const detail   = resolved.map((alias) => {
        const h = getHost(alias);
        return h
          ? { alias: h.name, hostname: h.hostname, port: h.port, user: h.username }
          : { alias, hostname: null, error: 'host not found' };
      });
      return { input: targets, resolved, count: resolved.length, detail };
    },
  },
};
