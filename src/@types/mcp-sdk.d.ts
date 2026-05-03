declare module '@modelcontextprotocol/sdk/server/index.js' {
  export class Server {
    constructor(info: { name: string; version: string }, options?: { capabilities?: Record<string, unknown> });
    setRequestHandler(schema: unknown, handler: (req: unknown) => Promise<unknown>): void;
    connect(transport: unknown): Promise<void>;
  }
}
