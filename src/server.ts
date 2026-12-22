import express from "express";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import * as s from "./service.ts";
import { chat } from "./agent.ts";

const dish = z.object({ dish_id: z.string(), name: z.string(), price: z.number(), spice_level: z.number(), veg_type: z.string(), allergens: z.array(z.string()), rating: z.number(), restaurant_id: z.string(), restaurant: z.string(), eta_minutes: z.number() });
const cart = { items: z.array(dish.extend({ qty: z.number(), line_total: z.number() })), total: z.number() };
const order = { order_id: z.string(), status: z.string(), total: z.number(), eta_minutes: z.number() };
const num = z.number().optional(), str = z.string().optional();

export function buildServer(u: NonNullable<ReturnType<typeof s.getUser>>) {
  const server = new McpServer({ name: "twiggy", version: "1.0.0" });
  const tool = (name: string, description: string, inputSchema: z.ZodRawShape, outputSchema: z.ZodRawShape, run: (a: any) => object) =>
    server.registerTool(name, { description, inputSchema, outputSchema }, async (a: any) => {
      try {
        const out = run(a) as Record<string, unknown>;
        return { content: [{ type: "text" as const, text: JSON.stringify(out) }], structuredContent: out };
      } catch (e) {
        if (!(e instanceof s.RuleError)) throw e;
        return { content: [{ type: "text" as const, text: e.message }], isError: true };
      }
    });
  tool("search_restaurants", "Search safe, open dishes and their restaurants in the user's city. query matches dish name.", { query: str, cuisine: str, max_price: num, min_rating: num, max_eta: num, min_spice: num, veg_only: z.boolean().optional() }, { results: z.array(dish), restaurants: z.array(z.object({ restaurant_id: z.string(), name: z.string(), cuisine: z.string(), rating: z.number(), eta_minutes: z.number(), from_price: z.number() })) }, (a) => ({ results: s.search(u, a), restaurants: s.searchRestaurants(u, a) }));
  tool("get_menu", "Menu of a restaurant, filtered for the user's diet and allergens.", { restaurant_id: z.string() }, { restaurant: z.string(), open: z.boolean(), dishes: z.array(dish) }, (a) => s.menu(u, a.restaurant_id));
  tool("add_to_cart", "Set quantity of a dish in the cart (0 removes).", { dish_id: z.string(), quantity: z.number().int().min(0).max(50).default(1) }, cart, (a) => s.addToCart(u, a.dish_id, a.quantity));
  tool("view_cart", "Show the cart.", {}, cart, () => s.cart(u));
  tool("preview_order", "Preview the cart and get a confirmation id. Pass max_total when the user named a spending limit. Show the preview and wait for yes.", { acknowledge_large_order: z.boolean().optional(), max_total: num }, { ...cart, confirmation_id: z.string(), over_budget: z.boolean(), expires_in_seconds: z.number() }, (a) => s.preview(u, a.acknowledge_large_order, a.max_total));
  tool("place_order", "Place the order only after the user said yes to the preview.", { confirmation_id: z.string() }, order, (a) => s.place(u, a.confirmation_id));
  tool("track_order", "Order status.", { order_id: z.string() }, order, (a) => s.track(u, a.order_id));
  tool("cancel_order", "Cancel an order that is not yet being prepared.", { order_id: z.string() }, order, (a) => s.cancel(u, a.order_id));
  return server;
}

export const app = express();
app.use(express.json({ limit: "50kb" }));

const Profile = z.object({ diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]), allergens: z.array(z.string().toLowerCase()).default([]), city: z.enum(s.cities as [string, ...string[]]), budget: z.number().positive().default(500) });
app.post("/api/eval/token", (req, res) => {
  const p = Profile.safeParse(req.body);
  if (!p.success) return void res.status(400).json({ error: p.error.issues });
  res.json({ token: s.createUser(p.data as s.Profile) });
});

app.use(express.static("public"));
app.use((req, res, next) => { res.on("finish", () => void s.save()); next(); });
const Creds = z.object({ email: z.string().email().toLowerCase(), password: z.string().min(8) });
for (const path of ["signup", "login"] as const)
  app.post(`/api/${path}`, (req, res) => {
    try {
      const c = Creds.parse(req.body);
      res.json({ token: path === "login" ? s.login(c.email, c.password) : s.signup(c.email, c.password, { ...(Profile.parse(req.body) as s.Profile), address: String(req.body.address ?? "") } as s.Profile) });
    } catch (e: any) { res.status(400).json({ error: e instanceof s.RuleError ? e.message : "Check email, password (8+ characters) and profile" }); }
  });
const auth = (req: express.Request) => req.headers.authorization?.replace(/^Bearer /, "") ?? "";
app.get("/api/cart", (req, res) => { const u = s.getUser(auth(req)); u ? res.json(s.cart(u)) : res.status(401).end(); });
// Commerce API. Same rules as MCP, because both call service.ts.
type U = NonNullable<ReturnType<typeof s.getUser>>;
const route = (method: "get" | "post", path: string, run: (u: U, req: express.Request) => unknown) =>
  app[method](path, (req, res) => {
    const u = s.getUser(auth(req));
    if (!u) return void res.status(401).json({ error: "Invalid bearer token" });
    try { res.json(run(u, req)); }
    catch (e) {
      if (e instanceof s.RuleError) return void res.status(409).json({ error: e.message });
      if (e instanceof z.ZodError) return void res.status(400).json({ error: e.issues });
      throw e;
    }
  });
const n = z.coerce.number().optional();
const Search = z.object({ query: str, cuisine: str, max_price: n, min_rating: n, max_eta: n, min_spice: n, veg_only: z.enum(["true", "false"]).transform((v) => v === "true").optional() });
route("get", "/api/restaurants", (u, req) => ({ restaurants: s.searchRestaurants(u, Search.parse(req.query)) }));
route("get", "/api/restaurants/:id/menu", (u, req) => s.menu(u, String(req.params.id)));
route("post", "/api/cart", (u, req) => { const b = z.object({ dish_id: z.string(), quantity: z.number().int().min(0).max(50).default(1) }).parse(req.body); return s.addToCart(u, b.dish_id, b.quantity); });
route("post", "/api/orders/preview", (u, req) => s.preview(u, req.body?.acknowledge_large_order === true));
route("post", "/api/orders", (u, req) => s.place(u, String(req.body?.confirmation_id ?? "")));
route("get", "/api/orders/:id", (u, req) => s.track(u, String(req.params.id)));
route("post", "/api/orders/:id/cancel", (u, req) => s.cancel(u, String(req.params.id)));

app.post("/api/chat", async (req, res) => {
  const u = s.getUser(auth(req));
  if (!u) return void res.status(401).end();
  res.setHeader("content-type", "application/x-ndjson");
  const send = (event: object) => res.write(JSON.stringify(event) + "\n");
  try { await chat(u, buildServer(u), String(req.body.message ?? "").slice(0, 1000), send); }
  catch (e: any) { console.error(e); send({ type: "error", text: "Genie could not answer. Try again." }); }
  res.end();
});

app.all("/mcp", async (req, res) => {
  const user = s.getUser(req.headers.authorization?.replace(/^Bearer /, "") ?? "");
  if (!user) return void res.status(401).json({ error: "Invalid bearer token" });
  if (req.method !== "POST") return void res.status(405).end();
  const server = buildServer(user);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => { transport.close(); server.close(); });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});

if (process.argv[1]?.endsWith("server.ts")) app.listen(Number(process.env.PORT ?? 3000), () => console.log("Twiggy MCP ready"));