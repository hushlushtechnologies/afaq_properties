import "server-only";

const TIMEOUT_MS = 10_000;
const MAX_BYTES = 200_000;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** The CRM team's example date. The changes reply should include one removal. */
const CHANGES_SINCE = "2026-12-24T08:01:00.000Z";

export interface InventoryTestSettings {
  baseUrl: string;
  apiKey: string;
}

export interface InventoryTestResult {
  endpoint: "properties" | "changes";
  status?: number;
  durationMs: number;
  /** The CRM's reply. The test API holds dummy properties only. */
  body?: unknown;
  problem?: string;
}

/** Null unless both settings are present and the address is safe to use. */
export function getInventoryTestSettings(): InventoryTestSettings | null {
  const apiKey = process.env.INVENTORY_TEST_API_KEY?.trim() ?? "";
  const rawUrl = process.env.INVENTORY_TEST_API_URL?.trim() ?? "";
  if (!/^[\x21-\x7e]{16,512}$/.test(apiKey) || !URL.canParse(rawUrl)) {
    return null;
  }
  const url = new URL(rawUrl);
  const isLocal =
    url.protocol === "http:" &&
    LOOPBACK_HOSTS.has(url.hostname) &&
    !process.env.VERCEL_ENV;
  if (url.protocol !== "https:" && !isLocal) return null;
  if (url.username || url.password || url.search || url.hash) return null;
  return { baseUrl: url.href.replace(/\/+$/, ""), apiKey };
}

async function readLimited(response: Response): Promise<string | null> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks).toString("utf8");
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

async function check(
  endpoint: InventoryTestResult["endpoint"],
  { baseUrl, apiKey }: InventoryTestSettings,
): Promise<InventoryTestResult> {
  const startedAt = Date.now();
  const finish = (
    result: Omit<InventoryTestResult, "endpoint" | "durationMs">,
  ) => ({
    endpoint,
    durationMs: Date.now() - startedAt,
    ...result,
  });
  const query =
    endpoint === "changes"
      ? `?${new URLSearchParams({ updatedSince: CHANGES_SINCE })}`
      : "";

  let status: number | undefined;
  try {
    const response = await fetch(`${baseUrl}/${endpoint}${query}`, {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      cache: "no-store",
      // Never carry the key to another address.
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = response.status;
    const text = await readLimited(response);
    if (text === null) return finish({ status, problem: "reply_too_large" });
    if (text.includes(apiKey)) {
      return finish({ status, problem: "reply_contains_the_key" });
    }
    try {
      const body: unknown = JSON.parse(text);
      return finish({
        status,
        body,
        problem: response.ok ? undefined : "refused",
      });
    } catch {
      // Cloudflare answers with a page or plain text, such as "error code: 1010".
      const code = /error code:?\s*(\d{4})/i.exec(text)?.[1];
      return finish({
        status,
        problem: code ? `cloudflare_${code}` : "not_json",
      });
    }
  } catch (error) {
    const isTimeout = error instanceof Error && error.name === "TimeoutError";
    return finish({ status, problem: isTimeout ? "timeout" : "unreachable" });
  }
}

/** Reads the dummy inventory once. Nothing is stored or shown on the website. */
export function checkInventoryTestApi(settings: InventoryTestSettings) {
  return Promise.all([
    check("properties", settings),
    check("changes", settings),
  ]);
}
