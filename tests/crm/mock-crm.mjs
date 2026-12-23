// A stand-in CRM that runs only on this computer. It is not the real CRM's API.
//
// The start of the dummy email address chooses the behaviour:
//   reject@…  400    broken@…  500    login@…  200 with a web page
//   moved@…   redirect    dropped@…  connection closed    slow@…  no reply
//   anything else is accepted
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

export async function startMockCrm(port = 0, onReceive = () => {}) {
  const received = [];
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    received.push({ path: req.url, body });
    onReceive(body);

    const send = (status, value, headers = {}) => {
      res.writeHead(status, { "Content-Type": "application/json", ...headers });
      res.end(typeof value === "string" ? value : JSON.stringify(value));
    };
    const behaviour = String(body.customer?.email ?? "").split("@")[0];

    if (behaviour === "reject") return send(400, { error: "mock" });
    if (behaviour === "broken") return send(500, { error: "mock" });
    if (behaviour === "login") return send(200, "<html>Sign in</html>");
    if (behaviour === "moved") return send(307, {}, { Location: "/moved" });
    if (behaviour === "dropped") return req.socket.destroy();
    if (behaviour === "slow") return undefined;
    return send(201, { mockAccepted: true });
  });

  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}/mock-leads`,
    received,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}

// Run directly: node tests/crm/mock-crm.mjs
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mock = await startMockCrm(4999, (body) => console.log(body));
  console.log(`Mock CRM ready. Use CRM_API_URL=${mock.url}`);
}
