import "server-only";

import type { CrmQueueSettings } from "@/lib/crm/types";
import { decrypt, encrypt } from "@/lib/crm/queue/encryption";

const STORE_TIMEOUT_MS = 5_000;
const READ_CHUNK = 50;

/** Entries delete themselves after 7 days, acknowledged or not. */
export const RETENTION_SECONDS = 7 * 24 * 60 * 60;
/** A safety limit, so runaway submissions cannot fill the database. */
export const MAX_PENDING = 500;

const getKeys = ({ namespace }: CrmQueueSettings) => ({
  pending: `crm:${namespace}:pending`,
  item: (id: string) => `crm:${namespace}:item:${id}`,
  ack: (id: string) => `crm:${namespace}:ack:${id}`,
});

type Command = (string | number)[];

/** What is stored for each enquiry. Only `data` holds personal details. */
interface StoredItem {
  createdAt: string;
  data: string;
}

export type EnqueueResult = "queued" | "duplicate" | "conflict" | "full";

/**
 * Runs commands as one Redis transaction through Upstash's REST API: either
 * all of them take effect together or none do. Throws if the store fails.
 */
async function run(
  settings: CrmQueueSettings,
  commands: Command[],
): Promise<unknown[]> {
  const response = await fetch(new URL("/multi-exec", settings.storeUrl), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${settings.storeToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(commands),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(STORE_TIMEOUT_MS),
  });
  const replies: unknown = response.ok ? await response.json() : null;
  if (!Array.isArray(replies) || replies.length !== commands.length) {
    throw new Error(`queue store replied ${response.status}`);
  }
  return replies.map((reply: { result?: unknown; error?: string }) => {
    if (reply.error !== undefined)
      throw new Error("queue store command failed");
    return reply.result;
  });
}

function parseItem(raw: unknown): StoredItem | null {
  return typeof raw === "string" ? (JSON.parse(raw) as StoredItem) : null;
}

/** Adds an enquiry once. Repeating the same ID never overwrites the first. */
export async function enqueue(
  settings: CrmQueueSettings,
  submissionId: string,
  canonicalJson: string,
): Promise<EnqueueResult> {
  const keys = getKeys(settings);
  const now = Date.now();
  const [, waiting] = await run(settings, [
    ["ZREMRANGEBYSCORE", keys.pending, "-inf", now - RETENTION_SECONDS * 1000],
    ["ZCARD", keys.pending],
  ]);
  if (Number(waiting) >= MAX_PENDING) return "full";

  const item: StoredItem = {
    createdAt: new Date(now).toISOString(),
    data: encrypt(canonicalJson, submissionId, settings.encryptionKey),
  };
  const [created, , stored, acknowledgedAt] = await run(settings, [
    [
      "SET",
      keys.item(submissionId),
      JSON.stringify(item),
      "NX",
      "EX",
      RETENTION_SECONDS,
    ],
    ["ZADD", keys.pending, "NX", now, submissionId],
    ["GET", keys.item(submissionId)],
    ["GET", keys.ack(submissionId)],
  ]);

  // Already collected by the CRM: a late retry must not queue it again.
  // readPending() also ignores acknowledged IDs, in case this step fails.
  if (acknowledgedAt !== null) {
    await run(settings, [["ZREM", keys.pending, submissionId]]);
  }
  if (created !== null) return "queued";

  const existing = parseItem(stored);
  const same =
    existing !== null &&
    decrypt(existing.data, submissionId, settings.encryptionKey) ===
      canonicalJson;
  return same ? "duplicate" : "conflict";
}

/**
 * Returns the oldest unacknowledged enquiries. Reading changes nothing: they
 * are returned again on every call until the CRM acknowledges them.
 */
export async function readPending(
  settings: CrmQueueSettings,
  limit: number,
): Promise<{ submissions: unknown[]; unreadable: number }> {
  const keys = getKeys(settings);
  const submissions: unknown[] = [];
  const stale: string[] = [];
  let unreadable = 0;

  for (let start = 0; submissions.length < limit; start += READ_CHUNK) {
    const [range] = await run(settings, [
      ["ZRANGE", keys.pending, start, start + READ_CHUNK - 1],
    ]);
    const ids = range as string[];
    if (ids.length === 0) break;

    const [items, acks] = (await run(settings, [
      ["MGET", ...ids.map(keys.item)],
      ["MGET", ...ids.map(keys.ack)],
    ])) as (string | null)[][];

    for (const [index, id] of ids.entries()) {
      if (submissions.length === limit) break;
      const item = parseItem(items[index]);
      if (!item || acks[index] !== null) {
        stale.push(id);
        continue;
      }
      const json = decrypt(item.data, id, settings.encryptionKey);
      if (json === null) unreadable += 1;
      else submissions.push(JSON.parse(json));
    }
    if (ids.length < READ_CHUNK) break;
  }

  // Expired or already acknowledged entries only need tidying up.
  if (stale.length > 0) await run(settings, [["ZREM", keys.pending, ...stale]]);
  return { submissions, unreadable };
}

/**
 * Marks enquiries as received by the CRM. Safe to repeat: the first
 * acknowledgement time is kept. Unknown IDs are reported and nothing else
 * is affected.
 */
export async function acknowledge(
  settings: CrmQueueSettings,
  ids: string[],
): Promise<{ acknowledged: string[]; unknown: string[] }> {
  if (ids.length === 0) return { acknowledged: [], unknown: [] };
  const keys = getKeys(settings);

  const [items, acks] = (await run(settings, [
    ["MGET", ...ids.map(keys.item)],
    ["MGET", ...ids.map(keys.ack)],
  ])) as (string | null)[][];
  const isKnown = (index: number) =>
    items[index] !== null || acks[index] !== null;
  const acknowledged = ids.filter((_, index) => isKnown(index));
  const unknown = ids.filter((_, index) => !isKnown(index));

  if (acknowledged.length > 0) {
    const now = new Date().toISOString();
    await run(settings, [
      ...acknowledged.map((id) => [
        "SET",
        keys.ack(id),
        now,
        "NX",
        "EX",
        RETENTION_SECONDS,
      ]),
      ["ZREM", keys.pending, ...acknowledged],
    ]);
  }
  return { acknowledged, unknown };
}
