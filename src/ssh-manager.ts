import { Client, ConnectConfig } from 'ssh2';
import { readFileSync } from 'fs';
import { getHost } from './config.js';
import log from './logger.js';
import type { HostConfig } from './types.js';

const pool = new Map<string, Client>();

function buildConnectConfig(host: HostConfig): ConnectConfig {
  const base: ConnectConfig = {
    host:         host.hostname,
    port:         host.port,
    username:     host.username,
    readyTimeout: host.readyTimeout ?? 20000,
  };

  if (host.authType === 'password' && host.password) {
    base.password = host.password;
  } else if (host.authType === 'key' && host.privateKeyPath) {
    base.privateKey = readFileSync(host.privateKeyPath);
    if (host.passphrase) base.passphrase = host.passphrase;
  } else if (host.authType === 'agent') {
    base.agent = process.env.SSH_AUTH_SOCK;
  }

  return base;
}

export async function getConnection(hostName: string): Promise<Client> {
  const existing = pool.get(hostName);
  if (existing) {
    log.debug('Reusing SSH connection', { host: hostName });
    return existing;
  }

  const hostConfig = getHost(hostName);
  if (!hostConfig) {
    throw new Error(`Host "${hostName}" not found. Use add_host first.`);
  }

  log.info('Opening SSH connection', { host: hostName, to: `${hostConfig.username}@${hostConfig.hostname}:${hostConfig.port}`, authType: hostConfig.authType, via: hostConfig.jumpHost ?? null });

  if (hostConfig.jumpHost) {
    const jumpConn = await getConnection(hostConfig.jumpHost);
    return connectViaJump(hostConfig, jumpConn);
  }

  return connectDirect(hostConfig);
}

function connectDirect(hostConfig: HostConfig): Promise<Client> {
  return new Promise((resolve, reject) => {
    const conn = new Client();

    conn.on('ready', () => {
      log.info('SSH connection ready', { host: hostConfig.name });
      pool.set(hostConfig.name, conn);
      conn.on('end',   () => { log.debug('SSH connection ended',  { host: hostConfig.name }); pool.delete(hostConfig.name); });
      conn.on('close', () => { log.debug('SSH connection closed', { host: hostConfig.name }); pool.delete(hostConfig.name); });
      conn.on('error', (err) => { log.warn('SSH connection error', { host: hostConfig.name, err: err.message }); pool.delete(hostConfig.name); });
      resolve(conn);
    });

    conn.on('error', (err) => {
      log.error('SSH connect failed', { host: hostConfig.name, err: err.message });
      reject(new Error(`SSH connection error to "${hostConfig.name}": ${err.message}`));
    });

    conn.connect(buildConnectConfig(hostConfig));
  });
}

function connectViaJump(targetConfig: HostConfig, jumpConn: Client): Promise<Client> {
  return new Promise((resolve, reject) => {
    log.debug('Forwarding via jump host', { target: targetConfig.name, to: `${targetConfig.hostname}:${targetConfig.port}` });
    jumpConn.forwardOut('127.0.0.1', 0, targetConfig.hostname, targetConfig.port, (err, stream) => {
      if (err) return reject(new Error(`Jump host forward error: ${err.message}`));

      const conn = new Client();
      conn.on('ready', () => {
        log.info('SSH connection ready (via jump)', { host: targetConfig.name });
        pool.set(targetConfig.name, conn);
        conn.on('end',   () => pool.delete(targetConfig.name));
        conn.on('close', () => pool.delete(targetConfig.name));
        conn.on('error', () => pool.delete(targetConfig.name));
        resolve(conn);
      });
      conn.on('error', (e) => reject(new Error(`SSH via jump error: ${e.message}`)));
      conn.connect({ ...buildConnectConfig(targetConfig), sock: stream });
    });
  });
}

export async function testConnection(hostName: string): Promise<{ success: boolean; latencyMs: number; error?: string }> {
  const start = Date.now();
  const old   = pool.get(hostName);
  if (old) { try { old.end(); } catch {} pool.delete(hostName); }

  try {
    const conn      = await getConnection(hostName);
    const latencyMs = Date.now() - start;
    conn.end();
    pool.delete(hostName);
    log.info('Connection test passed', { host: hostName, latencyMs });
    return { success: true, latencyMs };
  } catch (err) {
    log.warn('Connection test failed', { host: hostName, err: String(err) });
    return { success: false, latencyMs: Date.now() - start, error: String(err) };
  }
}

export function closeConnection(hostName: string): void {
  const conn = pool.get(hostName);
  if (conn) {
    try { conn.end(); } catch {}
    pool.delete(hostName);
    log.debug('Connection closed manually', { host: hostName });
  }
}

export function closeAll(): void {
  for (const [name, conn] of pool) {
    try { conn.end(); } catch {}
    pool.delete(name);
  }
  log.info('All SSH connections closed');
}
