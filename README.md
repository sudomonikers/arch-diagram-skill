# arch-diagram

A Claude Code skill that reads a repository's infrastructure and code and builds an interactive architecture diagram:

- **Official icons** from the AWS, Google Cloud and Azure architecture icon packs, plus brand icons from simple-icons for services like Neo4j and Stripe.
Four views, switched at the top, plus a boundaries toggle on the architecture:
- **Architecture.** One left-to-right diagram laid out by ELK, with edges routed around the boxes; it never rearranges.
  - **Layers and Domains tabs:** pick a technical layer (UI, API, messaging, data, analytics...) or a business domain. Its services light up, the view glides to them, and their arrows trace in, in flow order, then keep flowing.
  - **Features tab:** see below.
- **Data.** Every datastore's models in one storage-agnostic format: SQL tables, graph labels, document collections, DynamoDB items, object prefixes, cache keys, bus events. Each store is an entity-relationship diagram with key markers (PK, SK, FK, UQ, IX), labeled relations and group filters. Picking a model shows its fields, relations and the code that reads and writes it; "Show who uses it on the architecture" lights those services up with the animated flow.
- **Events.** A catalog of every event (`kind: event` models), each drawn between the services that publish it and the ones that consume it, with its payload and the model it's about. Events nothing consumes are flagged.
- **Docs.** The repo's own docs and ADRs in a reader, read from the repo at build time and never copied into the model. Backticked names the diagram knows (services, models, events, files) link into it, and every panel lists the docs and decisions about what's selected. Because the page embeds the docs, sharing the file shares them.
- **Boundaries** (a toggle on the Architecture page). The diagram is always laid out with services grouped by where trust or ownership changes, and the toggle shows or hides those boxes without moving anything: public internet, cloud account, public edge, private zones, networks, third parties. Layers, domains and features keep working on it. Picking a boundary lights up what's inside and animates every connection that crosses it. Each crossing shows how it's protected (SigV4, JWT, presigned URL, IAM policy...), and the validator flags crossings with nothing recorded.
- **Feature flows.** Pick a feature and its steps draw one after another along the real routes, each explained and linked to the line of code that makes it happen. Play, step through with the arrow keys, or share a link to one step (`#sel=feature:checkout&step=3`).

It works on any repo with Terraform, CloudFormation/SAM, CDK, Pulumi, Serverless, Kubernetes/Helm or docker-compose, and on repos with no IaC at all, working from the code and deploy config.

## Install

In Claude Code:

```
/plugin marketplace add sudomonikers/arch-diagram-skill
/plugin install arch-diagram@arch-diagram-skill
```

To update later, run `/plugin marketplace update arch-diagram-skill`.

You can also copy `plugins/arch-diagram/skills/arch-diagram` into `~/.claude/skills/` (just for you) or into a repo's `.claude/skills/` (for everyone working in that repo). The same folder, zipped, can be uploaded as a skill on claude.ai.

## Use

Ask in the repo you want drawn:

- "Make an architecture diagram of this repo"
- "Add the checkout flow to the architecture diagram"
- "Refresh the architecture diagram"
- "Add an analytics layer with the warehouse and the event archive"

The skill writes `architecture-diagram/architecture.json` (the model, worth committing) and `architecture-diagram/architecture.html` (one offline file to open, commit or attach). To change the diagram, edit the JSON or ask Claude to, then rebuild:

```
python3 <skill>/scripts/build.py architecture-diagram/architecture.json --repo .
```

It needs Python 3.8 or newer and nothing else.

## How it works

Claude does the understanding; the scripts do the drawing.

| Piece | Job |
|---|---|
| `scripts/scan.py` | Inventories IaC resources, dependency manifests, SDK clients, outbound URLs, env var names (never values), routes, event handlers, schema files, the graph labels and SQL tables each file queries, and docs |
| `references/*.md` | How Claude finds nodes and edges, folds noise, assigns layers and domains, models the data in each store, and traces features |
| `scripts/validate.py` | Checks the model: references, layers, domains, that each step follows an edge, and that every cited file and line exists |
| `scripts/build.py` | Resolves icons, fills defaults, and writes the single-file viewer |
| `scripts/icons.py` | Searches the bundled icons (`icons.py search lambda`) |
| `assets/` | Viewer, icon map (about 300 Terraform types, CloudFormation, Kubernetes, about 100 packages, container images), default layers, icons |

## Maintaining the icons

`tools/vendor_icons.py` downloads the icon packs again and rebuilds the index. Add a brand with `python3 tools/vendor_icons.py --brand <simple-icons slug> --only brands`, then `--only index`. Map a new resource type in `assets/icon-map.json`.

## Icon licenses

- AWS Architecture Icons (through the MIT-licensed `aws-icons` package), Google Cloud icons and Azure icons are published by each provider for use in architecture diagrams. See each provider's terms.
- Brand icons come from simple-icons (CC0). The brands themselves stay their owners' trademarks.
- The layout engine is elkjs (Eclipse Layout Kernel), EPL-2.0, inlined into each built page.
- Markdown is rendered with marked (MIT), inlined into each built page.
