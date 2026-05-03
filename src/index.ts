import { readFileSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { StdioTransport } from './stdio-transport.js';
import { hostTools }     from './tools/hosts.js';
import { execTools }     from './tools/exec.js';
import { sessionTools }  from './tools/session.js';
import { sftpTools }     from './tools/sftp.js';
import { tunnelTools }   from './tools/tunnel.js';
import { templateTools } from './tools/templates.js';
import { groupTools }    from './tools/groups.js';
import { closeAll }      from './ssh-manager.js';
import log               from './logger.js';

// ─── Load .env from project root (does not override existing env vars) ────────

function loadDotEnv(): void {
  const __dir  = dirname(fileURLToPath(import.meta.url));
  const envPath = resolve(__dir, '..', '.env');
  if (!existsSync(envPath)) return;

  try {
    const lines = readFileSync(envPath, 'utf-8').split('\n');
    let loaded = 0;
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq === -1) continue;
      const key = line.slice(0, eq).trim();
      const val = line.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
      if (key && !(key in process.env)) {
        process.env[key] = val;
        loaded++;
      }
    }
    if (loaded > 0) process.stderr.write(`[env] Loaded ${loaded} variable(s) from .env\n`);
  } catch (err) {
    process.stderr.write(`[env] Failed to read .env: ${err}\n`);
  }
}

loadDotEnv();

// ─── Tool registry ────────────────────────────────────────────────────────────

type ToolDef = {
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (args: Record<string, unknown>) => Promise<unknown>;
};

const TOOLS: Record<string, ToolDef> = {
  ...hostTools,
  ...execTools,
  ...sessionTools,
  ...sftpTools,
  ...tunnelTools,
  ...templateTools,
  ...groupTools,
};

// ─── Minimal MCP JSON-RPC server (no SDK dependency) ─────────────────────────

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id:      number | string | null;
  method:  string;
  params?: unknown;
}

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id:      number | string | null;
  result?: unknown;
  error?:  { code: number; message: string };
}

const PROTOCOL_VERSION = '2024-11-05';

async function handleRequest(req: JsonRpcRequest): Promise<JsonRpcResponse | null> {
  const respond = (result: unknown): JsonRpcResponse => ({
    jsonrpc: '2.0', id: req.id, result,
  });
  const respondError = (code: number, message: string): JsonRpcResponse => ({
    jsonrpc: '2.0', id: req.id, error: { code, message },
  });

  switch (req.method) {

    case 'initialize':
      return respond({
        protocolVersion: PROTOCOL_VERSION,
        serverInfo: { name: 'ssh-exec-mcp', version: '1.0.0' },
        capabilities: { tools: {} },
      });

    case 'notifications/initialized':
      return null;

    case 'ping':
      return respond({});

    case 'tools/list':
      return respond({
        tools: Object.entries(TOOLS).map(([name, t]) => ({
          name,
          description: t.description,
          inputSchema: { type: 'object', ...t.inputSchema },
        })),
      });

    case 'tools/call': {
      const p = req.params as { name: string; arguments?: Record<string, unknown> };
      const toolName = p.name;
      const args = p.arguments ?? {};
      const tool = TOOLS[toolName];
      const start = Date.now();

      if (!tool) {
        log.warn('Unknown tool called', { name: toolName });
        return respond({
          content: [{ type: 'text', text: 'Unknown tool: "' + toolName + '"' }],
          isError: true,
        });
      }

      log.debug('Tool call started', { tool: toolName, args });

      try {
        const result  = await tool.handler(args);
        const elapsed = Date.now() - start;
        log.info('Tool call completed', { tool: toolName, elapsed });
        return respond({ content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] });
      } catch (err) {
        const elapsed = Date.now() - start;
        log.error('Tool call failed', { tool: toolName, elapsed, err: String(err) });
        return respond({
          content: [{ type: 'text', text: 'Error: ' + String(err) }],
          isError: true,
        });
      }
    }

    default:
      return respondError(-32601, 'Method not found: ' + req.method);
  }
}

// ─── Bootstrap ────────────────────────────────────────────────────────────────

async function main() {
  log.info('SSH-Exec MCP server starting', {
    tools:      Object.keys(TOOLS).length,
    logLevel:   process.env.SSH_EXEC_LOG_LEVEL   ?? 'info',
    configPath: process.env.SSH_EXEC_CONFIG_PATH ?? '~/.ssh-exec-mcp/config.json',
  });

  const transport = new StdioTransport();

  transport.onmessage = async (raw: unknown) => {
    const req = raw as JsonRpcRequest;
    if (!req.method) return;

    log.debug('Received request', { method: req.method, id: req.id });

    try {
      const response = await handleRequest(req);
      if (response !== null) {
        await transport.send(response);
      }
    } catch (err) {
      log.error('Unhandled error in request handler', { err: String(err) });
      await transport.send({
        jsonrpc: '2.0', id: req.id ?? null,
        error: { code: -32603, message: String(err) },
      });
    }
  };

  transport.onclose = () => {
    log.info('Transport closed, shutting down');
    closeAll();
    process.exit(0);
  };

  await transport.start();
  log.info('Server ready — listening on stdio');

  process.on('SIGINT',  () => { log.info('SIGINT received, shutting down');  closeAll(); process.exit(0); });
  process.on('SIGTERM', () => { log.info('SIGTERM received, shutting down'); closeAll(); process.exit(0); });
}

main().catch((err) => {
  process.stderr.write('Fatal: ' + err + '\n');
  process.exit(1);
});
