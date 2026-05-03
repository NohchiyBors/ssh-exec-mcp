import { getHosts, getHost, saveHost, deleteHost } from '../config.js';
import { testConnection, closeConnection } from '../ssh-manager.js';
import type { HostConfig, AuthType } from '../types.js';

export const hostTools = {
  add_host: {
    description: 'Add or update an SSH host configuration',
    inputSchema: {
      type: 'object',
      properties: {
        name:           { type: 'string', description: 'Unique alias for this host' },
        hostname:       { type: 'string', description: 'IP address or FQDN' },
        port:           { type: 'number', description: 'SSH port (default: 22)', default: 22 },
        username:       { type: 'string', description: 'SSH username' },
        authType:       { type: 'string', enum: ['password', 'key', 'agent'], description: 'Authentication method' },
        password:       { type: 'string', description: 'Password (for authType=password)' },
        privateKeyPath: { type: 'string', description: 'Absolute path to private key file (for authType=key)' },
        passphrase:     { type: 'string', description: 'Passphrase for encrypted private key' },
        jumpHost:       { type: 'string', description: 'Name of jump/bastion host to tunnel through' },
        readyTimeout:   { type: 'number', description: 'Connection timeout in ms (default: 20000)' },
      },
      required: ['name', 'hostname', 'username', 'authType'],
    },
    async handler(args: Record<string, unknown>) {
      const host: HostConfig = {
        name:           String(args.name),
        hostname:       String(args.hostname),
        port:           Number(args.port ?? 22),
        username:       String(args.username),
        authType:       String(args.authType) as AuthType,
        password:       args.password ? String(args.password) : undefined,
        privateKeyPath: args.privateKeyPath ? String(args.privateKeyPath) : undefined,
        passphrase:     args.passphrase ? String(args.passphrase) : undefined,
        jumpHost:       args.jumpHost ? String(args.jumpHost) : undefined,
        readyTimeout:   args.readyTimeout ? Number(args.readyTimeout) : undefined,
      };
      saveHost(host);
      // Invalidate existing connection so next exec uses fresh config
      closeConnection(host.name);
      return { success: true, message: `Host "${host.name}" saved (${host.username}@${host.hostname}:${host.port})` };
    },
  },

  remove_host: {
    description: 'Remove an SSH host configuration',
    inputSchema: {
      type: 'object',
      properties: { name: { type: 'string', description: 'Host alias to remove' } },
      required: ['name'],
    },
    async handler(args: Record<string, unknown>) {
      const name = String(args.name);
      closeConnection(name);
      const deleted = deleteHost(name);
      if (!deleted) return { success: false, message: `Host "${name}" not found` };
      return { success: true, message: `Host "${name}" removed` };
    },
  },

  list_hosts: {
    description: 'List all configured SSH hosts',
    inputSchema: { type: 'object', properties: {} },
    async handler(_args: Record<string, unknown>) {
      const hosts = getHosts();
      const list = Object.values(hosts).map((h) => ({
        name:      h.name,
        hostname:  h.hostname,
        port:      h.port,
        username:  h.username,
        authType:  h.authType,
        jumpHost:  h.jumpHost ?? null,
      }));
      return { count: list.length, hosts: list };
    },
  },

  test_connection: {
    description: 'Test SSH connectivity to a configured host',
    inputSchema: {
      type: 'object',
      properties: { name: { type: 'string', description: 'Host alias to test' } },
      required: ['name'],
    },
    async handler(args: Record<string, unknown>) {
      const name = String(args.name);
      if (!getHost(name)) return { success: false, error: `Host "${name}" not found` };
      const result = await testConnection(name);
      return result;
    },
  },
};
