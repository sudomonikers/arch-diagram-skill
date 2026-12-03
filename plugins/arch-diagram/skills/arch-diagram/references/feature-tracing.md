# Tracing a feature

A feature is something a person or a schedule does that the system responds to: "Sign in with a phone code", "Import a resume", "Nightly report". Each one is drawn as numbered steps over the diagram.

## Choosing features
Aim to cover the whole app, not a sample. Build the list from:
- **Route groups.** Each group of routes that serves one task (start an upload, read it, confirm it) is one feature, not one per route.
- **UI pages and their main actions.**
- **Jobs, schedules and event consumers**, each traced from what triggers it.
- **Inbound messages:** webhooks, email, queues.
- **Anything the docs describe as a flow.**

Plain reads that only load a page can share one feature per domain ("Browse skills"). When the list is long, trace the main paths first (the everyday read and write, each async path, each external integration, sign-in) and say which are left.

**Check coverage.** `validate.py` lists the connections and components no feature step uses. Each one is either a missing feature or an unused piece of the system; both are worth knowing.

Put each feature under the domain it serves.

## Tracing
1. **Start at the trigger.** That's a UI action (find the page and its API call), a webhook, a schedule, or an inbound message (email, queue).
2. **Follow the code, not the names.** Open the route handler and follow it until it returns. List each call that crosses a node boundary: a database query, an SDK call, a publish, an HTTP request. Calls inside one node aren't steps unless they're the point (validation that decides the outcome can be a `from` = `to` step).
3. **Follow what happens after the response.** For each event or message published, find the rule or subscription that routes it, then the consumer's handler, and keep going.
4. **Write each step:**
   - `action`: a few words a newcomer understands ("Publishes ResumeUploaded").
   - `detail`: one or two sentences on what and why, including a notable condition or failure path.
   - `mode`: `sync` while the caller waits, `async` for events, queues and fire-and-forget invokes, `data` for reads and writes.
   - `evidence`: the line that makes the call (`file` + `line` + `match`, a short distinctive piece of that line). For a hop through infrastructure (rule → worker), cite the IaC line.
5. **Add missing edges.** Each step needs an edge between its two nodes. If the trace finds a call that isn't an edge yet, add the edge with the same evidence. It was missing from the diagram.
6. **Point responses back.** When a step's result matters to the story ("returns the signed URL, the browser uploads straight to S3"), add the response as its own step pointing back.
7. **Keep it to 4 to 14 steps.** Merge repetitive hops (three queries to the same database become one step), and note retries and failure handling in `notes`.

## Quality bar
- Every step has evidence, and every evidence line exists. `validate.py --repo` checks files and line counts.
- No step is guessed from a name. When the trail goes cold (dynamic dispatch, a config-driven router), say so in `notes` rather than inventing the next hop.
- Someone who reads only the step list should understand the feature.
