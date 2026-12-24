import "server-only";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { findFormatProblems, type InventoryEndpoint } from "./contract";

const TIMEOUT_MS = 10_000;
const MAX_BYTES = 2_000_000;
/** From the CRM's documentation. Only the host comes from the setting. */
const API_PATH = "/api/inventory/v2";
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** The CRM team's example date. The changes reply should include one removal. */
const CHANGES_SINCE = "2026-12-24T08:01:00.000Z";

const PATHS: Record<InventoryEndpoint, string> = {
  live: "properties",
  properties: "properties",
  changes: "changes",
  drafts: "preview/drafts",
};

/** Published, dummy or draft properties. Each feed has its own key. */
export type InventoryFeed =
  "INVENTORY_LIVE" | "INVENTORY_TEST" | "INVENTORY_DRAFT";

export interface InventoryTestSettings {
  baseUrl: string;
  apiKey: string;
}

export interface InventoryTestResult {
  endpoint: InventoryEndpoint;
  status?: number;
  durationMs: number;
  /** The CRM's reply. */
  body?: unknown;
  problem?: string;
  /** Fields that do not fit the website, when the problem is "wrong_format". */
  formatProblems?: string[];
}

/** Why a setting cannot be used. Never includes the value itself. */
export interface InventoryTestSettingProblem {
  setting: `${InventoryFeed}_API_${"URL" | "KEY"}`;
  problem: string;
}

function findKeyProblem(key: string): string | null {
  if (!key) return "missing";
  if (/^https?:/i.test(key)) return "is_a_link";
  if (/INVENTORY_[A-Z]+_API/.test(key)) return "includes_the_setting_name";
  if (/^["'`<]|["'`>]$/.test(key)) return "has_quotes_or_brackets";
  if (/\s/.test(key)) return "has_spaces_or_line_breaks";
  if (!/^[\x21-\x7e]+$/.test(key)) return "has_unusual_characters";
  if (key.length < 16) return "too_short";
  return key.length > 512 ? "too_long" : null;
}

function findUrlProblem(rawUrl: string): string | null {
  if (!rawUrl) return "missing";
  if (!URL.canParse(rawUrl)) return "not_a_web_address";
  const url = new URL(rawUrl);
  const isLocal =
    url.protocol === "http:" &&
    LOOPBACK_HOSTS.has(url.hostname) &&
    !process.env.VERCEL_ENV;
  if (url.protocol !== "https:" && !isLocal) return "not_https";
  return url.username || url.password ? "has_a_login" : null;
}

/** The settings, or what is wrong with them. */
export function getInventorySettings(
  feed: InventoryFeed,
):
  | { settings: InventoryTestSettings }
  | { problems: InventoryTestSettingProblem[] } {
  const apiKey = process.env[`${feed}_API_KEY`]?.trim() ?? "";
  const rawUrl = process.env[`${feed}_API_URL`]?.trim() ?? "";
  const problems: InventoryTestSettingProblem[] = [];
  const urlProblem = findUrlProblem(rawUrl);
  if (urlProblem) {
    problems.push({ setting: `${feed}_API_URL`, problem: urlProblem });
  }
  const keyProblem = findKeyProblem(apiKey);
  if (keyProblem) {
    problems.push({ setting: `${feed}_API_KEY`, problem: keyProblem });
  }
  if (problems.length > 0) return { problems };
  return {
    settings: { baseUrl: new URL(rawUrl).origin + API_PATH, apiKey },
  };
}

/**
 * A plain server request. fetch() adds "Sec-Fetch-Mode: cors", a browser header,
 * and the CRM accepts servers only. This also never follows a redirect, so the
 * key cannot reach another address. The text is null when the reply is too large.
 */
function get(
  url: URL,
  apiKey: string,
  signal: AbortSignal,
): Promise<{ status: number; text: string | null }> {
  const send = url.protocol === "https:" ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const request = send(
      url,
      {
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${apiKey}`,
          "User-Agent": "node",
        },
        signal,
      },
      (response) => {
        const status = response.statusCode ?? 0;
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.byteLength;
          if (size > MAX_BYTES) {
            resolve({ status, text: null });
            response.destroy();
            return;
          }
          chunks.push(chunk);
        });
        response.on("end", () =>
          resolve({ status, text: Buffer.concat(chunks).toString("utf8") }),
        );
        response.on("error", reject);
      },
    );
    request.on("error", reject);
    request.end();
  });
}

/** One read of the CRM's inventory, checked against the website's fields. */
export async function readInventoryEndpoint(
  endpoint: InventoryTestResult["endpoint"],
  { baseUrl, apiKey }: InventoryTestSettings,
  timeoutMs = TIMEOUT_MS,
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

  const signal = AbortSignal.timeout(timeoutMs);
  let status: number | undefined;
  try {
    const response = await get(
      new URL(`${baseUrl}/${PATHS[endpoint]}${query}`),
      apiKey,
      signal,
    );
    status = response.status;
    const { text } = response;
    if (text === null) return finish({ status, problem: "reply_too_large" });
    if (text.includes(apiKey)) {
      return finish({ status, problem: "reply_contains_the_key" });
    }
    try {
      const body: unknown = JSON.parse(text);
      if (status < 200 || status >= 300) {
        return finish({ status, body, problem: "refused" });
      }
      const formatProblems = findFormatProblems(endpoint, body);
      return formatProblems.length > 0
        ? finish({ status, body, problem: "wrong_format", formatProblems })
        : finish({ status, body });
    } catch {
      // Cloudflare answers with a page or plain text, such as "error code: 1010".
      const code = /error code:?\s*(\d{4})/i.exec(text)?.[1];
      return finish({
        status,
        problem: code ? `cloudflare_${code}` : "not_json",
      });
    }
  } catch {
    return finish({
      status,
      problem: signal.aborted ? "timeout" : "unreachable",
    });
  }
}

/** Reads the dummy inventory once. Nothing is stored or shown on the website. */
export function checkInventoryTestApi(settings: InventoryTestSettings) {
  return Promise.all([
    readInventoryEndpoint("properties", settings),
    readInventoryEndpoint("changes", settings),
  ]);
}
