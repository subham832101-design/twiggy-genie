# Architecture
```mermaid
flowchart LR
  Web[Genie web UI] --> Agent --> MCP[MCP server]
  Client[Claude / Cursor / Inspector] --> MCP
  MCP --> Service[service.ts rules] --> Data[(JSON data + db.json)]
```
## Data model
User (email, scrypt password hash, profile, cart, pending confirmation, orders). Restaurant 1—n Dish.

## Trade-offs
- JSON file instead of a database: simple, but needs a persistent disk and one server instance.
- Rules live in service.ts, so both clients get the same checks.
- Restaurant descriptions are never sent to the model.
- Genie blocks place_order unless the user said yes to a preview from an earlier turn. Outside MCP clients must ask their user themselves.
