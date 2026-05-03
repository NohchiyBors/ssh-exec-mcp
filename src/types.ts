// ─── Host Configuration ───────────────────────────────────────────────────────

export type AuthType = 'password' | 'key' | 'agent';

export interface HostConfig {
  name: string;
  hostname: string;
  port: number;
  username: string;
  authType: AuthType;
  password?: string;
  privateKeyPath?: string;
  passphrase?: string;
  jumpHost?: string;
  readyTimeout?: number;
}

export interface HostStatus extends HostConfig {
  connected: boolean;
  lastConnected?: string;
}

// ─── Command Execution ────────────────────────────────────────────────────────

export interface ExecResult {
  host: string;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  durationMs: number;
  error?: string;
}

export interface ParallelExecResult {
  [hostName: string]: ExecResult;
}

// ─── Interactive Sessions ─────────────────────────────────────────────────────

export interface SessionInfo {
  sessionId: string;
  host: string;
  createdAt: string;
  lastActivity: string;
  outputBuffer: string;
}

export interface ActiveSession {
  info: SessionInfo;
  stream: NodeJS.ReadWriteStream;
  conn: import('ssh2').Client;
}

// ─── SFTP ─────────────────────────────────────────────────────────────────────

export interface RemoteFileEntry {
  name: string;
  type: 'file' | 'directory' | 'symlink' | 'other';
  size: number;
  permissions: string;
  modifiedAt: string;
  owner: string;
}

// ─── Tunnels ──────────────────────────────────────────────────────────────────

export interface TunnelConfig {
  tunnelId: string;
  sshHost: string;
  localPort: number;
  remoteHost: string;
  remotePort: number;
  createdAt: string;
}

export interface ActiveTunnel extends TunnelConfig {
  server: import('net').Server;
  conn: import('ssh2').Client;
}

// ─── Templates ────────────────────────────────────────────────────────────────

export interface CommandTemplate {
  name: string;
  command: string;
  description: string;
  defaultHost?: string;
  createdAt: string;
}

// ─── Host Groups ──────────────────────────────────────────────────────────────

export interface HostGroup {
  name: string;
  hosts: string[];
  description: string;
  createdAt: string;
}

// ─── Persisted Config File ────────────────────────────────────────────────────

export interface PersistedConfig {
  hosts: Record<string, HostConfig>;
  templates: Record<string, CommandTemplate>;
  groups: Record<string, HostGroup>;
}
