# arch-diagram

**A Claude Code skill that reads your repo and builds an interactive architecture diagram of it, as one HTML file you can open offline, commit or send to anyone.**

Ask Claude to "make an architecture diagram of this repo." It reads your infrastructure-as-code and source, works out the services, datastores, queues and third-party APIs and how they connect, and draws them with the official AWS, Google Cloud and Azure icons. Then you can click through it: light up a layer or a business domain, step through a feature from the button press to the database write with links to the code that does each step, browse every data model and event, and read the repo's own docs alongside it.

[![Demo: touring a generated architecture diagram](docs/demo.gif)](docs/demo.mp4)

<sub>The diagram Claude generated for [Atlas of Us](https://github.com/sudomonikers/atlas_of_us/tree/main/architecture-diagram): 29 services, 101 connections, 46 traced features. Click the GIF for the full-resolution video.</sub>

## What you get

**Architecture view.** The whole system in one diagram, laid out left to right by the ELK layout engine with arrows routed around the boxes. The layout stays put; selecting things highlights them instead of rearranging the diagram.

- **Layers and domains.** Pick a technical layer (UI, edge, API, messaging, async, data, AI, identity, billing...) or a business domain (accounts, skills, billing...). Its services light up, the view glides to them, and requests animate along their arrows in flow order.
- **Feature flows.** Pick a feature, like "Buy credits", and its steps draw one after another along the real routes. Each step is explained and links to the file and line of code that makes it happen. Press play, step with the arrow keys, or share a link to one step (`#sel=feature:checkout&step=3`).
- **Trust boundaries.** A toggle groups services by where trust or ownership changes: public internet, cloud account, public edge, private networks, third parties. Each crossing shows how it's protected (SigV4, JWT, presigned URL, IAM policy...), and the validator flags any crossing that has no protection recorded.
- **Search, zoom and SVG export.** Click anything to see what it is, what it depends on, which features use it, and which docs mention it.

**Data view.** Every datastore's models in one format, whatever the storage: SQL tables, graph labels, document collections, DynamoDB items, object prefixes, cache keys. Each store gets an entity-relationship diagram with key markers (PK, SK, FK, UQ, IX) and labeled relations. Picking a model shows its fields, its relations, and the code that reads and writes it.

**Events view.** A catalog of every event, each drawn between the services that publish it and the services that consume it, with its payload. Events that nothing consumes are flagged.

**Docs view.** The repo's own docs and ADRs in a reader, linked both ways with the diagram. Backticked names the diagram knows (services, models, events, files) link into it, and every detail panel lists the docs and decisions about what's selected. The docs are embedded in the HTML, so sharing the file shares them too.

## Works with

Terraform, CloudFormation/SAM, CDK, Pulumi, Serverless Framework, Kubernetes/Helm and docker-compose. It also works on repos with no IaC at all, building the picture from the code, its dependencies and its deploy config.

The icon set includes the official AWS, Google Cloud and Azure architecture icons, plus brand icons from simple-icons for services like Stripe, Neo4j and Postgres. About 300 Terraform resource types and 100 packages map to an icon automatically.

## Install

In Claude Code:

```
/plugin marketplace add sudomonikers/arch-diagram-skill
/plugin install arch-diagram@arch-diagram-skill
```

To update later, run `/plugin marketplace update arch-diagram-skill`.

Or copy `plugins/arch-diagram/skills/arch-diagram` into `~/.claude/skills/` (just for you) or into a repo's `.claude/skills/` (for everyone working in that repo). The same folder, zipped, can be uploaded as a skill on claude.ai.

The scripts need Python 3.8 or newer and nothing else. The diagram is read-only: Claude doesn't run Terraform, cloud CLIs or your app, and never opens secret values (`.env` files, secret tfvars, state files).

## Use

Ask in the repo you want drawn:

- "Make an architecture diagram of this repo"
- "Add the checkout flow to the architecture diagram"
- "Refresh the architecture diagram"
- "Add an analytics layer with the warehouse and the event archive"

The skill writes two files to `architecture-diagram/`:

| File | What it is |
|---|---|
| `architecture.json` | The model: nodes, edges, layers, domains, data models, features. Worth committing. |
| `architecture.html` | The viewer: one self-contained file that works offline. Open it, commit it or attach it. |

To change the diagram, edit the JSON or ask Claude to, then rebuild:

```
python3 <skill>/scripts/build.py architecture-diagram/architecture.json --repo .
```

"Refresh" keeps the diagram current as the code changes: it moves code references to follow lines that moved, re-traces features whose code changed, and tells you what was added, removed and changed.

## How it works

Claude does the understanding; the scripts do the drawing. Claude never hand-writes the HTML, so every diagram has the same viewer and passes the same checks.

| Piece | Job |
|---|---|
| `scripts/scan.py` | Takes inventory: IaC resources, dependency manifests, SDK clients, outbound URLs, env var names (never values), routes, event handlers, schema files, the graph labels and SQL tables each file queries, and docs |
| `references/*.md` | Guides Claude through finding nodes and edges, folding noise, assigning layers and domains, drawing trust boundaries, modeling each store's data, and tracing features |
| `scripts/validate.py` | Checks the model: every reference resolves, each feature step follows a real edge, and every cited file and line exists |
| `scripts/relink.py` | On refresh, moves line numbers to follow code that moved and lists evidence whose code is gone |
| `scripts/build.py` | Resolves icons, fills defaults, and writes the single-file viewer |
| `scripts/icons.py` | Searches the bundled icons (`icons.py search lambda`) |
| `assets/` | The viewer, the icon map and the icons, and the default layers |

## Maintaining the icons

`tools/vendor_icons.py` downloads the icon packs again and rebuilds the index. Add a brand with `python3 tools/vendor_icons.py --brand <simple-icons slug> --only brands`, then `--only index`. Map a new resource type in `assets/icon-map.json`.

## Icon licenses

- AWS Architecture Icons (through the MIT-licensed `aws-icons` package), Google Cloud icons and Azure icons are published by each provider for use in architecture diagrams. See each provider's terms.
- Brand icons come from simple-icons (CC0). The brands themselves remain their owners' trademarks.
- The layout engine is elkjs (Eclipse Layout Kernel), EPL-2.0, inlined into each built page.
- Markdown is rendered with marked (MIT), inlined into each built page.
