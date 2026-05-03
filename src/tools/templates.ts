import { getTemplates, getTemplate, saveTemplate, deleteTemplate } from '../config.js';
import { getConnection } from '../ssh-manager.js';
import type { CommandTemplate } from '../types.js';

function interpolate(command: string, vars: Record<string, string>): string {
  return command.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (key in vars) return vars[key];
    throw new Error(`Template variable "{{${key}}}" not provided`);
  });
}

export const templateTools = {
  template_save: {
    description: 'Save a named command template (supports {{VARIABLE}} placeholders)',
    inputSchema: {
      type: 'object',
      properties: {
        name:        { type: 'string', description: 'Unique template name' },
        command:     { type: 'string', description: 'Command with optional {{VAR}} placeholders' },
        description: { type: 'string', description: 'What this template does' },
        defaultHost: { type: 'string', description: 'Default host alias to run on (optional)' },
      },
      required: ['name', 'command', 'description'],
    },
    async handler(args: Record<string, unknown>) {
      const template: CommandTemplate = {
        name:        String(args.name),
        command:     String(args.command),
        description: String(args.description),
        defaultHost: args.defaultHost ? String(args.defaultHost) : undefined,
        createdAt:   new Date().toISOString(),
      };
      saveTemplate(template);
      return { success: true, message: `Template "${template.name}" saved`, template };
    },
  },

  template_list: {
    description: 'List all saved command templates',
    inputSchema: { type: 'object', properties: {} },
    async handler(_args: Record<string, unknown>) {
      const templates = getTemplates();
      const list = Object.values(templates).map((t) => ({
        name:        t.name,
        description: t.description,
        command:     t.command,
        defaultHost: t.defaultHost ?? null,
        createdAt:   t.createdAt,
      }));
      return { count: list.length, templates: list };
    },
  },

  template_run: {
    description: 'Run a saved template on a host with optional variable substitution',
    inputSchema: {
      type: 'object',
      properties: {
        name:    { type: 'string', description: 'Template name' },
        host:    { type: 'string', description: 'Host alias (overrides template defaultHost)' },
        vars:    { type: 'object', description: 'Key-value pairs to substitute {{VAR}} in command', additionalProperties: { type: 'string' } },
        timeout: { type: 'number', description: 'Timeout in ms (default: 30000)', default: 30000 },
      },
      required: ['name'],
    },
    async handler(args: Record<string, unknown>) {
      const name    = String(args.name);
      const timeout = Number(args.timeout ?? 30000);
      const vars    = (args.vars as Record<string, string>) ?? {};

      const template = getTemplate(name);
      if (!template) return { success: false, error: `Template "${name}" not found` };

      const hostName = String(args.host ?? template.defaultHost ?? '');
      if (!hostName) return { success: false, error: 'No host specified and template has no defaultHost' };

      let command: string;
      try {
        command = interpolate(template.command, vars);
      } catch (err) {
        return { success: false, error: String(err) };
      }

      const conn = await getConnection(hostName);
      const start = Date.now();

      return new Promise((resolve) => {
        let stdout = '';
        let stderr = '';
        conn.exec(command, (err, stream) => {
          if (err) return resolve({ success: false, error: err.message });

          const timer = setTimeout(() => {
            stream.destroy();
            resolve({ success: false, error: `Timed out after ${timeout}ms`, stdout, stderr });
          }, timeout);

          stream.on('data', (data: Buffer) => { stdout += data.toString(); });
          stream.stderr.on('data', (data: Buffer) => { stderr += data.toString(); });
          stream.on('close', (code: number | null) => {
            clearTimeout(timer);
            resolve({
              success: true,
              template: name,
              host: hostName,
              command,
              stdout: stdout.trimEnd(),
              stderr: stderr.trimEnd(),
              exitCode: code,
              durationMs: Date.now() - start,
            });
          });
        });
      });
    },
  },

  template_delete: {
    description: 'Delete a saved command template',
    inputSchema: {
      type: 'object',
      properties: { name: { type: 'string', description: 'Template name to delete' } },
      required: ['name'],
    },
    async handler(args: Record<string, unknown>) {
      const name    = String(args.name);
      const deleted = deleteTemplate(name);
      if (!deleted) return { success: false, error: `Template "${name}" not found` };
      return { success: true, message: `Template "${name}" deleted` };
    },
  },
};
