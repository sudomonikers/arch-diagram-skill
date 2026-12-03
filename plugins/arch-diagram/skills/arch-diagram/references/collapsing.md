# Keeping the diagram readable

The diagram shows parts of the system, not every resource. `assets/icon-map.json` gives each known resource type a `role`:

| Role | Meaning | Examples |
|---|---|---|
| `node` | Draw it | Lambda, S3 bucket, queue, CDN, database |
| `fold` | Attach it to the node it configures: put its address in that node's `resources`, and a fact worth knowing in `details` | IAM roles and policies, DNS records, certificates, bucket policies, log groups, event rules, Lambda permissions, function URLs |
| `group` | A network boundary. Mention it in `details` of the nodes inside, or in the summary. The viewer has no network boxes | VPC, subnet, namespace |
| `hide` | Plumbing with nothing to say | security group rules, route tables, `random_*`, `null_resource` |

To find the parent of a folded resource, follow its reference (`role = aws_iam_role.api.arn`, `bucket = aws_s3_bucket.mail.id`, `function_name = ...`). A folded resource can turn a fact into an edge. For example, a policy that lets the API invoke the jobs function becomes the edge api → jobs, and the policy goes in the API's `resources`.

## When the picture is crowded
- **Repeated resources.** For example, 3 CDN distributions in front of 3 site buckets: keep each pair when the sites are different products, and merge into one node ("Static sites", with every address in `resources`) when they're copies of one thing.
- **Components.** 6 to 16 per parent read well. Above that, group modules by domain (one component per domain) instead of per folder.
- **Edges.** When every component talks to the same database, that's expected. Keep the edges, because highlighting a domain needs them, and they fade until something is selected.
- **Supporting services** such as budgets, alarms and log sinks go in the `observability` layer. Leave them out entirely if they connect to nothing and the user only wants the runtime view.

## Labels
- Node: the job it does in this system ("Inbound mail store", not "aws_s3_bucket.mail").
- Component: the module name as the code says it (`social`, `credits`), so developers recognize it.
- Edge: a verb phrase ("publishes events", "reads and writes graph", "sends one-time codes").
