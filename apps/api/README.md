# API

NestJS API. See the workspace [README](../../README.md) for setup. Routes are under `/api`; tenant table access must use `PrismaService.tenant(orgId, callback)` so `SET LOCAL app.current_org` remains transaction-scoped.
