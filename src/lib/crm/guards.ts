import "server-only";

const MAX_BODY_BYTES = 16 * 1024;
const RATE_LIMIT = 10;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const DUPLICATE_WINDOW_MS = 60 * 60 * 1000;
const MAX_TRACKED_KEYS = 5_000;

// Held in this server instance's memory, so both checks are best-effort across
// several instances. docs/CRM-INTEGRATION-SETUP.md describes the hosting
// firewall rule that should back up the rate limit in production.
const requestCounts = new Map<string, { count: number; expiresAt: number }>();
const seenSubmissions = new Map<string, { expiresAt: number }>();

function makeRoom(entries: Map<string, { expiresAt: number }>) {
  if (entries.size < MAX_TRACKED_KEYS) return;
  const now = Date.now();
  for (const [key, entry] of entries) {
    if (entry.expiresAt <= now) entries.delete(key);
  }
  // Still full of current entries: drop the oldest one.
  if (entries.size >= MAX_TRACKED_KEYS) {
    const oldest = entries.keys().next().value;
    if (oldest !== undefined) entries.delete(oldest);
  }
}

/** Browsers always send Origin with a POST, so a missing one is refused. */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function isJson(request: Request): boolean {
  const contentType = request.headers.get("content-type") ?? "";
  return contentType.split(";")[0].trim().toLowerCase() === "application/json";
}

/** Counts requests per IP address, separately for each scope. */
export function isRateLimited(
  request: Request,
  scope = "enquiry",
  limit = RATE_LIMIT,
): boolean {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  const key = `${scope}:${ip}`;
  const now = Date.now();
  const entry = requestCounts.get(key);

  if (!entry || entry.expiresAt <= now) {
    makeRoom(requestCounts);
    requestCounts.set(key, { count: 1, expiresAt: now + RATE_WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > limit;
}

/** Returns the body text, or null as soon as it passes the size limit. */
export async function readLimitedBody(
  request: Request,
): Promise<string | null> {
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) {
    return null;
  }
  if (!request.body) return "";

  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** Reserves an ID. Returns false if it is in progress or already delivered. */
export function claimSubmission(submissionId: string): boolean {
  const now = Date.now();
  const entry = seenSubmissions.get(submissionId);
  if (entry && entry.expiresAt > now) return false;
  makeRoom(seenSubmissions);
  seenSubmissions.set(submissionId, { expiresAt: now + DUPLICATE_WINDOW_MS });
  return true;
}

/** Frees an ID after a failed delivery, so the visitor's retry can go through. */
export function releaseSubmission(submissionId: string) {
  seenSubmissions.delete(submissionId);
}

/**
 * In test mode only dummy enquiries may leave the website. These domains are
 * reserved for examples and testing, so no real customer can have one.
 */
export function isDummyEmail(email: string): boolean {
  const domain = email.split("@").pop()?.toLowerCase() ?? "";
  return (
    /^example\.(com|net|org)$/.test(domain) ||
    /\.(test|example|invalid)$/.test(domain)
  );
}

/**
 * Without approval for real enquiries, the stored queue asks for more: the name must also start with "TEST", so a
 * visitor who hides their address behind example.com is still kept out.
 */
export function isDummyCustomer(name: string, email: string): boolean {
  return isDummyEmail(email) && /^test\b/i.test(name.trim());
}
