# Layers, domains and components

Everything is drawn on one diagram that never rearranges. Layers and domains are two ways to light it up:
- **A layer** lights up its members and every connection that touches them.
- **A domain** lights up its members, every connection that touches them, and the hops its features take through shared pieces (CDN, API host, bus). That shows how requests reach the domain. A feature's hops into another domain's own services stay dark, so a side effect elsewhere doesn't light that domain up.

A feature that serves several domains (a resume import that adds both skills and topics) lists them all in `domain`, and is listed under each.

The lit connections trace in, in the order the flow runs, then keep moving. The left-to-right order of the diagram follows the order of the layers list.

## Default layers
Use these ids. `build.py` fills in their labels, colors and descriptions. Keep only the layers that have nodes, and list them in this order, which is the order requests usually flow in.

| id | Label | Put here |
|---|---|---|
| `client` | UI | Web, mobile and desktop apps, static sites and their hosting buckets |
| `edge` | Edge and routing | DNS, CDN, WAF, load balancers, API gateways, ingress |
| `api` | API and services | Anything that answers a request while the caller waits |
| `messaging` | Messaging and events | Queues, topics, buses, streams, dead-letter queues |
| `async` | Async processing | Workers, job runners, consumers, schedulers, workflows |
| `data` | Data | Databases, caches, object storage holding app data, search indexes |
| `analytics` | Analytics | Warehouses, ETL, BI, product analytics SaaS, event archives kept for analysis or replay |
| `ai` | AI and models | Model APIs (Bedrock, OpenAI, Anthropic, Vertex) and ML endpoints |
| `identity` | Identity and secrets | User pools, auth providers, KMS, secret stores |
| `integrations` | Integrations | Email, SMS, payments and other third-party APIs |
| `observability` | Observability and cost | Logging, metrics, tracing, alerting, budgets |
| `delivery` | Build and delivery | Registries, CI/CD. Include only when asked |

The icon map gives each type a default layer. Override it when the code says otherwise:
- A Lambda that only consumes events belongs in `async`, not `api`.
- A bucket that hosts a website belongs in `client`.
- An archive kept for replay can go in `analytics` or `messaging`; pick by how it's used.

**Custom layers.** When the user asks for a layer that isn't in the list, or names one differently ("analytics layer", "ML platform"), add it to `layers` with your own `label`, `color` and `description`, and move the right nodes into it. When they ask to see a layer the repo doesn't have, tell them plainly. Don't invent members for it.

## Domains
Domains are the business areas a product team would name: "Billing", "Search", "Onboarding". Take them from, in order:
1. What the user says.
2. Docs that describe modules or bounded contexts (`docs/architecture/*.md`, ADRs, a README section per area).
3. Module and folder boundaries in the services (`src/domains/<x>`, `apps/<x>`, packages in a monorepo).
4. Route prefixes (`/api/billing/...`) and event sources (`billing.InvoicePaid`).
5. UI page groups.

Aim for 4 to 14 domains. Fold tiny ones into a neighbor and split one that covers half the system. Auth and account management usually form their own domain ("Identity" or "Accounts").

**Tagging nodes.**
- A component or node that serves one domain gets that domain.
- A node that serves two or three domains in a meaningful way lists each of them; it lights up for each of its domains.
- Infrastructure that everything uses (the API host, the main database, the CDN, the bus) gets `["shared"]`.

## Components
Highlighting a domain only works if domains have their own boxes. When a single deployable (one API, one worker, one monolith) serves many domains, add its code modules as child nodes:
- **One component per domain-aligned module.** Use the module's folder or crate name as the label, and `<parent>.<module>` as the id.
- **Layer:** usually the parent's layer. A UI app's page groups are in `client`; a worker's handlers are in `async`.
- **Domains:** the module's domain, or `["shared"]` for cross-cutting modules (auth middleware, helpers). Leave out pure utility modules.
- **Edges go from the component.** `api.billing` → `stripe`, not `api` → `stripe`, so that each domain lights up its own path. Keep edges on the parent only when the whole deployable does the thing (CDN → API).
- **Several deployables can each have components in the same domain** (the API's `skills` routes and the worker's `skills` jobs). That's what makes a domain's flow visible across the system.
