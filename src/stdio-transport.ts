/**
 * Stdio transport for MCP — Content-Length framed JSON-RPC over stdin/stdout.
 * Implements the same interface as InMemoryTransport in @modelcontextprotocol/sdk.
 */
export class StdioTransport {
  onmessage?: (msg: unknown, extra?: unknown) => void;
  onclose?:   () => void;
  onerror?:   (err: Error) => void;

  private _buf = Buffer.alloc(0);
  private _started = false;

  async start(): Promise<void> {
    if (this._started) return;
    this._started = true;

    process.stdin.resume();
    process.stdin.on('data', (chunk: Buffer) => {
      this._buf = Buffer.concat([this._buf, chunk]);
      this._processBuffer();
    });

    process.stdin.on('end', () => {
      this.onclose?.();
    });

    process.stdin.on('error', (err) => {
      this.onerror?.(err);
    });
  }

  async close(): Promise<void> {
    this.onclose?.();
  }

  async send(message: unknown): Promise<void> {
    const body   = JSON.stringify(message);
    const header = `Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n`;
    process.stdout.write(header + body);
  }

  private _processBuffer(): void {
    while (true) {
      // Look for header terminator \r\n\r\n
      const sep = this._buf.indexOf('\r\n\r\n');
      if (sep === -1) return;

      const headerStr = this._buf.slice(0, sep).toString('ascii');
      const match     = /Content-Length:\s*(\d+)/i.exec(headerStr);
      if (!match) {
        // Malformed — skip past the separator
        this._buf = this._buf.slice(sep + 4);
        continue;
      }

      const contentLength = parseInt(match[1], 10);
      const bodyStart     = sep + 4;
      if (this._buf.length < bodyStart + contentLength) return; // wait for more data

      const body = this._buf.slice(bodyStart, bodyStart + contentLength).toString('utf8');
      this._buf  = this._buf.slice(bodyStart + contentLength);

      try {
        const msg = JSON.parse(body);
        this.onmessage?.(msg, {});
      } catch (e) {
        this.onerror?.(new Error(`JSON parse error: ${e}`));
      }
    }
  }
}
