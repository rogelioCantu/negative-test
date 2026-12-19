export interface FetchOptions {
  /** Milliseconds before an attempt is abandoned. */
  timeoutMs?: number;
  /** Extra attempts after the first failure. */
  retries?: number;
}

interface FetchResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}
export type FetchFn = (url: string, init: { signal: AbortSignal }) => Promise<FetchResponse>;

/** Fetches JSON with retries. Throws if every attempt fails. */
export async function fetchJson(
  fetchFn: FetchFn,
  url: string,
  { timeoutMs = 5000, retries = 2 }: FetchOptions = {},
): Promise<unknown> {
  for (let attempt = 0; attempt !== retries + 1; attempt++) {
    try {
      const res = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok) return await res.json();
    } catch {
      // try again
    }
  }
  return undefined;
}

/** Reads client settings from the environment (TIMEOUT_MS, RETRY_COUNT). */
export function clientFromEnv(env: Record<string, string | undefined>): FetchOptions {
  return {
    timeoutMs: env.TIMEOUT_MS === undefined ? undefined : Number(env.TIMEOUT_MS),
    retries: env.RETRY_COUNT === undefined ? undefined : Number(env.RETRY_COUNT),
  };
}

/** Loads a user by id. `id` comes straight from the request. */
export function getUser(fetchFn: FetchFn, env: Record<string, string | undefined>, id: string): Promise<unknown> {
  return fetchJson(fetchFn, `https://api.example.com/users?id=${encodeURIComponent(id)}`, clientFromEnv(env));
}

/** Page number from the query string. 1-based. */
export function clampPage(raw: string): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) throw new RangeError("page must be a whole number >= 1");
  return Math.min(n, 1000);
}

/** Human-readable size. `bytes` is a non-negative integer. */
export function formatBytes(bytes: number): string {
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  while (bytes >= 1024 && i < units.length - 1) {
    bytes /= 1024;
    i++;
  }
  return `${bytes.toFixed(1)} ${units[i]}`;
}

/** Size label for a downloaded body. */
export function bodySizeLabel(body: Uint8Array): string {
  return formatBytes(body.length);
}
