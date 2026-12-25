# Twiggy Genie

Live: https://twiggy-genie-uond.onrender.com
Test login: demo@twiggy.test / demo12345

## Setup
    npm install
    cp .env.example .env   # add LLM_API_KEY, LLM_BASE_URL, LLM_MODEL and optionally DATABASE_URL, LLM_FALLBACK_MODEL
    npm test
    npm start

Without `DATABASE_URL` the app stores data in a local JSON file. With it, users, carts and orders are stored in Postgres.
`LLM_FALLBACK_MODEL` is a second model that is used when the first one is busy or too slow.

## Test token
    curl -X POST https://twiggy-genie-uond.onrender.com/api/eval/token \
      -H 'content-type: application/json' \
      -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'

MCP endpoint: `/mcp` with `Authorization: Bearer <token>`.
Tools: search_restaurants, get_menu, add_to_cart, view_cart, preview_order, place_order, track_order, cancel_order.

## Feature status
- Done: 8 MCP tools (checked in MCP Inspector), signup/login, eval token, ETA,
  diet/allergen/confirmation rules, spending limit check, restaurant search
  and commerce API, Postgres storage (Neon), Genie web app, model time limits and fallback, eval script, deployment
- Pending: token-by-token streaming, chat history after restart

## Evals
Run `npm run eval` with `BASE_URL` set to a running server. It runs the first 26 sample intents end to end, pauses between them to stay inside the free model limit, and writes `evals/results.json`.

| Run | Success | Violations | Note |
|---|---|---|---|
| 1 | 69% | 0 | first run |
| 2 | 62% | 0 | 8 runs got no model reply |
| 3 | 77% | 0 | after prompt and empty-reply fix |
| 4 | 65% | 0 | after database and spending limit changes; 6 of 9 fails were empty model replies |
| 5 | 88% | 0 | after time limits and a fallback model; the 3 fails (6, 15, 20) are cases where the data has nothing matching |

Run 5: avg tool calls 2.88, latency 12.0 s, tokens 6340, cost ₹0 (free Gemini tier).
Results vary between runs because the free model's replies differ. Pass checks are simple heuristics, not a human review.
Run 5 was measured on 23 Dec. Later changes (25 Dec: a spicy-search rule, asking before changing the cart, and the spending limit fix) were checked by hand in the chat, not with a new eval run.

One failure and the fix: in runs 1, 2 and 4 the model sometimes gave an empty reply or hung, so the intent failed. I added retries, a 30 s limit per model call and a fallback model, and run 5 had no empty replies.

Another fix: in a manual test the model sent a higher `max_total` than the user's own limit and a ₹368 order got through a "under ₹300" request. The code now uses the smaller of the two limits.

## Known limits
- Chat history is kept in memory and is lost on restart; orders are not.
- Free hosting sleeps when idle, so the first request can take up to a minute (a free uptime monitor pings it every 5 minutes).
- Over MCP, the above-₹2000 re-confirmation and the spending limit rely on the client passing the flags honestly.
- The delivery address is the city centre, so ETA is approximate.
- The model once invented a name for the user; a prompt rule now forbids it, but it has not been re-evaluated.

## Docs
See ARCHITECTURE.md for the diagram, data model and trade-offs.

## AI usage log
- 21 Dec: Claude wrote most of the code, docs and eval script, and suggested
  fixes from eval results. I set up GitHub and Render and ran the tests.
- 21 Dec: Claude added the restaurant search and commerce API routes.
- 22 Dec: Claude wrote the full ARCHITECTURE.md, the max_total spending limit check and the Postgres storage. I created the Neon database and set DATABASE_URL on Render.
- 23 Dec: Claude added model time limits and a fallback model after eval run 4; run 5 reached 88%.
- 25 Dec: Claude changed the spending limit so a model-supplied limit can never exceed the user's own, and added prompt rules (spicy search, ask before changing the cart). I tested these by hand in the chat.