import { lookup } from "node:dns/promises";
import { Agent } from "undici";

const dispatchers = new Map<string, Agent>();

export async function fetchWithResolvedIpv4(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = input instanceof Request ? new URL(input.url) : new URL(input.toString());
  if (url.protocol !== "https:" || isIpAddress(url.hostname)) return fetch(input, init);
  const dispatcher = await dispatcherFor(url.hostname);
  return fetch(input, { ...init, dispatcher } as RequestInit);
}

async function dispatcherFor(hostname: string) {
  const cached = dispatchers.get(hostname);
  if (cached) return cached;
  let addresses: Array<{ address: string; family: number }> = [];
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      addresses = await lookup(hostname, { all: true, family: 4 });
      if (addresses.length) break;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 180 * (attempt + 1)));
    }
  }
  if (!addresses.length && lastError) throw lastError;
  if (!addresses.length) throw new Error(`无法解析外部 API 域名：${hostname}`);
  let index = 0;
  const dispatcher = new Agent({
    connect: {
      family: 4,
      lookup(_hostname, _options, callback) {
        const address = addresses[index++ % addresses.length]!;
        callback(null, address.address, 4);
      }
    }
  });
  dispatchers.set(hostname, dispatcher);
  return dispatcher;
}

function isIpAddress(value: string) {
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(value) || value.includes(":");
}
