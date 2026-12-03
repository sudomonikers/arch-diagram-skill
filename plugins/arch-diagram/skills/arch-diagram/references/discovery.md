# Finding nodes and edges

## Where infrastructure lives

| Stack | Files | What to read |
|---|---|---|
| Terraform / OpenTofu | `*.tf` | `resource` blocks. `module` blocks: follow local `source` paths, and for registry modules use the module name and inputs. `environment.variables` on functions name what they talk to |
| CloudFormation / SAM | `template.y(a)ml`, `*.template`, any YAML with `AWSTemplateFormatVersion` | `Resources:` with `Type: AWS::...`. In SAM, `Events:` on a function are its triggers |
| CDK | `lib/*.ts`, `*_stack.py`, `cdk.json` | `new s3.Bucket(this, 'Id')` and similar constructs. `grant*` calls (`table.grantReadWriteData(fn)`) are edges |
| Pulumi | `index.ts`, `__main__.py`, `Pulumi.yaml` | `new aws.lambda.Function("name", ...)` |
| Serverless Framework | `serverless.yml` | `functions:` with their `events:`, and `resources:` (plain CloudFormation) |
| Kubernetes / Helm | manifests, `charts/*/templates`, `values.yaml` | Deployments, StatefulSets, CronJobs, Ingresses. Container `image:` says what runs; `env:` says what it talks to |
| docker-compose | `docker-compose*.yml`, `compose*.yml` | Each service is a node; `depends_on`, `links` and env vars are edges. Images like `postgres` or `redis` get brand icons |
| PaaS | `vercel.json`, `netlify.toml`, `fly.toml`, `render.yaml`, `app.yaml`, `Procfile`, `railway.json` | Each app or process type is a node |
| CI/CD | `.github/workflows`, etc. | Deploy targets confirm what runs where. Draw CI only when the user wants a delivery view |

When there is no IaC at all, the services come from the deploy config, the compose file, the Dockerfiles and the code.

## Services the IaC doesn't show

These are usually the most important nodes to get right. Look at:
- **Dependency manifests** (`Cargo.toml`, `package.json`, `requirements.txt`, `pyproject.toml`, `go.mod`, `pom.xml`). The scan matches known drivers and SDKs: `neo4rs` → Neo4j, `@aws-sdk/client-s3` → S3, `stripe` → Stripe.
- **SDK client construction** (`aws_sdk_bedrockruntime::Client`, `boto3.client("sqs")`, `new SQSClient()`). This tells you which components actually use the service.
- **Outbound URLs** (`https://api.stripe.com`, `https://id.who.int`). A hard-coded API host is an external integration.
- **Env var names** (`NEO4J_URI`, `REDIS_URL`, `STRIPE_SECRET_KEY`). Only the names; never read the values. A `*_URI`/`*_URL`/`*_HOST` names something the code connects to.
- **Managed services with no resource**, such as Bedrock models, a hosted database (Neo4j Aura, Supabase, PlanetScale) or SaaS APIs. Draw them as `"external": true` with a brand or provider icon.

## The clients
Each frontend app is a node in the `client` layer, usually two related nodes: the app itself (kind `component` or a framework package, icon `brand/react` and so on) and its hosting (an S3 bucket behind a CDN, Vercel, Static Web Apps). If the hosting is only a bucket, use one node for the app labeled with the app's name, with the bucket in `resources`. Find what each app calls through its API base URL config (`VITE_API_URL`, `NEXT_PUBLIC_API`), its fetch wrapper, or its generated client.

## Where edges come from

| Evidence | Edge |
|---|---|
| IAM policy allows `lambda:InvokeFunction` on B; policy on A's role allows `ses:SendEmail` | A → B, A → SES |
| Event rule plus target (EventBridge, Pub/Sub subscription, Event Grid subscription) | bus → target (async) |
| Lambda event source mapping, SQS trigger, S3 notification, SNS subscription | source → function (async) |
| CDN origins and behaviors (`/api/*` → function URL) | CDN → origin (sync) |
| DNS records aliasing a CDN or load balancer | DNS → CDN (sync, usually worth one edge per zone) |
| Function or container env var holding another resource's name, ARN or URL | function → resource |
| SES receipt rule actions (S3, SNS, Lambda) | SES → bucket/topic/function (async) |
| Code: a client call (`put_events`, `send_message`, `invoke`, `query`, `fetch`) | component → service. Find the call site and cite it |
| Frontend: API calls | app → API, or app → the CDN that fronts the API |

Draw an edge once even when many routes use it. Give it the label of the most common action and list the other calls in its `description`.
