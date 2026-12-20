/**
 * A request the HTTP transport cannot parse, or one that fails while it is
 * being handled, gets an error response and leaves the server running.
 */

import { connect, type AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const failCreateServer = vi.hoisted(() => ({ on: false }));

vi.mock('../server.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../server.js')>();
  return {
    ...actual,
    createServer: (...args: Parameters<typeof actual.createServer>) => {
      if (failCreateServer.on) throw new Error('simulated failure while handling a request');
      return actual.createServer(...args);
    },
  };
});

import { startHttpTransport } from '../http.js';

const ENV_KEYS = [
  'CONDUIT_S2S_SECRET',
  'MCP_ALLOW_INSECURE_DEV',
  'MCP_HTTP_PORT',
  'MCP_HTTP_HOST',
  'AUTH_MODE',
  'DIALPAD_API_KEY',
  'LOG_LEVEL',
] as const;

const savedEnv = new Map<string, string | undefined>();
let server: Server | undefined;
let port = 0;
const unhandled: unknown[] = [];
const onUnhandled = (reason: unknown) => unhandled.push(reason);

/** Sends raw bytes, so the request line and Host header are not tidied by an HTTP client. */
function sendRaw(payload: string): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: '127.0.0.1', port });
    const chunks: Buffer[] = [];
    socket.setTimeout(5000, () => socket.destroy(new Error('timeout waiting for a response')));
    socket.on('connect', () => socket.write(payload));
    socket.on('data', (chunk: Buffer) => chunks.push(chunk));
    socket.on('error', reject);
    socket.on('close', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const match = /^HTTP\/1\.1 (\d{3})/.exec(text);
      if (!match) reject(new Error(`no HTTP response: ${JSON.stringify(text.slice(0, 80))}`));
      else resolve({ status: Number(match[1]), text });
    });
  });
}

const rawGet = (target: string, host: string) =>
  sendRaw(`GET ${target} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`);

async function expectStillServing(): Promise<void> {
  const health = await rawGet('/health', 'localhost');
  expect(health.status).toBe(200);
  expect(health.text).toContain('"status":"ok"');
  expect(server?.listening).toBe(true);
}

beforeAll(() => {
  for (const key of ENV_KEYS) savedEnv.set(key, process.env[key]);
  process.on('unhandledRejection', onUnhandled);
});

afterAll(() => {
  process.off('unhandledRejection', onUnhandled);
  for (const key of ENV_KEYS) {
    const value = savedEnv.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

beforeEach(async () => {
  process.env.MCP_HTTP_PORT = '0';
  process.env.MCP_HTTP_HOST = '127.0.0.1';
  process.env.LOG_LEVEL = 'error';
  process.env.MCP_ALLOW_INSECURE_DEV = '1';
  delete process.env.CONDUIT_S2S_SECRET;
  delete process.env.AUTH_MODE;
  delete process.env.DIALPAD_API_KEY;
  failCreateServer.on = false;
  unhandled.length = 0;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  server = await startHttpTransport();
  port = (server.address() as AddressInfo).port;
});

afterEach(async () => {
  vi.restoreAllMocks();
  const s = server;
  server = undefined;
  if (s?.listening) await new Promise<void>((resolve) => s.close(() => resolve()));
});

describe('HTTP malformed requests', () => {
  it.each([
    ['//', 'localhost'],
    ['//?x=1', 'localhost'],
    ['http://', 'localhost'],
  ])('answers 400 to the request target %j and stays up', async (target, host) => {
    const res = await rawGet(target, host);
    expect(res.status).toBe(400);
    expect(res.text).toContain('{"error":"Bad request"}');
    await expectStillServing();
    expect(unhandled).toEqual([]);
  });

  it.each([['['], ['[::1'], ['a b'], ['exa mple.com:99999'], ['%']])(
    'ignores the malformed Host header %j and stays up',
    async (host) => {
      const health = await rawGet('/health', host);
      expect(health.status).toBe(200);
      const missing = await rawGet('/nope', host);
      expect(missing.status).toBe(404);
      await expectStillServing();
      expect(unhandled).toEqual([]);
    },
  );

  it('routes on the path only, whatever the Host header says', async () => {
    const res = await rawGet('/healthz?x=1', 'other.example:1234');
    expect(res.status).toBe(200);
  });

  it('answers 500 when handling a request throws, and stays up', async () => {
    failCreateServer.on = true;
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const res = await sendRaw(
      'POST /mcp HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n' +
        'Content-Type: application/json\r\nAccept: application/json, text/event-stream\r\n' +
        `Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
    );
    expect(res.status).toBe(500);
    expect(res.text).toContain('{"error":"Internal server error"}');
    expect(res.text).not.toContain('simulated failure');

    failCreateServer.on = false;
    await expectStillServing();
    // Let any late rejection surface before checking there was none.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(unhandled).toEqual([]);
  });
});
