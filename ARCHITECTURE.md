# Architecture

One Node/TypeScript app (Express) serves the web UI, the REST commerce API and the MCP endpoint. All three call the same functions in `src/service.ts`, so every client gets the same rules.

```mermaid
flowchart LR
  UI[Genie web UI] -->|chat, NDJSON stream| Agent[agent.ts: LLM tool loop]
  Agent -->|in-memory MCP| MCP[/mcp server/]
  Ext[Claude Desktop, Cursor, Inspector] -->|Streamable HTTP + Bearer| MCP
  UI --> REST[REST commerce API]
  MCP --> Svc[service.ts: rules]
  REST --> Svc
  Svc --> Seed[(restaurants.json, dishes.json)]
  Svc --> DB[(Postgres on Neon: users table, one JSON row per user)]
```

## Data model
- **Restaurant** (id, name, city, cuisine, lat/lng, rating, open_hours, is_open) 1—n **Dish** (id, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating). Loaded read-only from the dataset with ids unchanged.
- **User** (email, scrypt password hash, profile: diet, allergens, city, budget, address), **cart** (dish id + quantity), one **pending confirmation** (id, cart snapshot, expiry), **orders** (lines, total, placed time, ETA).
- Postgres table `users(token primary key, email unique, data jsonb, updated_at)`. Each user, with cart and orders, is one row, loaded into memory at start and saved after each request when it changed.
- Every cart and order lives inside one user object. A bearer token maps to exactly one user, so there is no way to read another user's data.

## Rules enforced in code (service.ts)
| Rule | Where |
|---|---|
| Allergen or diet violation cannot enter the cart | `addToCart`, re-checked in `preview` and `place` |
| Closed restaurant (flag or open hours, incl. overnight) cannot take orders | `check` |
| `place_order` needs the id from `preview_order`: same user, not expired (10 min), same cart, single use | `place` |
| Total above ₹2000 needs a second explicit step | `preview` |
| User spending limit (`max_total`) | `preview` |
| Restaurant descriptions never reach the model | `view` and `menu` do not return them |
| Genie only places an order after the user says yes to a preview from an earlier turn | `agent.ts` |

## Order lifecycle
PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY, DELIVERED. The simulator computes the stage from the time since placing (one stage per minute), so no background job is needed. ETA = prep minutes + straight-line travel at 25 km/h from the restaurant to the city centre; the remaining ETA shrinks as the order moves on. Cancel works only before PREPARING.

## Trade-offs
- **One JSON row per user in Postgres.** Simple schema and easy to isolate users, but no relational queries on orders. Tokens are stored as plain keys; hashing them is the next improvement. Without `DATABASE_URL` the app falls back to a local file.
- **State is held in memory and written through.** Fast and simple, but it assumes a single running instance.
- **Stateless MCP.** A new server object per request, so it needs no sessions; no server-to-client notifications.
- **Address is the city centre.** The brief gives no geocoding, so ETA is approximate.
- **Large-order and spending-limit checks over MCP** rely on the client passing the flags honestly; Genie sets them only after the user's yes. Code limits the damage but cannot prove human consent.
- **Prompt only guides, code decides.** The model can be wrong or tricked, so safety never depends on it.
- **Chat history is in memory**, so it is lost on restart, while orders are kept.