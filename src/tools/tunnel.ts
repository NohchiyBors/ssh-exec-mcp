import net from 'net';
import { randomUUID } from 'crypto';
import { getConnection } from '../ssh-manager.js';
import type { ActiveTunnel, TunnelConfig } from '../types.js';

const tunnels = new Map<string, ActiveTunnel>();

export const tunnelTools = {
  tunnel_start: {
    description: 'Start a local port-forward tunnel: localhost:localPort → remoteHost:remotePort via SSH host',
    inputSchema: {
      type: 'object',
      properties: {
        sshHost:    { type: 'string', description: 'SSH host alias to tunnel through' },
        localPort:  { type: 'number', description: 'Local port to listen on' },
        remoteHost: { type: 'string', description: 'Remote host to forward to (e.g. "localhost" or DB hostname)' },
        remotePort: { type: 'number', description: 'Remote port to forward to' },
      },
      required: ['sshHost', 'localPort', 'remoteHost', 'remotePort'],
    },
    async handler(args: Record<string, unknown>) {
      const sshHost    = String(args.sshHost);
      const localPort  = Number(args.localPort);
      const remoteHost = String(args.remoteHost);
      const remotePort = Number(args.remotePort);
      const tunnelId   = randomUUID();

      const conn = await getConnection(sshHost);

      const server = net.createServer((localSocket) => {
        conn.forwardOut(
          '127.0.0.1', localPort,
          remoteHost, remotePort,
          (err, stream) => {
            if (err) {
              localSocket.destroy();
              return;
            }
            localSocket.pipe(stream as unknown as NodeJS.WritableStream);
            (stream as unknown as NodeJS.ReadableStream).pipe(localSocket);
            localSocket.on('close', () => stream.destroy());
            stream.on('close', () => localSocket.destroy());
          }
        );
      });

      await new Promise<void>((resolve, reject) => {
        server.listen(localPort, '127.0.0.1', () => resolve());
        server.on('error', reject);
      });

      const config: TunnelConfig = {
        tunnelId,
        sshHost,
        localPort,
        remoteHost,
        remotePort,
        createdAt: new Date().toISOString(),
      };

      tunnels.set(tunnelId, { ...config, server, conn });

      return {
        success: true,
        tunnelId,
        message: `Tunnel started: localhost:${localPort} → ${remoteHost}:${remotePort} via "${sshHost}"`,
      };
    },
  },

  tunnel_stop: {
    description: 'Stop an active port-forward tunnel',
    inputSchema: {
      type: 'object',
      properties: { tunnelId: { type: 'string', description: 'Tunnel ID from tunnel_start' } },
      required: ['tunnelId'],
    },
    async handler(args: Record<string, unknown>) {
      const id = String(args.tunnelId);
      const tunnel = tunnels.get(id);
      if (!tunnel) return { success: false, error: `Tunnel "${id}" not found` };

      await new Promise<void>((resolve) => tunnel.server.close(() => resolve()));
      tunnels.delete(id);
      return { success: true, message: `Tunnel "${id}" stopped` };
    },
  },

  list_tunnels: {
    description: 'List all active port-forward tunnels',
    inputSchema: { type: 'object', properties: {} },
    async handler(_args: Record<string, unknown>) {
      const list = Array.from(tunnels.values()).map((t) => ({
        tunnelId:   t.tunnelId,
        sshHost:    t.sshHost,
        localPort:  t.localPort,
        remoteHost: t.remoteHost,
        remotePort: t.remotePort,
        createdAt:  t.createdAt,
      }));
      return { count: list.length, tunnels: list };
    },
  },
};
