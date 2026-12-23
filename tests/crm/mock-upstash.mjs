// A stand-in for the Upstash database that runs only on this computer. It
// supports just the commands the queue uses, sent to /multi-exec.
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

export async function startMockUpstash(token, port = 0) {
  const values = new Map();
  const sets = new Map();
  const state = { values, sets, failing: false, requests: 0 };

  const get = (key) => {
    const entry = values.get(key);
    if (entry && entry.expiresAt <= Date.now()) values.delete(key);
    return values.get(key)?.value ?? null;
  };
  const sorted = (key) =>
    [...(sets.get(key) ?? [])].sort(
      (a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1),
    );
  const zset = (key) => sets.get(key) ?? sets.set(key, new Map()).get(key);

  const commands = {
    GET: (key) => get(key),
    MGET: (...keys) => keys.map(get),
    SET: (key, value, nx, ex, seconds) => {
      if (nx !== "NX" || ex !== "EX") throw new Error("unexpected SET options");
      if (get(key) !== null) return null;
      values.set(key, { value, expiresAt: Date.now() + seconds * 1000 });
      return "OK";
    },
    ZADD: (key, nx, score, member) => {
      if (nx !== "NX") throw new Error("unexpected ZADD options");
      if (zset(key).has(member)) return 0;
      zset(key).set(member, score);
      return 1;
    },
    ZCARD: (key) => zset(key).size,
    ZRANGE: (key, start, stop) =>
      sorted(key)
        .slice(start, stop + 1)
        .map(([member]) => member),
    ZREM: (key, ...members) =>
      members.filter((member) => zset(key).delete(member)).length,
    ZREMRANGEBYSCORE: (key, _min, max) =>
      sorted(key).filter(([member, score]) => {
        return score <= max && zset(key).delete(member);
      }).length,
  };

  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    state.requests += 1;
    const send = (status, body) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (state.failing) return send(500, { error: "mock failure" });
    if (req.headers.authorization !== `Bearer ${token}`)
      return send(401, { error: "unauthorized" });
    if (req.url !== "/multi-exec") return send(404, { error: "not found" });
    // Runs without pausing, so a transaction is never interleaved.
    return send(
      200,
      JSON.parse(raw).map(([name, ...args]) => {
        try {
          return { result: commands[name](...args) };
        } catch (error) {
          return { error: String(error) };
        }
      }),
    );
  });

  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  return {
    ...state,
    setFailing: (failing) => (state.failing = failing),
    requestCount: () => state.requests,
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

// Run directly: node tests/crm/mock-upstash.mjs
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const store = await startMockUpstash("local-only", 4998);
  console.log(
    `Local queue ready. UPSTASH_REDIS_REST_URL=${store.url} UPSTASH_REDIS_REST_TOKEN=local-only`,
  );
}
