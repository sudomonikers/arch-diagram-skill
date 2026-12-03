# Docs

When the repo has written docs (a `docs/` or `documentation/` folder, ADRs, design notes, module READMEs), add them to the model's `docs` list and link them from what they describe. The page then has a Docs view: a reader for the docs, where every backticked name the diagram knows (a service, a model, an event, a file) links into the diagram. Every panel lists the docs and decisions about the selected thing.

## Choosing docs
- **Include** written explanations of the system: overviews, per-module or per-domain architecture docs, data-model docs, ADRs and design decisions, how-tos about the system (adding an event, running a migration), and READMEs of deployable apps and services.
- **Leave out** generated docs (API references, changelogs), vendored docs, templates, meeting notes, and anything outside the system's design (marketing copy, legal). When a doc is compiled from parts (one big data-model file built from per-area files), include the compiled one, not the parts.
- **Kinds:**
  - `overview`: the "start here" docs.
  - `architecture`: how a module or domain works.
  - `data-model`
  - `decision`: ADRs and other decision records.
  - `guide`
  - `readme`

## Linking
Link generously but specifically; a link should lead somewhere that explains the thing.
- **Domains:** their architecture doc and the decisions that shaped them.
- **Nodes:** the doc or README about that service, and the ADRs that chose it (a decision to use a managed auth service links that auth node).
- **Features:** the doc that describes the flow, with `section` set to the heading where it's described.
- **Models:** the data-model doc, with `section` set to the heading of their subgraph, schema or table.
- **Boundaries:** security or access docs, if there are any.

Don't link a doc to something it merely mentions in passing; backticked mentions are found automatically and listed after the explicit links. `validate.py` checks that every doc file exists, and warns when a linked `section` isn't a heading in that file.
