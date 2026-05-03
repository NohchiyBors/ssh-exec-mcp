import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { join } from 'path';
import { homedir } from 'os';
import type { HostConfig, CommandTemplate, HostGroup, PersistedConfig } from './types.js';
import log from './logger.js';

/**
 * Config file location.
 * Override via: SSH_EXEC_CONFIG_PATH=/custom/path/config.json
 */
const CONFIG_FILE = process.env.SSH_EXEC_CONFIG_PATH
  ?? join(homedir(), '.ssh-exec-mcp', 'config.json');

const CONFIG_DIR = CONFIG_FILE.substring(0, CONFIG_FILE.lastIndexOf('/') > -1
  ? CONFIG_FILE.lastIndexOf('/')
  : CONFIG_FILE.lastIndexOf('\\'));

function ensureConfigDir(): void {
  if (CONFIG_DIR && !existsSync(CONFIG_DIR)) {
    mkdirSync(CONFIG_DIR, { recursive: true });
  }
}

function loadConfig(): PersistedConfig {
  ensureConfigDir();
  if (!existsSync(CONFIG_FILE)) return { hosts: {}, templates: {}, groups: {} };
  try {
    const cfg = JSON.parse(readFileSync(CONFIG_FILE, 'utf-8')) as PersistedConfig;
    if (!cfg.groups) cfg.groups = {}; // migrate old configs
    return cfg;
  } catch (err) {
    log.warn('Failed to parse config file, starting fresh', { path: CONFIG_FILE, err: String(err) });
    return { hosts: {}, templates: {}, groups: {} };
  }
}

function saveConfig(config: PersistedConfig): void {
  ensureConfigDir();
  writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), 'utf-8');
  log.debug('Config saved', { path: CONFIG_FILE });
}

// ─── Env-var credential overlay ──────────────────────────────────────────────
//
// Unified single-word suffixes — pattern: SSH_EXEC_<NAME>_<FIELD>
// NAME is the host alias in UPPERCASE; hyphens → underscores.
//
//   SSH_EXEC_<NAME>_HOST   — hostname / IP
//   SSH_EXEC_<NAME>_PORT   — SSH port
//   SSH_EXEC_<NAME>_USER   — username
//   SSH_EXEC_<NAME>_PASS   — password (sets authType=password)
//   SSH_EXEC_<NAME>_KEY    — path to private key file (sets authType=key)
//   SSH_EXEC_<NAME>_PHRASE — passphrase for encrypted private key
//   SSH_EXEC_<NAME>_JUMP   — jump/bastion host alias
//
// Legacy aliases (still accepted for backward compatibility):
//   _PASSWORD  → same as _PASS
//   _KEY_PATH  → same as _KEY
//   _PASSPHRASE → same as _PHRASE
//
// Example — host alias "prod-web":
//   SSH_EXEC_PROD_WEB_HOST=10.0.0.1
//   SSH_EXEC_PROD_WEB_USER=deploy
//   SSH_EXEC_PROD_WEB_KEY=C:\Users\you\.ssh\id_rsa

function envPrefix(hostName: string): string {
  return `SSH_EXEC_${hostName.toUpperCase().replace(/-/g, '_')}`;
}

function applyEnvOverlay(host: HostConfig): HostConfig {
  const pfx = envPrefix(host.name);
  const e = (field: string) => process.env[`${pfx}_${field}`];

  // Unified names first, fall back to legacy aliases
  const pass       = e('PASS')       ?? e('PASSWORD');
  const key        = e('KEY')        ?? e('KEY_PATH');
  const phrase     = e('PHRASE')     ?? e('PASSPHRASE');

  return {
    ...host,
    hostname:       e('HOST')   ?? host.hostname,
    port:           e('PORT')   ? Number(e('PORT')) : host.port,
    username:       e('USER')   ?? host.username,
    password:       pass        ?? host.password,
    privateKeyPath: key         ?? host.privateKeyPath,
    passphrase:     phrase      ?? host.passphrase,
    jumpHost:       e('JUMP')   ?? host.jumpHost,
    // Infer authType from whichever credential was supplied
    authType: host.authType === 'agent'
      ? (pass ? 'password' : key ? 'key' : 'agent')
      : host.authType,
  };
}

// ─── Hosts ────────────────────────────────────────────────────────────────────

export function getHosts(): Record<string, HostConfig> {
  const hosts = loadConfig().hosts;
  return Object.fromEntries(
    Object.entries(hosts).map(([k, v]) => [k, applyEnvOverlay(v)])
  );
}

/**
 * Resolve a host by alias (name), hostname, or IP address.
 * Priority: exact alias match → hostname/IP match.
 */
export function getHost(nameOrHostname: string): HostConfig | undefined {
  const hosts = loadConfig().hosts;

  // 1. Exact alias match
  if (hosts[nameOrHostname]) return applyEnvOverlay(hosts[nameOrHostname]);

  // 2. Hostname / IP match (case-insensitive)
  const lower = nameOrHostname.toLowerCase();
  const found = Object.values(hosts).find(
    (h) => h.hostname.toLowerCase() === lower
  );
  return found ? applyEnvOverlay(found) : undefined;
}

export function saveHost(host: HostConfig): void {
  const config = loadConfig();
  config.hosts[host.name] = host;
  saveConfig(config);
  log.info('Host saved', { name: host.name, hostname: host.hostname, authType: host.authType });
}

export function deleteHost(name: string): boolean {
  const config = loadConfig();
  if (!config.hosts[name]) return false;
  delete config.hosts[name];
  saveConfig(config);
  log.info('Host removed', { name });
  return true;
}

// ─── Templates ────────────────────────────────────────────────────────────────

export function getTemplates(): Record<string, CommandTemplate> {
  return loadConfig().templates;
}

export function getTemplate(name: string): CommandTemplate | undefined {
  return loadConfig().templates[name];
}

export function saveTemplate(template: CommandTemplate): void {
  const config = loadConfig();
  config.templates[template.name] = template;
  saveConfig(config);
}

export function deleteTemplate(name: string): boolean {
  const config = loadConfig();
  if (!config.templates[name]) return false;
  delete config.templates[name];
  saveConfig(config);
  return true;
}

// ─── Groups ───────────────────────────────────────────────────────────────────

export function getGroups(): Record<string, HostGroup> {
  return loadConfig().groups;
}

export function getGroup(name: string): HostGroup | undefined {
  return loadConfig().groups[name];
}

/**
 * Resolve targets to a flat deduplicated list of host aliases.
 * Accepts: host aliases, hostnames/IPs, or group names — mixed in any order.
 */
export function resolveTargets(targets: string[]): string[] {
  const config = loadConfig();
  const result: string[] = [];

  for (const t of targets) {
    if (config.groups[t]) {
      result.push(...config.groups[t].hosts);
      continue;
    }
    const host = getHost(t);
    if (host) {
      result.push(host.name);
    } else {
      result.push(t); // pass through — will fail at connect time with a clear error
    }
  }

  return [...new Set(result)];
}

export function saveGroup(group: HostGroup): void {
  const config = loadConfig();
  config.groups[group.name] = group;
  saveConfig(config);
  log.info('Group saved', { name: group.name, hosts: group.hosts });
}

export function deleteGroup(name: string): boolean {
  const config = loadConfig();
  if (!config.groups[name]) return false;
  delete config.groups[name];
  saveConfig(config);
  log.info('Group removed', { name });
  return true;
}
