/**
 * Logger — writes ONLY to stderr (stdout is reserved for JSON-RPC).
 * Masks passwords, tokens, and private key content in all log output.
 *
 * Level control: SSH_EXEC_LOG_LEVEL=debug|info|warn|error (default: info)
 * Disable all logs: SSH_EXEC_LOG_LEVEL=silent
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';

const LEVELS: Record<LogLevel, number> = {
  debug:  0,
  info:   1,
  warn:   2,
  error:  3,
  silent: 99,
};

const CURRENT_LEVEL: LogLevel =
  (process.env.SSH_EXEC_LOG_LEVEL as LogLevel | undefined) ?? 'info';

// ─── Secret masking ───────────────────────────────────────────────────────────

const SECRET_KEYS = [
  'password', 'passphrase', 'privateKey', 'privateKeyPath',
  'token', 'secret', 'credential', 'apiKey', 'api_key',
];

function maskValue(val: unknown): unknown {
  if (typeof val === 'string' && val.length > 0) return '***';
  return val;
}

function sanitize(obj: unknown, depth = 0): unknown {
  if (depth > 8 || obj === null || obj === undefined) return obj;
  if (typeof obj === 'string') {
    // Mask PEM keys inline
    if (obj.includes('-----BEGIN')) return '***PEM***';
    return obj;
  }
  if (Array.isArray(obj)) return obj.map((v) => sanitize(v, depth + 1));
  if (typeof obj === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      const lk = k.toLowerCase();
      out[k] = SECRET_KEYS.some((s) => lk.includes(s))
        ? maskValue(v)
        : sanitize(v, depth + 1);
    }
    return out;
  }
  return obj;
}

// ─── Core write ───────────────────────────────────────────────────────────────

function write(level: LogLevel, msg: string, data?: unknown): void {
  if (LEVELS[CURRENT_LEVEL] > LEVELS[level]) return;

  const ts    = new Date().toISOString();
  const label = level.toUpperCase().padEnd(5);
  let line    = `[${ts}] ${label} ${msg}`;

  if (data !== undefined) {
    try {
      line += ' ' + JSON.stringify(sanitize(data));
    } catch {
      line += ' [unserializable]';
    }
  }

  process.stderr.write(line + '\n');
}

// ─── Public API ───────────────────────────────────────────────────────────────

export const log = {
  debug: (msg: string, data?: unknown) => write('debug', msg, data),
  info:  (msg: string, data?: unknown) => write('info',  msg, data),
  warn:  (msg: string, data?: unknown) => write('warn',  msg, data),
  error: (msg: string, data?: unknown) => write('error', msg, data),
};

export default log;
