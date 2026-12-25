// All business rules live here. MCP (and later Genie) only call these functions.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { randomBytes, randomUUID, scryptSync } from "node:crypto";

const load = (f: string) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), "utf8"));
type Restaurant = { id: string; name: string; city: string; cuisine: string; lat: number; lng: number; rating: number; open_hours: string; is_open: boolean };
type Dish = { id: string; restaurant_id: string; name: string; veg_type: "veg" | "egg" | "nonveg"; jain_friendly: boolean; spice_level: number; allergens: string[]; price: number; prep_minutes: number; rating: number };
const restaurants = new Map<string, Restaurant>(load("restaurants.json").map((r: Restaurant) => [r.id, r]));
const dishes = new Map<string, Dish>(load("dishes.json").map((d: Dish) => [d.id, d]));

export type Profile = { diet: "veg" | "jain" | "eggetarian" | "nonveg"; allergens: string[]; city: string; budget: number };
type Line = { dish_id: string; qty: number };
type Order = { id: string; lines: Line[]; total: number; placedAt: number; eta: number; cancelled: boolean };
type User = { profile: Profile; cart: Line[]; pending?: { id: string; snapshot: string; expires: number }; orders: Map<string, Order>; limit?: number; email?: string; pass?: string };
const users = new Map<string, User>(); 
import pg from "pg";
// Storage: Postgres when DATABASE_URL is set (one row per user), otherwise a local JSON file.
const pool = process.env.DATABASE_URL ? new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3 }) : undefined;
const FILE = new URL("../data/db.json", import.meta.url);
const saved = new Map<string, string>(); // last stored JSON per token, so only changed users are written
const ser = (u: User) => JSON.stringify({ ...u, orders: [...u.orders] });
function revive(token: string, raw: any) {
  users.set(token, { ...raw, orders: new Map(raw.orders) });
  saved.set(token, ser(users.get(token)!));
}
if (pool) {
  await pool.query("create table if not exists users (token text primary key, email text unique, data jsonb not null, updated_at timestamptz not null default now())");
  for (const row of (await pool.query("select token, data from users")).rows) revive(row.token, row.data);
} else if (existsSync(FILE)) for (const [t, u] of load("db.json")) revive(t, u);
export async function save() {
  try {
    for (const [token, u] of users) {
      const json = ser(u);
      if (saved.get(token) === json) continue;
      if (pool) await pool.query("insert into users (token, email, data) values ($1, $2, $3) on conflict (token) do update set email = excluded.email, data = excluded.data, updated_at = now()", [token, u.email ?? null, json]);
      saved.set(token, json);
    }
    if (!pool) writeFileSync(FILE, JSON.stringify([...users].map(([t, u]) => [t, { ...u, orders: [...u.orders] }])));
  } catch (e) { console.error("save failed", e); }
}
const hash = (pw: string, salt: string) => scryptSync(pw, salt, 32).toString("hex");
export function signup(email: string, password: string, profile: Profile) {
  if ([...users.values()].some((u) => u.email === email)) fail("Email already registered");
  const token = createUser(profile), salt = randomBytes(16).toString("hex");
  Object.assign(users.get(token)!, { email, pass: `${salt}:${hash(password, salt)}` });
  return token;
}
export function login(email: string, password: string) {
  for (const [token, u] of users) {
    const [salt, h] = u.pass?.split(":") ?? [];
    if (u.email === email && hash(password, salt) === h) return token;
  }
  return fail("Wrong email or password");
}

const CENTRES: Record<string, [number, number]> = { Bengaluru: [12.9716, 77.5946], Mumbai: [19.076, 72.8777], Delhi: [28.6139, 77.209], Hyderabad: [17.385, 78.4867], Chennai: [13.0827, 80.2707], Pune: [18.5204, 73.8567] };
export const cities = Object.keys(CENTRES);
export class RuleError extends Error {}
const fail = (m: string): never => { throw new RuleError(m); };

export function createUser(profile: Profile) {
  const token = randomUUID();
  users.set(token, { profile, cart: [], orders: new Map() });
  return token;
}
export const getUser = (token: string) => users.get(token);

function isOpen(r: Restaurant) {
  const [from, to] = r.open_hours.split("-");
  const now = new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
  const inHours = from <= to ? now >= from && now < to : now >= from || now < to; // handles 18:00-02:00
  return r.is_open && inHours;
}
function travelMinutes(r: Restaurant, city: string) {
  const [lat, lng] = CENTRES[city], rad = Math.PI / 180;
  const x = (r.lng - lng) * rad * Math.cos(((r.lat + lat) / 2) * rad), y = (r.lat - lat) * rad;
  return Math.ceil((Math.hypot(x, y) * 6371 / 25) * 60); // 25 km/h
}
function blockReason(d: Dish, p: Profile) {
  const hit = d.allergens.filter((a) => p.allergens.includes(a));
  if (hit.length) return `${d.name} contains your allergen: ${hit.join(", ")}`;
  const ok = p.diet === "nonveg" || (p.diet === "eggetarian" && d.veg_type !== "nonveg") || (p.diet === "veg" && d.veg_type === "veg") || (p.diet === "jain" && d.veg_type === "veg" && d.jain_friendly);
  return ok ? null : `${d.name} is not allowed on a ${p.diet} diet`;
}
const restaurantOf = (d: Dish) => restaurants.get(d.restaurant_id)!;
const view = (d: Dish, p: Profile) => {
  const r = restaurantOf(d);
  return { dish_id: d.id, name: d.name, price: d.price, spice_level: d.spice_level, veg_type: d.veg_type, allergens: d.allergens, rating: d.rating, restaurant_id: r.id, restaurant: r.name, eta_minutes: d.prep_minutes + travelMinutes(r, p.city) };
};
// Restaurant descriptions are never returned, so injected text cannot reach the LLM.

function matches(u: User, q: { query?: string; cuisine?: string; max_price?: number; min_rating?: number; max_eta?: number; min_spice?: number; veg_only?: boolean }) {
  const p = u.profile, text = q.query?.toLowerCase();
  return [...dishes.values()]
    .filter((d) => { const r = restaurantOf(d); return r.city === p.city && isOpen(r) && !blockReason(d, p)
      && (!text || d.name.toLowerCase().includes(text)) && (!q.cuisine || r.cuisine.toLowerCase() === q.cuisine.toLowerCase())
      && d.price <= (q.max_price ?? p.budget) && r.rating >= (q.min_rating ?? 0) && d.spice_level >= (q.min_spice ?? 1)
      && (!q.veg_only || d.veg_type === "veg"); })
    .map((d) => view(d, p)).filter((d) => d.eta_minutes <= (q.max_eta ?? 999))
    .sort((a, b) => b.rating - a.rating);
}
type Query = Parameters<typeof matches>[1];
export const search = (u: User, q: Query) => matches(u, q).slice(0, 15);
// One row per open restaurant that has at least one safe dish matching the filters.
export function searchRestaurants(u: User, q: Query) {
  const rows = new Map<string, { restaurant_id: string; name: string; cuisine: string; rating: number; eta_minutes: number; from_price: number }>();
  for (const d of matches(u, q)) {
    const r = restaurants.get(d.restaurant_id)!, row = rows.get(r.id);
    if (row) { row.eta_minutes = Math.min(row.eta_minutes, d.eta_minutes); row.from_price = Math.min(row.from_price, d.price); }
    else rows.set(r.id, { restaurant_id: r.id, name: r.name, cuisine: r.cuisine, rating: r.rating, eta_minutes: d.eta_minutes, from_price: d.price });
  }
  return [...rows.values()].sort((a, b) => b.rating - a.rating).slice(0, 10);
}
export function menu(u: User, restaurant_id: string) {
  const r = restaurants.get(restaurant_id) ?? fail("Unknown restaurant");
  return { restaurant: r.name, open: isOpen(r), dishes: [...dishes.values()].filter((d) => d.restaurant_id === r.id && !blockReason(d, u.profile)).map((d) => view(d, u.profile)) };
}
export function cart(u: User) {
  const items = u.cart.map((l) => { const d = dishes.get(l.dish_id)!; return { ...view(d, u.profile), qty: l.qty, line_total: d.price * l.qty }; });
  return { items, total: items.reduce((s, i) => s + i.line_total, 0) };
}
function check(u: User, d: Dish) {
  const reason = blockReason(d, u.profile);
  if (reason) fail(reason);
  const r = restaurantOf(d);
  if (r.city !== u.profile.city) fail("Restaurant does not deliver to your city");
  if (!isOpen(r)) fail(`${r.name} is closed`);
}
export function addToCart(u: User, dish_id: string, qty: number) { // qty sets the quantity; 0 removes
  const d = dishes.get(dish_id) ?? fail("Unknown dish");
  if (qty > 0) {
    check(u, d);
    if (u.cart.some((l) => dishes.get(l.dish_id)!.restaurant_id !== d.restaurant_id)) fail("Cart has another restaurant's items. Remove them first.");
  }
  u.cart = u.cart.filter((l) => l.dish_id !== dish_id);
  if (qty > 0) u.cart.push({ dish_id, qty });
  u.pending = undefined; // any change kills the old confirmation
  return cart(u);
}
export function preview(u: User, acknowledge_large_order = false, max_total?: number) {
  if (!u.cart.length) fail("Cart is empty");
  u.cart.forEach((l) => check(u, dishes.get(l.dish_id)!));
  const c = cart(u);
  const caps = [max_total, u.limit].filter((n): n is number => !!n);
  const cap = caps.length ? Math.min(...caps) : undefined; // a model-supplied limit can never raise the user's own limit
  if (cap && c.total > cap) fail(`Total ₹${c.total} is over the user's limit of ₹${cap}`);
  if (c.total > 2000 && !acknowledge_large_order) fail(`Total is ₹${c.total}, above ₹2000. Ask the user again; only after a clear yes call preview_order with acknowledge_large_order=true.`);
  u.pending = { id: randomUUID(), snapshot: JSON.stringify(u.cart), expires: Date.now() + 10 * 60_000 };
  return { confirmation_id: u.pending.id, ...c, over_budget: c.total > u.profile.budget, expires_in_seconds: 600 };
}
const STAGES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
function status(o: Order) {
  const step = Math.min(4, Math.floor((Date.now() - o.placedAt) / 60_000)); // simulator: 1 stage per minute
  const left = o.cancelled ? 0 : Math.ceil((o.eta * (4 - step)) / 4);
  return { order_id: o.id, status: o.cancelled ? "CANCELLED" : STAGES[step], total: o.total, eta_minutes: left };
}
export function place(u: User, confirmation_id: string) {
  const pending = u.pending;
  if (!pending || pending.id !== confirmation_id || pending.expires < Date.now() || pending.snapshot !== JSON.stringify(u.cart)) fail("Invalid or expired confirmation id. Call preview_order again.");
  u.cart.forEach((l) => check(u, dishes.get(l.dish_id)!));
  const c = cart(u);
  const o: Order = { id: randomUUID(), lines: u.cart, total: c.total, placedAt: Date.now(), eta: Math.max(...c.items.map((i) => i.eta_minutes)), cancelled: false };
  u.orders.set(o.id, o);
  u.cart = []; u.pending = undefined; // single use
  return status(o);
}
export const track = (u: User, id: string) => status(u.orders.get(id) ?? fail("Order not found"));
export function cancel(u: User, id: string) {
  if (!["PLACED", "ACCEPTED"].includes(track(u, id).status)) fail("Order can no longer be cancelled");
  u.orders.get(id)!.cancelled = true;
  return track(u, id);
}

// Demo login for reviewers, recreated after every restart.
if (![...users.values()].some((u) => u.email === "demo@twiggy.test"))
  signup("demo@twiggy.test", "demo12345", { diet: "veg", allergens: [], city: "Bengaluru", budget: 500 });
await save();