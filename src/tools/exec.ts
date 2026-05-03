import { getConnection } from '../ssh-manager.js';
import { resolveTargets } from '../config.js';
import type { ExecResult, ParallelExecResult } from '../types.js';

function execOnConnection(
  conn: import('ssh2').Client,
  command: string,
  hostName: string,
  timeout: number,
): Promise<ExecResult> {
  const start = Date.now();
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';

    conn.exec(command, { pty: false }, (err, stream) => {
      if (err) {
        return resolve({ host: hostName, stdout: '', stderr: '', exitCode: null, durationMs: Date.now() - start, error: err.message });
      }

      const timer = setTimeout(() => {
        stream.destroy();
        resolve({ host: hostName, stdout, stderr, exitCode: null, durationMs: Date.now() - start, error: `Command timed out after ${timeout}ms` });
      }, timeout);

      stream.on('data', (data: Buffer) => { stdout += data.toString(); });
      stream.stderr.on('data', (data: Buffer) => { stderr += data.toString(); });
      stream.on('close', (code: number | null) => {
        clearTimeout(timer);
        resolve({ host: hostName, stdout: stdout.trimEnd(), stderr: stderr.trimEnd(), exitCode: code, durationMs: Date.now() - start });
      });
    });
  });
}

export const execTools = {
  exec_command: {
    description: 'Execute a shell command on a remote host via SSH. Host can be alias, hostname, or IP.',
    inputSchema: {
      type: 'object',
      properties: {
        host:    { type: 'string', description: 'Host alias, hostname, or IP address' },
        command: { type: 'string', description: 'Shell command to execute' },
        timeout: { type: 'number', description: 'Timeout in ms (default: 30000)', default: 30000 },
      },
      required: ['host', 'command'],
    },
    async handler(args: Record<string, unknown>): Promise<ExecResult> {
      const hostName = String(args.host);
      const command  = String(args.command);
      const timeout  = Number(args.timeout ?? 30000);
      const conn = await getConnection(hostName);
      return execOnConnection(conn, command, hostName, timeout);
    },
  },

  exec_script: {
    description: 'Execute a multi-line script on a remote host. Host can be alias, hostname, or IP.',
    inputSchema: {
      type: 'object',
      properties: {
        host:        { type: 'string', description: 'Host alias, hostname, or IP address' },
        script:      { type: 'string', description: 'Script content (multi-line)' },
        interpreter: { type: 'string', description: 'Interpreter to use (default: bash)', default: 'bash' },
        timeout:     { type: 'number', description: 'Timeout in ms (default: 60000)', default: 60000 },
      },
      required: ['host', 'script'],
    },
    async handler(args: Record<string, unknown>): Promise<ExecResult> {
      const hostName    = String(args.host);
      const script      = String(args.script);
      const interpreter = String(args.interpreter ?? 'bash');
      const timeout     = Number(args.timeout ?? 60000);
      const command     = `${interpreter} -s << 'EOF'\n${script}\nEOF`;
      const conn = await getConnection(hostName);
      return execOnConnection(conn, command, hostName, timeout);
    },
  },

  exec_parallel: {
    description: 'Execute a command on multiple hosts simultaneously. Accepts host aliases, hostnames/IPs, or group names — mixed in any combination.',
    inputSchema: {
      type: 'object',
      properties: {
        hosts:   { type: 'array', items: { type: 'string' }, description: 'Host aliases, hostnames/IPs, or group names' },
        command: { type: 'string', description: 'Shell command to execute on all hosts' },
        timeout: { type: 'number', description: 'Timeout per host in ms (default: 30000)', default: 30000 },
      },
      required: ['hosts', 'command'],
    },
    async handler(args: Record<string, unknown>): Promise<ParallelExecResult> {
      const raw     = (args.hosts as string[]).map(String);
      const hosts   = resolveTargets(raw);
      const command = String(args.command);
      const timeout = Number(args.timeout ?? 30000);

      const tasks = hosts.map(async (hostName) => {
        try {
          const conn   = await getConnection(hostName);
          const result = await execOnConnection(conn, command, hostName, timeout);
          return [hostName, result] as const;
        } catch (err) {
          return [hostName, { host: hostName, stdout: '', stderr: '', exitCode: null, durationMs: 0, error: String(err) } as ExecResult] as const;
        }
      });

      const results = await Promise.all(tasks);
      return Object.fromEntries(results);
    },
  },
};
