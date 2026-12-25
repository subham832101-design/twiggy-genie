# Twiggy Genie: AI-Powered Food Ordering over MCP

An AI-powered food ordering assistant. Users find restaurants, explore menus, manage a cart, place orders and track deliveries through natural-language chat, and any MCP-capable assistant can do the same through the MCP server.

**Live application:** https://twiggy-genie-uond.onrender.com

---

## Demo Login

| Field | Credentials |
|---|---|
| Email | demo@twiggy.test |
| Password | demo12345 |

---

## Project Overview

Twiggy Genie combines a Large Language Model (Gemini), the Model Context Protocol (MCP), a REST commerce API and PostgreSQL. The same service layer (`src/service.ts`) serves the web chat, the REST API and the MCP tools, so every client gets the same rules.

The restaurant and dish data comes from the supplied dataset (120 restaurants, 3,000 dishes), loaded into memory at start. Users, carts and orders are stored in PostgreSQL.

---

## Key Features

- Conversational ordering in English or Hinglish.
- Restaurant and dish search with diet, allergen, price, rating, spice and ETA filters.
- Menus, cart, order preview, order placement, cancellation and tracking.
- Order lifecycle PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY, DELIVERED, driven by a simulator.
- Signup and login, with each cart and order belonging to one user.
- 8 MCP tools with typed schemas and bearer-token authentication.
- PostgreSQL storage (Neon), with a local JSON fallback.
- Model retries, a 30 second time limit per model call and a fallback model.

---

## Technology Stack

| Category | Technology |
|---|---|
| Backend | Node.js, TypeScript, Express |
| Frontend | Single-page web chat (`public/index.html`) |
| AI | Gemini through an OpenAI-compatible API, with a fallback model |
| Protocol | Model Context Protocol (Streamable HTTP) |
| Database | PostgreSQL on Neon (JSON file fallback) |
| Hosting | Render, with a free uptime monitor |
| Testing | npm smoke test, MCP Inspector, custom eval script |

---

## Application Architecture

See `ARCHITECTURE.md` for the diagram, data model and trade-offs. In short: web chat and external MCP clients both reach `src/service.ts`, which holds all business rules.

---

## MCP Integration

Endpoint: `POST /mcp` with `Authorization: Bearer <token>`.

| Tool | Description |
|---|---|
| `search_restaurants` | Search safe, open dishes and restaurants in the user's city. |
| `get_menu` | Menu of a restaurant, filtered for the user's diet and allergens. |
| `add_to_cart` | Set the quantity of a dish in the cart (0 removes it). |
| `view_cart` | Show the cart. |
| `preview_order` | Preview the cart and get a confirmation id. |
| `place_order` | Place the order; requires the id from `preview_order`. |
| `track_order` | Order status. |
| `cancel_order` | Cancel an order that is not yet being prepared. |

All 8 tools are listed in MCP Inspector, and `place_order` with a fake id returns an error. The other tools were exercised through the Genie chat.

### Get a test token

```bash
curl -X POST https://twiggy-genie-uond.onrender.com/api/eval/token \
  -H 'content-type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

The returned token works as the MCP bearer token.

---

## Business Rules & Safety Controls

Enforced in code (`src/service.ts`, `src/agent.ts`), not only in the prompt:

- A dish that breaks the user's diet or allergens cannot enter the cart or an order.
- Closed restaurants (closed flag or outside opening hours, including overnight) cannot take orders.
- `place_order` needs the confirmation id from `preview_order`: same user, not expired (10 min), same cart, single use.
- A total above ₹2,000 needs a second explicit step.
- A spending limit stated by the user (for example "under 300") is enforced; the model cannot raise it, and the smaller limit always applies.
- Restaurant descriptions never reach the model, so instructions hidden in restaurant data cannot affect Genie.
- Genie only places an order after the user says yes to a preview shown in an earlier message.

Enforced by prompt rules only (tested by hand):

- Genie asks the user before changing quantities or swapping items when a limit is exceeded.
- Genie searches with a higher spice level for spicy requests and does not invent a name for the user.

---

## Database & Storage

Without `DATABASE_URL` the app stores data in a local JSON file. With it, each user (with cart and orders) is stored as one row in Postgres, so users, carts and orders survive restarts.

---

## Feature Status

| Feature | Status |
|---|---|
| Signup / login, per-user data | Done |
| Evaluation token API | Done |
| Restaurant search and commerce API | Done |
| Cart, preview, order, tracking, cancellation | Done |
| 8 MCP tools | Done |
| Diet, allergen, spending-limit and confirmation rules | Done |
| Delivery ETA | Done |
| PostgreSQL integration | Done |
| Retry, time limit, fallback model | Done |
| Eval script | Done |
| Live deployment | Done |
| Token-by-token streaming | Pending |
| Persistent chat history | Pending |

---

## Local Setup

```bash
git clone https://github.com/subham832101-design/twiggy-genie
cd twiggy-genie
npm install
cp .env.example .env
npm test
npm start
```

Set these in `.env`:

```env
LLM_API_KEY=your_api_key
LLM_BASE_URL=your_llm_base_url
LLM_MODEL=your_primary_model
DATABASE_URL=your_postgresql_connection_string   # optional
LLM_FALLBACK_MODEL=your_fallback_model           # optional
```

Never commit `.env`, API keys or database credentials.

---

## Evals

```bash
BASE_URL=https://twiggy-genie-uond.onrender.com npm run eval
```

The script runs the first 26 sample intents end to end, pauses between them to stay inside the free model limit, checks the expected outcomes and violations, and writes `evals/results.json`.

| Run | Success | Violations | Notes |
|---|---:|---:|---|
| 1 | 69% | 0 | first run |
| 2 | 62% | 0 | 8 requests got no model reply |
| 3 | 77% | 0 | prompt and empty-reply fix |
| 4 | 65% | 0 | after database and spending-limit changes; 6 of 9 fails were empty model replies |
| 5 | 88% | 0 | after time limits and a fallback model |

Run 5: avg tool calls 2.88, avg latency 12.0 s, avg tokens 6,340, cost ₹0 (free Gemini tier). Its 3 fails (intents 6, 15, 20) are cases where the data has nothing matching, and Genie answered correctly.

Notes:
- Results vary between runs because model replies differ. Checks are simple heuristics, not human review.
- Run 5 was on 23 Dec. The changes of 25 Dec were tested by hand but are not in a new eval run.

---

## Problems Found and Fixed

1. **Empty or hanging model replies** (runs 1, 2, 4): added retries, a 30 s limit per model call and a fallback model. Run 5 had no empty replies.
2. **Model-supplied spending limit could exceed the user's own** (found in a chat test on 25 Dec): the code now always uses the smaller limit.
3. **Genie changed a quantity without asking**: a prompt rule now makes it ask first.
4. **"Spicy" search returned mild dishes**: a prompt rule now searches with a higher spice level.

---

## Known Limitations

- Chat history is kept in memory and is lost on restart; users, carts and orders are kept.
- Free hosting sleeps when idle, so the first request can take up to a minute (a free uptime monitor pings it every 5 minutes).
- Over MCP, the spending limit and the above-₹2,000 re-confirmation rely on the client passing the flags honestly.
- The delivery address is the city centre, so ETA is approximate.
- The 25 Dec prompt rules (no invented user names, spicy search, asking before changing the cart) were tested by hand only.

---

## Future Improvements

- Token-by-token streaming.
- Persistent chat history.
- Hash tokens in the database.
- Real delivery addresses and more accurate ETA.
- More eval cases and automated regression tests.

---

## AI Usage Log

Claude AI was used throughout development for code generation, debugging suggestions and documentation. Claude wrote most of the code, the docs and the eval script. I did the setup and deployment (GitHub, Render, Neon, UptimeRobot), ran the tests, MCP Inspector checks and evals, read the results, and decided what to keep.

| Date | Claude | Me |
|---|---|---|
| 21 Dec | Backend, MCP server, agent, web UI, eval script, search and commerce API | Repo, Render deployment, test runs |
| 22 Dec | Postgres storage, spending limit, ARCHITECTURE.md | Neon database, DATABASE_URL, checks |
| 23 Dec | Time limits, retries, fallback model | UptimeRobot, MCP Inspector, eval runs |
| 25 Dec | Spending-limit fix, spicy search and cart prompts | Chat testing that found both problems |

---

## Documentation

- `ARCHITECTURE.md`: diagram, data model, rules and trade-offs.
- `.env.example`: environment variable template. kaisa hai