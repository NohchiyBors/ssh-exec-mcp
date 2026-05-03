# SSH-Exec MCP

A full-featured **Model Context Protocol (MCP) server** that gives Claude (and any MCP-compatible AI) the ability to interact with remote machines over SSH.

## Features

| Category | Tools |
|---|---|
| **Host Management** | `add_host`, `remove_host`, `list_hosts`, `test_connection` |
| **Command Execution** | `exec_command`, `exec_script`, `exec_parallel` |
| **Interactive Sessions** | `session_start`, `session_send`, `session_read`, `session_close`, `list_sessions` |
| **File Transfer (SFTP)** | `upload_file`, `download_file`, `list_remote_dir`, `delete_remote_file` |
| **Port Forwarding** | `tunnel_start`, `tunnel_stop`, `list_tunnels` |
| **Command Templates** | `template_save`, `template_list`, `template_run`, `template_delete` |

---

## Installation

```bash
git clone <repo>
cd "SSH-Exec MCP"
npm install
npm run build
```

---

## Claude Desktop Configuration

Add this to your `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "ssh-exec": {
      "command": "node",
      "args": ["/absolute/path/to/SSH-Exec MCP/dist/index.js"]
    }
  }
}
```

Config is stored at `~/.ssh-exec-mcp/config.json` (hosts and templates persist between sessions).

---

## Authentication Methods

| `authType` | Required fields | Notes |
|---|---|---|
| `password` | `password` | Plain password auth |
| `key` | `privateKeyPath` | Path to `~/.ssh/id_rsa` etc; add `passphrase` if encrypted |
| `agent` | _(none)_ | Uses `SSH_AUTH_SOCK` environment variable |

---

## Tool Reference

### Host Management

#### `add_host`
Add or update an SSH host.
```json
{
  "name": "prod-server",
  "hostname": "192.168.1.100",
  "port": 22,
  "username": "deploy",
  "authType": "key",
  "privateKeyPath": "/home/user/.ssh/id_rsa"
}
```

#### `remove_host`
```json
{ "name": "prod-server" }
```

#### `list_hosts`
Returns all configured hosts with connection metadata.

#### `test_connection`
```json
{ "name": "prod-server" }
```
Returns `{ "success": true, "latencyMs": 45 }`.

---

### Command Execution

#### `exec_command`
```json
{
  "host": "prod-server",
  "command": "df -h && free -m",
  "timeout": 10000
}
```
Returns `{ "stdout": "...", "stderr": "...", "exitCode": 0, "durationMs": 123 }`.

#### `exec_script`
```json
{
  "host": "prod-server",
  "script": "#!/bin/bash\necho 'Deploying...'\ncd /app && git pull && systemctl restart myapp",
  "interpreter": "bash",
  "timeout": 120000
}
```

#### `exec_parallel`
```json
{
  "hosts": ["web-1", "web-2", "web-3"],
  "command": "uptime",
  "timeout": 15000
}
```
Returns a map of `{ "web-1": { ...result }, "web-2": { ...result } }`.

---

### Interactive Sessions (PTY)

#### `session_start`
```json
{ "host": "prod-server", "cols": 220, "rows": 50 }
```
Returns `{ "sessionId": "uuid-..." }`.

#### `session_send`
```json
{ "sessionId": "uuid-...", "input": "top\n" }
```

#### `session_read`
```json
{ "sessionId": "uuid-...", "clear": true }
```
Returns buffered terminal output since last read.

#### `session_close`
```json
{ "sessionId": "uuid-..." }
```

#### `list_sessions`
Returns all open sessions with buffer sizes and last activity timestamps.

---

### File Transfer (SFTP)

#### `upload_file`
```json
{
  "host": "prod-server",
  "localPath": "/home/user/app.tar.gz",
  "remotePath": "/tmp/app.tar.gz"
}
```

#### `download_file`
```json
{
  "host": "prod-server",
  "remotePath": "/var/log/app.log",
  "localPath": "/tmp/app.log"
}
```

#### `list_remote_dir`
```json
{ "host": "prod-server", "remotePath": "/var/www" }
```

#### `delete_remote_file`
```json
{ "host": "prod-server", "remotePath": "/tmp/old-file.txt", "isDir": false }
```

---

### Port Forwarding

#### `tunnel_start`
Forward `localhost:5432` → `db-internal:5432` via SSH host:
```json
{
  "sshHost": "prod-server",
  "localPort": 5432,
  "remoteHost": "db-internal.local",
  "remotePort": 5432
}
```
Returns `{ "tunnelId": "uuid-...", "message": "Tunnel started: localhost:5432 → db-internal.local:5432 via prod-server" }`.

#### `tunnel_stop`
```json
{ "tunnelId": "uuid-..." }
```

#### `list_tunnels`
Returns all active tunnels.

---

### Command Templates

#### `template_save`
```json
{
  "name": "restart-service",
  "command": "sudo systemctl restart {{SERVICE}}",
  "description": "Restart a named systemd service",
  "defaultHost": "prod-server"
}
```

#### `template_list`
Lists all saved templates with their commands and descriptions.

#### `template_run`
```json
{
  "name": "restart-service",
  "host": "prod-server",
  "vars": { "SERVICE": "nginx" },
  "timeout": 15000
}
```

#### `template_delete`
```json
{ "name": "restart-service" }
```

---

## Jump Hosts / Bastion

Configure a jump host first, then reference it:

```json
// Step 1: add bastion
{ "name": "bastion", "hostname": "bastion.example.com", "username": "ubuntu", "authType": "key", "privateKeyPath": "~/.ssh/id_rsa" }

// Step 2: add internal host via jump
{ "name": "internal-db", "hostname": "10.0.0.50", "username": "admin", "authType": "key", "privateKeyPath": "~/.ssh/id_rsa", "jumpHost": "bastion" }
```

---

## Config Location

`~/.ssh-exec-mcp/config.json` — hosts and templates are persisted here automatically.

---

## Development

```bash
npm run dev    # Run with tsx (no build needed)
npm run build  # Compile to dist/
npm start      # Run compiled version
```

---

## Architecture

```
src/
├── index.ts              — MCP server entry point, tool registry
├── stdio-transport.ts    — Content-Length framed JSON-RPC over stdin/stdout
├── ssh-manager.ts        — SSH connection pool (reuse + auto-reconnect)
├── config.ts             — Persistent config (~/.ssh-exec-mcp/config.json)
├── types.ts              — All TypeScript interfaces
└── tools/
    ├── hosts.ts          — Host management (add/remove/list/test)
    ├── exec.ts           — Command execution (single, script, parallel)
    ├── session.ts        — Interactive PTY sessions with output buffering
    ├── sftp.ts           — File transfer via SFTP subsystem
    ├── tunnel.ts         — Local port forwarding via net.Server
    └── templates.ts      — Named command templates with {{VAR}} substitution
```

## Notes

- **Connection pooling**: SSH connections are reused across tool calls. Connections are automatically removed from the pool on disconnect/error.
- **Session buffer**: PTY session output is buffered in memory (capped at 100KB). Use `session_read` with `clear: true` to consume incrementally.
- **Tunnel lifecycle**: Tunnels survive reconnects — the local `net.Server` stays open even if the SSH connection drops. Re-connect the SSH host to restore forwarding.
- **Config security**: Passwords and key passphrases are stored in plaintext in `~/.ssh-exec-mcp/config.json`. Use SSH key auth where possible.
- **Template variables**: Use `{{VARNAME}}` syntax in template commands. All variables must be provided at run time or an error is returned.

---

## Environment Variables

All credentials can be passed via env vars instead of (or on top of) the config file. This is the recommended approach for cloud deployments, Docker, and CI/CD.

### Global

| Variable | Default | Description |
|---|---|---|
| `SSH_EXEC_CONFIG_PATH` | `~/.ssh-exec-mcp/config.json` | Override config file location |
| `SSH_EXEC_LOG_LEVEL` | `info` | Log verbosity: `debug` \| `info` \| `warn` \| `error` \| `silent` |

### Per-host credentials

Replace `<NAME>` with the host alias in **UPPERCASE** (hyphens → underscores):

| Variable | Description |
|---|---|
| `SSH_EXEC_<NAME>_HOST` | Hostname / IP override |
| `SSH_EXEC_<NAME>_PORT` | Port override |
| `SSH_EXEC_<NAME>_USER` | Username override |
| `SSH_EXEC_<NAME>_PASSWORD` | Password (sets authType=password) |
| `SSH_EXEC_<NAME>_KEY_PATH` | Path to private key file (sets authType=key) |
| `SSH_EXEC_<NAME>_PASSPHRASE` | Passphrase for encrypted private key |
| `SSH_EXEC_<NAME>_JUMP` | Jump host alias override |

**Example — host named `prod`:**
```bash
SSH_EXEC_PROD_HOST=10.0.0.1
SSH_EXEC_PROD_USER=deploy
SSH_EXEC_PROD_KEY_PATH=/run/secrets/ssh_key
```

**Example — Docker Compose:**
```yaml
environment:
  SSH_EXEC_CONFIG_PATH: /config/hosts.json
  SSH_EXEC_LOG_LEVEL: debug
  SSH_EXEC_PROD_HOST: prod.internal
  SSH_EXEC_PROD_USER: deploy
  SSH_EXEC_PROD_KEY_PATH: /run/secrets/prod_key
```

**Example — Claude Desktop with env vars:**
```json
{
  "mcpServers": {
    "ssh-exec": {
      "command": "node",
      "args": ["C:\\path\\to\\dist\\index.js"],
      "env": {
        "SSH_EXEC_LOG_LEVEL": "debug",
        "SSH_EXEC_PROD_HOST": "10.0.0.1",
        "SSH_EXEC_PROD_USER": "deploy",
        "SSH_EXEC_PROD_KEY_PATH": "C:\\Users\\you\\.ssh\\id_rsa"
      }
    }
  }
}
```

## Logging

Logs go **exclusively to stderr** — stdout is reserved for the MCP JSON-RPC channel. Passwords, passphrases, private keys, and tokens are **automatically masked** in all log output.

```
[2026-05-03T10:00:00.000Z] INFO  SSH-Exec MCP server starting {"tools":20,"logLevel":"info"}
[2026-05-03T10:00:01.123Z] INFO  SSH connection ready {"host":"prod"}
[2026-05-03T10:00:01.125Z] INFO  Tool call completed {"tool":"exec_command","elapsed":312}
[2026-05-03T10:00:02.000Z] WARN  SSH connection error {"host":"staging","err":"ECONNREFUSED"}
```

To capture logs to a file, redirect stderr:
```bash
node dist/index.js 2>> /var/log/ssh-exec-mcp.log
```
