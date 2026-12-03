# Boundaries

When a model has boundaries, the Architecture view lays services out grouped by them, and the boundaries toggle shows or hides the boxes around them, marking the places where trust or ownership changes. It answers four questions:
- What can the internet reach?
- What's private?
- What runs at a third party?
- How is each crossing protected?

## Finding them

| Boundary | Evidence |
|---|---|
| Public internet | Clients (browsers, mobile apps, CLIs), outside senders (email, webhooks from other companies), and anyone a public endpoint lets in |
| Cloud account / project / subscription | The provider block, backend config, `account_id` / `project` / `subscription_id`, separate state per account |
| Region | Provider `region`, multi-region resources |
| Network | VPCs / VNets and subnets (public vs. private: route to an internet gateway or NAT), security groups, Kubernetes clusters and namespaces |
| Trust zone without a network | Serverless setups often have no VPC. Group by reachability instead: **public edge** (CDN, API gateway, function URLs with auth `NONE`, public buckets), **private, reachable only through the edge** (function URL with `AWS_IAM` behind CloudFront OAC, internal load balancers), and **internal only** (workers, queues, buses, private buckets) |
| Third parties | Every `external` node not run by the cloud provider: SaaS APIs, hosted databases, model providers outside the account |
| On-premises | VPN, Direct Connect, hybrid connectors |

Put each top-level node in its innermost boundary. Managed cloud services the account calls (SES, Bedrock, S3) go inside the account. A database hosted elsewhere (Neo4j Aura, MongoDB Atlas, Supabase) goes in third parties, even when the code treats it as its own.

## Protecting crossings
For each edge whose two ends are in different boundaries, record `auth`, what actually protects the crossing:
- **IAM or SigV4:** the role policy plus resource policy, or CloudFront origin access control.
- **User tokens:** a JWT or session cookie checked by the API.
- **Keys:** an API key or secret key sent to a third party, or a webhook signature.
- **Presigned URLs**, which limit what the browser can read or write.
- **mTLS or private networking:** VPC endpoints, PrivateLink.
- **Network filtering:** WAF rules and rate limits, IP allow lists.
- **Nothing:** write `"none (public)"` when the crossing really is open. It's a finding worth showing.

Cite the line that sets it up (the policy, the middleware, the header). `validate.py` warns about crossings with no `auth`.
