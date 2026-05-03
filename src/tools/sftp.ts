import { createReadStream, createWriteStream } from 'fs';
import { stat } from 'fs/promises';
import { getConnection } from '../ssh-manager.js';
import type { RemoteFileEntry } from '../types.js';
import type { Client, SFTPWrapper, Stats } from 'ssh2';

function getSftp(conn: Client): Promise<SFTPWrapper> {
  return new Promise((resolve, reject) => {
    conn.sftp((err, sftp) => {
      if (err) reject(new Error(`SFTP subsystem error: ${err.message}`));
      else resolve(sftp);
    });
  });
}

function permString(mode: number): string {
  const types  = ['---', '--x', '-w-', '-wx', 'r--', 'r-x', 'rw-', 'rwx'];
  const owner  = types[(mode >> 6) & 7];
  const group  = types[(mode >> 3) & 7];
  const others = types[mode & 7];
  return owner + group + others;
}

export const sftpTools = {
  upload_file: {
    description: 'Upload a local file to a remote host via SFTP',
    inputSchema: {
      type: 'object',
      properties: {
        host:       { type: 'string', description: 'Host alias' },
        localPath:  { type: 'string', description: 'Absolute path to local file' },
        remotePath: { type: 'string', description: 'Absolute destination path on remote host' },
      },
      required: ['host', 'localPath', 'remotePath'],
    },
    async handler(args: Record<string, unknown>) {
      const hostName   = String(args.host);
      const localPath  = String(args.localPath);
      const remotePath = String(args.remotePath);

      const localStat = await stat(localPath);
      const conn  = await getConnection(hostName);
      const sftp  = await getSftp(conn);

      return new Promise((resolve, reject) => {
        sftp.fastPut(localPath, remotePath, (err) => {
          sftp.end();
          if (err) return reject(new Error(`Upload failed: ${err.message}`));
          resolve({ success: true, localPath, remotePath, sizeBytes: localStat.size });
        });
      });
    },
  },

  download_file: {
    description: 'Download a remote file to local path via SFTP',
    inputSchema: {
      type: 'object',
      properties: {
        host:       { type: 'string', description: 'Host alias' },
        remotePath: { type: 'string', description: 'Absolute path on remote host' },
        localPath:  { type: 'string', description: 'Absolute destination path on local machine' },
      },
      required: ['host', 'remotePath', 'localPath'],
    },
    async handler(args: Record<string, unknown>) {
      const hostName   = String(args.host);
      const remotePath = String(args.remotePath);
      const localPath  = String(args.localPath);

      const conn = await getConnection(hostName);
      const sftp = await getSftp(conn);

      return new Promise((resolve, reject) => {
        sftp.fastGet(remotePath, localPath, (err) => {
          sftp.end();
          if (err) return reject(new Error(`Download failed: ${err.message}`));
          resolve({ success: true, remotePath, localPath });
        });
      });
    },
  },

  list_remote_dir: {
    description: 'List contents of a directory on the remote host',
    inputSchema: {
      type: 'object',
      properties: {
        host:      { type: 'string', description: 'Host alias' },
        remotePath: { type: 'string', description: 'Remote directory path (default: ~)', default: '.' },
      },
      required: ['host'],
    },
    async handler(args: Record<string, unknown>) {
      const hostName   = String(args.host);
      const remotePath = String(args.remotePath ?? '.');

      const conn = await getConnection(hostName);
      const sftp = await getSftp(conn);

      return new Promise<{ path: string; count: number; entries: RemoteFileEntry[] }>((resolve, reject) => {
        sftp.readdir(remotePath, (err, list) => {
          sftp.end();
          if (err) return reject(new Error(`readdir failed: ${err.message}`));

          const entries: RemoteFileEntry[] = list.map((item) => {
            const mode = item.attrs.mode ?? 0;
            let type: RemoteFileEntry['type'] = 'other';
            // eslint-disable-next-line no-bitwise
            if ((mode & 0o170000) === 0o100000) type = 'file';
            else if ((mode & 0o170000) === 0o040000) type = 'directory';
            else if ((mode & 0o170000) === 0o120000) type = 'symlink';

            return {
              name:        item.filename,
              type,
              size:        item.attrs.size ?? 0,
              permissions: permString(mode & 0o777),
              modifiedAt:  new Date((item.attrs.mtime ?? 0) * 1000).toISOString(),
              owner:       String(item.attrs.uid ?? 0),
            };
          });

          entries.sort((a, b) => {
            if (a.type === 'directory' && b.type !== 'directory') return -1;
            if (a.type !== 'directory' && b.type === 'directory') return 1;
            return a.name.localeCompare(b.name);
          });

          resolve({ path: remotePath, count: entries.length, entries });
        });
      });
    },
  },

  delete_remote_file: {
    description: 'Delete a file or empty directory on the remote host',
    inputSchema: {
      type: 'object',
      properties: {
        host:       { type: 'string', description: 'Host alias' },
        remotePath: { type: 'string', description: 'Remote path to delete' },
        isDir:      { type: 'boolean', description: 'Set true to remove a directory (must be empty)', default: false },
      },
      required: ['host', 'remotePath'],
    },
    async handler(args: Record<string, unknown>) {
      const hostName   = String(args.host);
      const remotePath = String(args.remotePath);
      const isDir      = Boolean(args.isDir ?? false);

      const conn = await getConnection(hostName);
      const sftp = await getSftp(conn);

      return new Promise((resolve, reject) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const cb = (err: any) => {
          sftp.end();
          if (err) return reject(new Error(`Delete failed: ${err.message}`));
          resolve({ success: true, remotePath });
        };
        if (isDir) sftp.rmdir(remotePath, cb);
        else sftp.unlink(remotePath, cb);
      });
    },
  },
};
