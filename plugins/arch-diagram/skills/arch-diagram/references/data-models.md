# Data models

Each datastore node can list what it holds as `models`, with `relations` between them (format in `schema.md`). In the viewer, the Data view shows stored models as an entity-relationship diagram per store. Models of kind `event` go to the Events view instead, which shows each event between the services that publish it and the ones that consume it.

## Where models come from

Prefer the schema the store actually enforces. Then use the code that reads and writes it, then docs. Docs describe intent; check them against the code.

| Store | Read | Becomes |
|---|---|---|
| SQL (Postgres, MySQL, SQLite...) | Migrations (`migrations/*.sql`, Flyway, Liquibase, Alembic, Rails `db/schema.rb`, Django `models.py`, Prisma `schema.prisma`, Drizzle/TypeORM/Sequelize/SQLAlchemy models, sqlx/diesel schema) | `kind: table` (or `view`). `PRIMARY KEY` → `primary`, `REFERENCES` / `@relation` / `ForeignKey` → a `foreign` field plus a `foreign-key` relation, `UNIQUE` → `unique`, `CREATE INDEX` → `index` |
| DynamoDB | `aws_dynamodb_table` / `AWS::DynamoDB::Table` (`hash_key`, `range_key`, GSIs), plus the entity layer (ElectroDB, dynamoose, OneTable, or the key builders in code such as `PK = "USER#" + id`) | One model per entity type, `kind: item`, `group` = the table name. Partition and sort key patterns become `partition` / `sort` fields, with the pattern in `note` (`USER#<id>`). Entities that share a partition get a `reference` relation |
| MongoDB / document stores | Mongoose `Schema`, Prisma (mongodb), ODM classes, validators | `kind: collection`. `ref:` / `ObjectId` fields → `reference` relations; subdocuments → `embedded` relations to a `document` model |
| Graph (Neo4j, Neptune, Memgraph) | `CREATE CONSTRAINT` / index statements, seed and migration `.cypher` files, the labels in `MERGE` / `CREATE` / `MATCH` in code, data-model docs | `kind: node` per label. Relationship types → `relationship` relations, with their properties in `fields` and what they mean in `description`. A node with no relationships that the code joins to another by a property value (`MATCH (p:Person {phone: $phone})`) gets a `reference` relation naming that property, so it doesn't look unconnected |
| Object storage (S3, GCS, Blob) | Key builders in code (`format!("evidence/{person}/{id}")`), bucket notification prefixes, lifecycle rules | `kind: object` per key prefix, with the pattern in a `partition` field |
| Caches (Redis, Memcached) | Key builders (`session:{id}`), TTLs | `kind: key` with the pattern and TTL |
| Search indexes | Index mappings, `createIndex` calls | `kind: index` |
| Queues, topics, event buses | Event names and payloads at the publish call, event rules, schema registries | `kind: event` on the bus or queue node. Payload fields as `fields`; a `reference` relation to the model the event names (`SkillFilled` → `Skill`); publishers in `usedBy` with `write` and consumers with `read`. An event nothing consumes is worth showing |

## usedBy
For each model, find the code that reads or writes it, and attribute it to the most specific node: the component (`api.billing`), not the deployable.
- **SQL:** queries naming the table, ORM model usage, repository classes.
- **Graph:** labels in Cypher strings.
- **DynamoDB:** key prefixes in queries.
- **Objects:** the key builders.
- **Events:** publish calls (`write`) and consumers (`read`).

`access` is `write` when the code creates, updates or deletes it, `read` when it only reads, and `readwrite` when it does both. Cite one representative line per node.

`scan.py` lists schema files and, per file, the graph labels and SQL tables its queries mention. Use that list to find usages faster, then confirm in the code.

## Keeping it readable
- **List the keys and the fields that explain the model,** not every column (about 12 at most). Generated columns, audit timestamps and internal flags can go.
- **Use `group` for the store's own structure:** a schema, a subgraph, a service's tables, a DynamoDB table. The ER view filters by it, which matters past about 20 models.
- **Connect a feature to the data it touches** by naming the models in its steps (`"models": [...]`). The step panel then lists them.
