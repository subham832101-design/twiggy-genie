import assert from "node:assert";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { app } from "../src/server.ts";

const http = app.listen(0);
const base = `http://localhost:${(http.address() as any).port}`;
const { token } = (await (await fetch(`${base}/api/eval/token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 }) })).json()) as any;
const client = new Client({ name: "test", version: "1" });
await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
const call = async (name: string, args = {}) => (await client.callTool({ name, arguments: args })) as any;

assert.equal((await client.listTools()).tools.length, 8);
assert((await call("place_order", { confirmation_id: "fake" })).isError);
const { results } = (await call("search_restaurants")).structuredContent;
if (results.length) { // empty when all restaurants are closed
  assert(results.every((d: any) => d.veg_type === "veg" && !d.allergens.includes("peanut")));
  await call("add_to_cart", { dish_id: results[0].dish_id });
  const old = (await call("preview_order")).structuredContent.confirmation_id;
  await call("add_to_cart", { dish_id: results[0].dish_id, quantity: 2 });
  assert((await call("place_order", { confirmation_id: old })).isError);
  const id = (await call("preview_order")).structuredContent.confirmation_id;
  assert.equal((await call("place_order", { confirmation_id: id })).structuredContent.status, "PLACED");
}
console.log(`All checks passed (${results.length} search results)`);
await client.close(); http.close();
