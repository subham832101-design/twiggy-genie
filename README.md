# Twiggy Genie

Live: https://twiggy-genie-uond.onrender.com
Test login: demo@twiggy.test / demo12345

## Setup
    npm install
    cp .env.example .env   # add LLM_API_KEY, LLM_MODEL and optionally DATABASE_URL
    npm test
    npm start

Without `DATABASE_URL` the app stores data in a local JSON file. With it, users, carts and orders are stored in Postgres.

## Test token
    curl -X POST https://twiggy-genie-uond.onrender.com/api/eval/token \
      -H 'content-type: application/json' \
      -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'

MCP endpoint: `/mcp` with `Authorization: Bearer <token>`.

## Feature status
- Done: 8 MCP tools (checked in MCP Inspector), signup/login, eval token, ETA,
  diet/allergen/confirmation rules, spending limit check, restaurant search
  and commerce API, Postgres storage (Neon), Genie web app, eval script, deployment
- Pending: token-by-token streaming, chat history after restart

## Eval results (21 Dec, 26 intents, free Gemini tier)
| Run | Success | Violations |
|---|---|---|
| 1 | 69% | 0 |
| 2 | 62% (8 runs got no model reply) | 0 |
| 3 | 77% | 0 |

Run 3: avg tool calls 2.46, latency 10.5 s, tokens 4595, cost ₹0.
Pass checks are simple heuristics.

## Known limits
- Chat history is kept in memory and is lost on restart; orders are not.
- Free hosting sleeps when idle, so the first request can take up to a minute.
- Over MCP, the above-₹2000 re-confirmation relies on the client asking the user.

## Docs
See ARCHITECTURE.md for the diagram, data model and trade-offs.

## AI usage log
- 21 Dec: Claude wrote most of the code, docs and eval script, and suggested
  fixes from eval results. I set up GitHub and Render and ran the tests.
- 21 Dec: Claude added the restaurant search and commerce API routes.
- 22 Dec: Claude wrote the full ARCHITECTURE.md, the max_total spending limit check and the Postgres storage. I created the Neon database and set DATABASE_URL on Render.