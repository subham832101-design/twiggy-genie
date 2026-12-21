# Twiggy Genie

## Setup
    npm install
    npm test
    npm start

## Test token
    curl -X POST localhost:3000/api/eval/token -H 'content-type: application/json' \
      -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'

MCP endpoint: `/mcp` with `Authorization: Bearer <token>`.

## Feature status
- Done: 8 MCP tools, eval token, ETA, diet/allergen/confirmation rules
- Added: signup/login, saved data, Genie web app, eval script
- Pending: deployment, eval results, restaurant search API, token-by-token streaming

## Known limits
- Data is saved to data/db.json; needs a persistent disk.
- Over MCP, the above-₹2000 re-confirmation relies on the client asking the user.

## AI usage log
- 21 Dec: Claude wrote the initial backend, MCP server and smoke test.
- 21 Dec: Claude wrote the agent, web UI, login, eval script and ARCHITECTURE.md draft.
