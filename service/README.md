# the reviewer graph service

optional. the extension does everything else without it, and a build that was not given a
`WXT_SERVICE_ORIGIN` cannot reach one at all.

## running it

```
  internet ──► :80 / :443 caddy ──► verdict-service:8000
                  │                   │  (no port published of its own)
                  │                   ├── verdict-data     /data     sqlite
                  │                   └── verdict-backups  /backups  newest 7
                  │
                  └── lets through only:
                        /v1/reputation/lookup
                        /v1/graph/contribute
```

bring it up with:

```
VERDICT_API_HOST=api.example.org docker compose -f service/deploy/docker-compose.yml up -d
```

`VERDICT_API_HOST` is the name caddy answers on and fetches a certificate for. there is no default,
and compose refuses to start without it. it publishes 80 and 443, and `VERDICT_HTTP_PORT` and
`VERDICT_HTTPS_PORT` move those on a machine where something else already has them. certificates
need the outside world to reach caddy on 80 or 443 either way.

`service/deploy/docker-compose.yml` runs the reviewer graph service behind the caddy config in
`service/deploy/Caddyfile`, and `service/tests/test_deploy_config.py` checks that config on
every run. both containers have a read only root filesystem, no capabilities beyond the one caddy
needs to bind its ports, and images pinned by digest.

## limits on what comes in

limits apply at both layers:

| layer | limit |
|---|---|
| caddy | refuses bodies over 2 mib, drops connections that trickle headers or bodies |
| service | enforces the same 2 mib body limit itself, in case it ever runs without the proxy |
| service | starts at most `VERDICT_REQUESTS_PER_SECOND` requests a second, and holds at most `VERDICT_MAX_CONCURRENT_REQUESTS` at once |
| graph | keeps at most `VERDICT_MAX_RETAINED_EDGES` edges, 2,000,000 by default |

past the edge cap, `/v1/graph/contribute` answers 503 with a `Retry-After` header. the
extension treats that as "try later", and `verdict_contributions_refused_total` counts the
refusals. expired edges are pruned after every recompute, including one that failed. the limits
both sides rely on are pinned in `tests/contract/serviceLimits.json`, and each test suite checks
its own constants against that file.

the rate ceiling is the whole service's, not one client's, and that is on purpose. the caddyfile
strips the client address before anything reaches the application, so there is nothing in the
process that could tell one caller from another, and a limit that needed to would have to start
by writing down who was asking. a request over the ceiling is answered 429, one that arrives
with nothing free is answered 503, both carry `Retry-After`, and
`verdict_requests_shed_rate_total` and `verdict_requests_shed_concurrency_total` count them.

the extension waits as long as it was asked to before offering its queue again, up to a day.

a request that fails validation is answered with where it went wrong and never with what it said,
so an error log somewhere cannot end up holding somebody's hashes.

## backups

```
  every hour: is a backup due?
        │ yes, once a day
        ▼
  write to a temp file ──► integrity check ──► rename into place ──► keep newest 7
```

- backups go to their own `verdict-backups` volume, separate from `verdict-data`, so losing the
  database volume does not take the backups with it.
- a crash in the middle of a backup never leaves a file that looks like a good one.
- a restarting container does not take a fresh backup on every boot, so a crash loop cannot
  rotate the good ones out.
- the graph never removes flagged hashes by itself (`recompute.py`), so if the database is lost
  or corrupted, these backups are how you recover. copy them off the host too if the host itself
  is at risk.

`/v1/health` reports `degraded` when the last backup failed or the newest one is more than two
days old, and `/v1/metrics` exposes `verdict_backup_newest_timestamp_seconds` for alerting.
neither endpoint is reachable through caddy.

```
cd service/deploy
docker compose exec verdict-service python -m verdict_service.graph.backup_cli list /data/verdict.db
docker compose exec verdict-service python -m verdict_service.graph.backup_cli create /data/verdict.db
docker compose exec verdict-service python -m verdict_service.graph.backup_cli verify /data/verdict.db
```

## restoring

stop the service first. the restore refuses to run while the service holds the database. it
verifies both the backup and the copied file, and it keeps the replaced database and its wal
file next to it as `*.pre-restore-<time>` instead of deleting them.

```
docker compose stop verdict-service
docker compose run --rm --no-deps verdict-service \
  python -m verdict_service.graph.backup_cli restore /data/verdict.db --force
docker compose start verdict-service
```

on your own machine, `just backups list|verify|create|restore <database>` runs the same tool.

## permissions

the container runs as uid 10001. a volume
created by an older image that ran as root needs its ownership fixed once:

```
docker compose run --rm --user root --no-deps verdict-service chown -R 10001:10001 /data /backups
```
