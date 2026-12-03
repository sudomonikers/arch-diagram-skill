---
name: arch-diagram
description: Generate an interactive architecture diagram of a repository from its infrastructure code and source, with the official AWS, Google Cloud and Azure icons and brand icons for third-party services. There are four views (architecture, data, events, and the repo's own docs, linked both ways with the diagram) and a boundaries toggle. The architecture is one diagram. The data view shows each datastore's models (tables, graph labels, documents, items, objects, events) as an entity-relationship diagram. The events view is a catalog of every event between its publishers and consumers. A boundaries toggle on the architecture nests services in trust zones (internet, cloud account, private network, third parties) and shows how each crossing is protected. Selecting a technical layer (UI, API, data, analytics...) or a business domain highlights its services and animates the flow along their arrows, and a chosen feature traces step by step, with the code behind each step. Use when someone asks for an architecture diagram, a system map, a picture of how a repo's services fit together, how a feature flows through the system, or wants to add a feature to or refresh an existing architecture-diagram/ in the repo.
---

# Architecture diagram

You read the repository and write a model of its architecture, `architecture.json`. The bundled scripts check that model and turn it into one self-contained, interactive HTML file. You do the understanding; the scripts do the drawing. Never hand-write HTML for the diagram.

Output goes in `architecture-diagram/` at the root of the target repo, unless the user names another place:

```
architecture-diagram/
  architecture.json   the model: nodes, edges, layers, domains, features (commit this)
  architecture.html   the viewer, built from the model (opens offline)
  scan.json           the raw inventory from scan.py (a working file)
```

`SKILL_DIR` below is the directory holding this file. The scripts need only Python 3.8+.

## Pick the job

- **Generate**: no `architecture-diagram/architecture.json` yet, or the user asks for a new one. Run every step below.
- **Add a feature**: a model exists and the user names a feature. Read the model, do step 6 for that feature (adding any nodes and edges it needs), then step 8.
- **Refresh**: a model exists and the user wants it brought up to date. First run `python3 SKILL_DIR/scripts/relink.py <model> --repo <repo>`: it moves evidence line numbers to follow code that moved, and lists evidence whose code is gone. Re-trace whatever it lists as gone. Then run steps 1 to 4 again, compare with the model, keep every id that still exists so features stay valid, re-trace the features whose evidence changed, then step 8. Tell the user what was added, removed and changed.

## Steps

### 1. Scan
```
python3 SKILL_DIR/scripts/scan.py <repo> -o <repo>/architecture-diagram/scan.json
```
Read the summary it prints. Its outbound URL list includes plain links (social profiles, docs, licenses) next to real APIs; keep only hosts the code actually calls. Treat code under import or seed tooling as offline scripts, not runtime services. Then read the infrastructure files themselves (Terraform, CloudFormation/SAM, CDK, Pulumi, serverless.yml, Kubernetes, Helm, docker-compose); the scan only lists what's in them, it doesn't connect anything. Skim the docs the scan lists, because they often name the domains and describe the flows.

### 2. Find the nodes
Follow `references/discovery.md`. A node is anything a person would draw as a box: a deployed service, a datastore, a queue or bus, a CDN, an external API the code calls. Sources, in order:
1. Infrastructure-as-code resources whose role in the scan is `node` or `group`.
2. Services the code uses that the IaC doesn't create: database drivers, cloud SDK clients, third-party API URLs, env vars like `*_URL` or `*_URI`. Mark these `"external": true` when they're hosted outside the repo's infrastructure.
3. The clients: each UI app, mobile app, CLI, or the browser that calls the API.

Fold supporting resources into the node they configure (`references/collapsing.md`). Aim for 8 to 40 top-level nodes. More than that is a sign that something should fold or group.

### 3. Find the components
Inside each deployable that serves several domains, such as an API or a job worker, add its code modules as child nodes (`"parent": "<deployable id>"`). Without them the domain view can't tell domains apart. See "Components" in `references/partitioning.md`.

### 4. Find the edges
An edge is one node calling, publishing to, or reading/writing another. Take them from IAM permissions, event rules and targets, triggers, CDN origins, env vars that point at another resource, and the calls in the code. Connect a component to what it uses (not its parent), so each domain lights up its own path. Each edge gets a `mode`: `sync` (request/response), `async` (event, message, queue, fire-and-forget invoke), or `data` (reads or writes a datastore). Each edge needs evidence.

### 5. Partition: layers and domains
Give every node a technical `layer` and its business `domains` (`references/partitioning.md`). Use the default layers and keep only the ones that have nodes. Add a custom layer if the user asks for one or the repo clearly has one.

For domains, propose a list taken from the repo (module folders, docs, route prefixes, event sources) in one short message, and use the user's answer. If they already told you to go ahead without questions, use your proposal and say so at the end. Mark a node `["shared"]` when several domains depend on it.

### 5b. Data models
For each datastore (and each bus or queue whose events matter), list what it holds as `models`, with `relations` between them and `usedBy` for the components that read and write them. Follow `references/data-models.md`. It covers SQL, DynamoDB, document, graph, object, cache and event stores the same way. If the repo is large, start with the models the traced features touch, and tell the user which stores are left.

### 5c. Boundaries
Group the top-level nodes into `boundaries` (where trust or ownership changes), and give every edge that crosses one an `auth` (and `protocol` where useful). Follow `references/boundaries.md`.

### 5d. Docs
If the repo has written docs (a docs folder, ADRs, module READMEs), list them in `docs` and link them from the domains, nodes, features and models they describe. Follow `references/docs.md`. The page reads them from the repo at build time, so they're never copied into the model.

### 6. Trace features
Follow `references/feature-tracing.md`. Cover the whole app: list every user-facing flow from the route groups, UI pages, jobs, schedules and event consumers, and trace each one (a large app has dozens). If that's more than you can trace in one go, trace the main paths first (a plain read, a write, something async, each external integration, sign-in), tell the user the list that's left, and continue in later turns. `validate.py` reports the connections and components no feature exercises; use that list to find what's missing. Trace each one from its trigger to its last side effect. Every step names `from` and `to` nodes that an edge connects, says what happens in plain words, lists the data `models` it touches, and cites `file:line` with a `match`: a short, distinctive piece of the cited line, so moved code can be followed. Read the code for each step; never guess a step from names alone.

### 7. Write the model
Write `architecture-diagram/architecture.json` following `references/schema.md`. Fill in `source.url` (the git remote as an https URL) and `source.ref` when there is a remote, so that evidence links open the code.

### 8. Validate and build
```
python3 SKILL_DIR/scripts/validate.py <repo>/architecture-diagram/architecture.json --repo <repo>
python3 SKILL_DIR/scripts/build.py   <repo>/architecture-diagram/architecture.json --repo <repo>
```
Fix every error and rebuild. Read the warnings: fix evidence that points at missing lines, and set `icon` for nodes that fell back to a generic shape when a real icon exists (`python3 SKILL_DIR/scripts/icons.py search <words>`).

### 9. Look at it
If you can drive a browser (Playwright, Chrome), open `architecture.html`. Take a screenshot of the whole diagram, one layer (`#sel=layer:data`), one domain (`#sel=domain:<id>`) and one feature (`#sel=feature:<id>&step=0`), one model (`#view=data&sel=model:<id>`), and the boundaries (`#view=arch&b=1&sel=boundary:<id>`). Fix a crowded or lopsided picture by changing the model: fold more, merge look-alike nodes, or move a node to the layer it belongs in (the left-to-right order follows the layers list). If no browser is available, skip this step and say so.

### 10. Report
Give the path to `architecture.html` and the counts, and list:
- anything you inferred rather than read
- services you couldn't confirm
- features worth tracing next

Keep it short.

## Rules
- **Only draw what the repo shows.** Every node, edge and step comes from code, config or docs in the repo, with evidence. When something is inferred (from an env var name, say), write that in its `description`.
- **Read only.** Don't run Terraform, cloud CLIs, package installs or the app. Never open secret values: `.env` files, `*.tfvars` with secrets, Terraform state, credentials. The scan reads only variable names.
- **Labels are for people.** Name nodes for what they do ("Website CDN", "Jobs worker", "Profile graph"), and put the resource address in `resources`.
- **Ids are stable.** Use short kebab-case ids taken from the resource or module name, so that refreshes produce small diffs and links (`#sel=node:api`) keep working.
- **The model is the source of truth.** To change the diagram, edit `architecture.json` and rebuild. Never edit `architecture.html`.
