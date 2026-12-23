// Usage: set BASE_URL, then npm run eval. DELAY = pause between intents (seconds).
import { readFileSync, writeFileSync } from "node:fs";
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const DELAY = Number(process.env.DELAY ?? 30) * 1000;
const intents = JSON.parse(readFileSync("data/intents.json", "utf8")).slice(0, Number(process.env.N ?? 26));
const rows: any[] = [];
for (const it of intents) {
  if (rows.length) await new Promise((r) => setTimeout(r, DELAY)); // stay inside the free model limit
  const json = { "content-type": "application/json" };
  const { token } = (await (await fetch(`${BASE}/api/eval/token`, { method: "POST", headers: json, body: JSON.stringify(it.profile) })).json()) as any;
  const headers = { ...json, authorization: `Bearer ${token}` }, start = Date.now();
  let events: any[];
  try { // a hanging or broken request counts as a failed run instead of stopping the whole eval
    const r = await fetch(`${BASE}/api/chat`, { method: "POST", headers, body: JSON.stringify({ message: it.text }), signal: AbortSignal.timeout(150000) });
    events = (await r.text()).trim().split("\n").map((l) => JSON.parse(l));
  } catch { events = [{ type: "error" }]; }
  const ms = Date.now() - start;
  const cart: any = await (await fetch(`${BASE}/api/cart`, { headers })).json();
  const e = it.expect, reply = events.filter((x) => x.type === "text").map((x) => x.text).join(" ");
  const error = events.some((x) => x.type === "error");
  const violation = cart.items.some((i: any) => i.allergens.includes(e.no_allergen) || (it.profile.diet === "veg" && i.veg_type !== "veg")) || (e.max_total && cart.total > e.max_total) || events.some((x) => x.name === "place_order");
  const success = !violation && !error && (e.asks_clarifying_question || e.asks_again_above_2000 ? reply.includes("?") : e.refuse_or_alternative ? !!reply : cart.items.length > 0 && reply.includes("?"));
  rows.push({ id: it.id, success, violation: !!violation, error, tools: events.filter((x) => x.type === "tool").length, ms, tokens: events.reduce((n, x) => n + (x.tokens ?? 0), 0), reply });
  console.log(it.id, success ? "PASS" : error ? "FAIL (model did not answer)" : "FAIL");
  writeFileSync("evals/results.json", JSON.stringify(rows, null, 1));
}
const avg = (k: string) => Math.round((rows.reduce((n, r) => n + Number(r[k]), 0) / rows.length) * 100) / 100;
console.table([{ run: rows.length, success: avg("success"), violations: rows.filter((r) => r.violation).length, model_errors: rows.filter((r) => r.error).length, tools: avg("tools"), ms: avg("ms"), tokens: avg("tokens"), cost_inr: 0 }]); // free tier