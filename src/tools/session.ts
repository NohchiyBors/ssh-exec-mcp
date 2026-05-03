import { randomUUID } from 'crypto';
import { getConnection } from '../ssh-manager.js';
import type { ActiveSession, SessionInfo } from '../types.js';

const sessions = new Map<string, ActiveSession>();

// Auto-cleanup idle sessions after 30 minutes
const SESSION_IDLE_TIMEOUT_MS = 30 * 60 * 1000;

function touchSession(id: string): void {
  const s = sessions.get(id);
  if (s) s.info.lastActivity = new Date().toISOString();
}

export const sessionTools = {
  session_start: {
    description: 'Open an interactive PTY session on a remote host',
    inputSchema: {
      type: 'object',
      properties: {
        host: { type: 'string', description: 'Host alias' },
        cols: { type: 'number', description: 'Terminal columns (default: 220)', default: 220 },
        rows: { type: 'number', description: 'Terminal rows (default: 50)', default: 50 },
      },
      required: ['host'],
    },
    async handler(args: Record<string, unknown>) {
      const hostName  = String(args.host);
      const cols      = Number(args.cols ?? 220);
      const rows      = Number(args.rows ?? 50);
      const sessionId = randomUUID();

      const conn = await getConnection(hostName);

      return new Promise<{ sessionId: string; message: string }>((resolve, reject) => {
        conn.shell({ term: 'xterm-256color', cols, rows }, (err, stream) => {
          if (err) return reject(new Error(`Failed to open shell: ${err.message}`));

          const info: SessionInfo = {
            sessionId,
            host: hostName,
            createdAt:    new Date().toISOString(),
            lastActivity: new Date().toISOString(),
            outputBuffer: '',
          };

          const session: ActiveSession = { info, stream: stream as unknown as NodeJS.ReadWriteStream, conn };
          sessions.set(sessionId, session);

          stream.on('data', (data: Buffer) => {
            info.outputBuffer += data.toString();
            info.lastActivity  = new Date().toISOString();
            // Keep buffer bounded (last 100KB)
            if (info.outputBuffer.length > 100_000) {
              info.outputBuffer = info.outputBuffer.slice(-100_000);
            }
          });

          stream.on('close', () => {
            sessions.delete(sessionId);
          });

          // Idle timeout
          const idleTimer = setInterval(() => {
            const last = new Date(info.lastActivity).getTime();
            if (Date.now() - last > SESSION_IDLE_TIMEOUT_MS) {
              stream.end();
              sessions.delete(sessionId);
              clearInterval(idleTimer);
            }
          }, 60_000);

          resolve({ sessionId, message: `Session opened on "${hostName}" (${cols}x${rows})` });
        });
      });
    },
  },

  session_send: {
    description: 'Send input (command/keystrokes) to an active interactive session',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: { type: 'string', description: 'Session ID from session_start' },
        input:     { type: 'string', description: 'Text/command to send (append \\n for Enter)' },
      },
      required: ['sessionId', 'input'],
    },
    async handler(args: Record<string, unknown>) {
      const id    = String(args.sessionId);
      const input = String(args.input);
      const session = sessions.get(id);
      if (!session) return { success: false, error: `Session "${id}" not found or closed` };
      (session.stream as unknown as { write(s: string): void }).write(input);
      touchSession(id);
      return { success: true, message: `Sent ${input.length} bytes to session "${id}"` };
    },
  },

  session_read: {
    description: 'Read buffered output from an active session and optionally clear the buffer',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: { type: 'string', description: 'Session ID' },
        clear:     { type: 'boolean', description: 'Clear buffer after reading (default: true)', default: true },
      },
      required: ['sessionId'],
    },
    async handler(args: Record<string, unknown>) {
      const id    = String(args.sessionId);
      const clear = args.clear !== false;
      const session = sessions.get(id);
      if (!session) return { success: false, error: `Session "${id}" not found or closed` };
      const output = session.info.outputBuffer;
      if (clear) session.info.outputBuffer = '';
      touchSession(id);
      return { success: true, sessionId: id, output, length: output.length };
    },
  },

  session_close: {
    description: 'Close an active interactive session',
    inputSchema: {
      type: 'object',
      properties: { sessionId: { type: 'string', description: 'Session ID to close' } },
      required: ['sessionId'],
    },
    async handler(args: Record<string, unknown>) {
      const id = String(args.sessionId);
      const session = sessions.get(id);
      if (!session) return { success: false, error: `Session "${id}" not found` };
      try { session.stream.end(); } catch {}
      sessions.delete(id);
      return { success: true, message: `Session "${id}" closed` };
    },
  },

  list_sessions: {
    description: 'List all active interactive sessions',
    inputSchema: { type: 'object', properties: {} },
    async handler(_args: Record<string, unknown>) {
      const list = Array.from(sessions.values()).map((s) => ({
        sessionId:    s.info.sessionId,
        host:         s.info.host,
        createdAt:    s.info.createdAt,
        lastActivity: s.info.lastActivity,
        bufferSize:   s.info.outputBuffer.length,
      }));
      return { count: list.length, sessions: list };
    },
  },
};
