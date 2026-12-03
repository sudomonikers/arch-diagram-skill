# architecture.json

One JSON object. `validate.py` enforces the rules marked "required".

```json
{
  "schema": 1,
  "title": "Acme Shop",
  "subtitle": "Serverless storefront on AWS",
  "summary": "One paragraph a newcomer can read first: what the system does and how it is shaped.",
  "source": { "url": "https://github.com/acme/shop", "ref": "main", "generatedAt": "2026-01-31" },

  "layers": [
    { "id": "client" }, { "id": "edge" }, { "id": "api" }, { "id": "data" },
    { "id": "analytics", "label": "Analytics", "description": "Order events copied to the warehouse" }
  ],
  "domains": [
    { "id": "catalog", "label": "Catalog", "description": "Products, prices and search" },
    { "id": "orders", "label": "Orders", "description": "Checkout, payment and fulfillment" }
  ],

  "nodes": [
    { "id": "web", "label": "Storefront", "kind": "aws_s3_bucket", "layer": "client", "domains": ["shared"],
      "description": "React app served as static files", "resources": ["aws_s3_bucket.web"],
      "details": ["Versioned bucket, private, served only through the CDN"],
      "evidence": [{ "file": "infra/web.tf", "line": 3 }] },
    { "id": "api", "label": "Shop API", "kind": "aws_lambda_function", "layer": "api", "domains": ["shared"],
      "evidence": [{ "file": "infra/api.tf", "line": 10 }] },
    { "id": "api.orders", "label": "orders", "parent": "api", "kind": "component", "layer": "api", "domains": ["orders"],
      "description": "Checkout and order history routes", "evidence": [{ "file": "src/orders/mod.rs", "line": 1 }] },
    { "id": "stripe", "label": "Stripe", "kind": "stripe", "icon": "brand/stripe", "layer": "integrations",
      "domains": ["orders"], "external": true, "evidence": [{ "file": "src/orders/pay.rs", "line": 40 }] }
  ],

  "edges": [
    { "from": "api.orders", "to": "stripe", "mode": "sync", "label": "create payment intent",
      "evidence": [{ "file": "src/orders/pay.rs", "line": 52 }] }
  ],

  "features": [
    { "id": "checkout", "label": "Checkout", "domain": "orders",
      "summary": "A shopper pays for their cart and gets an order number.",
      "trigger": "Shopper presses Pay on the cart page",
      "steps": [
        { "from": "web", "to": "api.orders", "mode": "sync", "action": "POST /orders with the cart",
          "detail": "The cart is sent with the session token; the API checks stock first.",
          "evidence": [{ "file": "web/src/cart/pay.ts", "line": 18 }, { "file": "src/orders/routes.rs", "line": 22 }] },
        { "from": "api.orders", "to": "stripe", "mode": "sync", "action": "Create a payment intent",
          "evidence": [{ "file": "src/orders/pay.rs", "line": 52 }] }
      ],
      "notes": "Optional: caveats, failure paths, retries." }
  ]
}
```

## Data models (optional)
Data models describe what each datastore holds. The same shape works for any store: graph labels, SQL tables, document collections, DynamoDB items, object-store prefixes, cache keys and event types on a bus.

```json
"models": [
  { "id": "user", "label": "User", "store": "db", "kind": "table", "group": "accounts",
    "description": "A person who can sign in",
    "fields": [
      { "name": "id", "type": "uuid", "key": "primary" },
      { "name": "email", "type": "text", "key": "unique" },
      { "name": "org_id", "type": "uuid", "key": "foreign", "note": "the user's organization" }
    ],
    "usedBy": [
      { "node": "api.auth", "access": "readwrite", "evidence": [{ "file": "src/auth/repo.ts", "line": 31 }] },
      { "node": "worker.billing", "access": "read" }
    ],
    "evidence": [{ "file": "db/migrations/001_users.sql", "line": 1 }] }
],
"relations": [
  { "from": "user", "to": "org", "label": "org_id", "kind": "foreign-key", "cardinality": "many-to-one" }
]
```

| Key | Required | What |
|---|---|---|
| `models[].id`, `label` | yes | Ids are separate from node ids. Use the store's own name for the label (table, label, collection) |
| `models[].store` | yes | The node that holds it: a database, bucket, cache, queue or bus |
| `models[].kind` | no | `node` (graph label), `table`, `view`, `collection`, `document`, `item` (DynamoDB / key-value), `object` (an object-store prefix), `key` (a cache key pattern), `event` (a message type on a bus or queue), `index`, `other` |
| `models[].group` | no | A subgraph, schema, module or DynamoDB table that the entity-relationship view can filter by |
| `models[].fields` | no | `name`, then optional `type`, `key` and `note`. `key` is one of `primary`, `partition`, `sort`, `foreign`, `unique` or `index`, or a list of them. List the keys and the fields that matter, about 12 at most |
| `models[].usedBy` | no, but expected | The nodes or components that read or write it: `node`, `access` (`read`, `write` or `readwrite`) and `evidence` |
| `relations[]` | no | `from` and `to` model ids, `label` (relationship type, foreign-key column, attribute name), `kind` (`relationship`, `foreign-key`, `embedded` or `reference`), and optional `cardinality`, `fields` (the properties a graph relationship carries, or the columns of a join), `description` and `evidence`. The entity-relationship view shows the properties on the line, and clicking it shows them in full |

A feature step can name the models it touches with `"models": ["user", "org"]`.

## Boundaries (optional)
Boundaries are where trust or ownership changes: the public internet, a cloud account, a region, a network, a cluster, a third party. Each one holds top-level nodes and can sit inside another.

```json
"boundaries": [
  { "id": "internet", "label": "Public internet", "kind": "internet", "nodes": ["browser"] },
  { "id": "aws", "label": "AWS account (us-east-1)", "kind": "account" },
  { "id": "public-edge", "label": "Public edge", "kind": "trust", "parent": "aws", "nodes": ["cdn", "waf"],
    "description": "Reachable from anywhere", "evidence": [{ "file": "infra/cdn.tf", "line": 12 }] },
  { "id": "vpc", "label": "Private VPC", "kind": "network", "parent": "aws", "nodes": ["api", "db"] },
  { "id": "saas", "label": "Third parties", "kind": "third-party", "nodes": ["stripe"] }
]
```

| Key | Required | What |
|---|---|---|
| `id`, `label` | yes | |
| `kind` | no | `internet`, `cloud`, `account`, `region`, `network`, `subnet`, `cluster`, `trust`, `third-party`, `on-prem` or `other`. The kind picks the color |
| `parent` | no | The boundary it sits inside |
| `nodes` | no | Top-level node ids (not components). A node belongs to at most one boundary: the innermost one |
| `description`, `evidence`, `color` | no | |

An edge that crosses a boundary can say how the crossing is protected: `"auth": "SigV4 (CloudFront origin access control)"`, and optionally `"protocol": "HTTPS"`. Selecting a boundary lists its ways in and out with their `auth`, and `validate.py` flags any crossing that has none recorded.

## Docs (optional)
The repo's own markdown docs, shown in the page's Docs view and linked from everything they describe. They're embedded at build time from the repo, never copied into the model, so the docs stay the source of truth.

```json
"docs": [
  { "id": "overview", "file": "docs/overview.md", "kind": "overview" },
  { "id": "billing", "file": "docs/architecture/billing.md", "kind": "architecture" },
  { "id": "adr-stripe", "file": "docs/adr/0007-stripe.md", "kind": "decision" }
]
```

| Key | Required | What |
|---|---|---|
| `id` | yes | Short and stable |
| `file` | yes | Path from the repo root |
| `kind` | no | `overview`, `architecture`, `data-model`, `decision` (ADRs), `guide` or `readme`. The Docs view groups by kind, and panels list decisions apart from other docs |
| `title` | no | Defaults to the file's first `#` heading |

Nodes, domains, layers, features, models and boundaries can link the docs about them: `"docs": [{ "doc": "billing", "section": "Refunds" }]`, where `section` is a heading's text (optional). Panels show these links first, then the docs that mention the thing in backticks (found automatically).

## Top level
| Key | Required | What |
|---|---|---|
| `title` | yes | System name |
| `subtitle` | no | One line under the title |
| `summary` | no | A paragraph that shows when nothing is selected |
| `source` | no | `url` (https repo URL), `ref` (branch or commit) and `generatedAt` (date). When `url` is set, evidence becomes links |
| `layers` | yes | Ordered the way requests flow; the diagram reads left to right in this order. Each entry needs only `id` when it's a default layer (see `partitioning.md`). `label`, `color` and `description` override the default or define a custom layer |
| `domains` | yes | Each entry has `id`, `label` and `description`; `color` is optional. Never list `shared` here |
| `nodes`, `edges` | yes | See below |
| `models`, `relations` | no | See "Data models" |
| `boundaries` | no | See "Boundaries" |
| `docs` | no | See "Docs" |
| `features` | no | See below |

## Node
| Key | Required | What |
|---|---|---|
| `id` | yes | Stable, short, kebab-case. Components use `<parent>.<module>` |
| `label` | yes | What it is for, in a few words |
| `layer` | yes | A layer id |
| `domains` | yes | One or more domain ids, or `["shared"]` |
| `kind` | no | The IaC type (`aws_lambda_function`, `AWS::SQS::Queue`, `Deployment`), the package (`neo4rs`), the image (`postgres`), or `component`. The icon and the small grey type line come from this |
| `kindLabel` | no | Overrides the grey type line ("Lambda function", "Rust module") |
| `icon` | no | An icon id such as `aws/AmazonCognito`, `gcp/cloud_run`, `azure/Function-Apps`, `brand/stripe` or `generic/queue`. It wins over `kind`. Find ids with `scripts/icons.py search` |
| `parent` | no | Makes this a component drawn inside its parent |
| `external` | no | `true` for services hosted outside this repo's infrastructure (drawn dashed) |
| `description` | no | One or two sentences |
| `details` | no | Short facts, mostly from folded resources ("Function URL, auth NONE", "Retries once, then DLQ") |
| `resources` | no | IaC addresses folded into this node |
| `evidence` | no, but expected | `[{ "file": "relative/path", "line": 12, "match": "text on that line", "note": "optional" }]`. `match` is a short, distinctive piece of the cited line (a call, a route, a resource address). With it, `validate.py` notices when the code moves and `relink.py` moves the line number to follow it |

## Edge
| Key | Required | What |
|---|---|---|
| `from`, `to` | yes | Node ids. Point the arrow the way the call or the data goes: the caller points to the callee, the publisher to the bus, the bus to the consumer |
| `mode` | no | `sync` (default), `async` or `data` |
| `label` | no | A short verb phrase ("publishes SkillFilled", "reads profile") |
| `auth`, `protocol` | no | How a crossing is protected and carried ("JWT bearer", "presigned URL", "mTLS"; "HTTPS", "Bolt", "SMTP") |
| `description`, `evidence`, `id` | no | |

The diagram leaves out edges between a node and its own parent.

## Feature
| Key | Required | What |
|---|---|---|
| `id`, `label` | yes | |
| `domain` | yes | The domain it belongs to, or a list of them when it serves several (it's listed under each) |
| `summary` | no | What the user gets, in one sentence |
| `trigger` | no | What starts it |
| `steps` | yes | Ordered. Each step has `from`, `to`, `action` (a short phrase), and optional `mode`, `detail`, `models` and `evidence`. Some edge must connect `from` and `to` in either direction (a response step goes against the arrow). An edge to a node also counts for its components, so the edge CDN → `api` carries a step from the CDN to `api.auth`. `from` = `to` is allowed for work inside one node |
| `notes` | no | Failure paths, retries, caveats |
