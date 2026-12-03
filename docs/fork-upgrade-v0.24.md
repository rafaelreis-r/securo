# Upgrading the house fork from 0.20.0-metas to 0.24.0

The house fork ran the official code of 19/11/2026 plus our changes, with
the database at Alembic revision `125`. Our `125` was the category kind
migration. The official release later used `125` for the budget currency,
then added `126` through `148`. On this branch, our migration is `149`.

A database that ran our old `125` already has `categories.kind`, but it
does not have the official `125` through `148`. Alembic would read `125`
as the official one and skip the budget currency change. So such a
database goes back to `124` before `alembic upgrade head`. The new `149`
sees that the `kind` column already exists and leaves the kinds that people
set by hand as they are.

## Steps

1. Back up the whole database with `pg_dump -Fc`, and check the dump with
   `pg_restore -l`.
2. Stop the backend, worker, beat and MCP server, so that nothing writes
   during the migration.
3. Run this guarded statement. It changes the revision only for a database
   that ran our old `125`. Such a database is at `125` and has
   `categories.kind`, a column that the official chain adds only at `149`.
   It also does not have `import_logs.ofx_utc_dates`, which the official
   `126` adds.

   ```sql
   UPDATE alembic_version SET version_num = '124'
   WHERE version_num = '125'
     AND EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = current_schema()
                   AND table_name = 'categories' AND column_name = 'kind')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_schema = current_schema()
                       AND table_name = 'import_logs' AND column_name = 'ofx_utc_dates');
   ```

   The official `125` only fills `budgets.currency` from each owner's
   display currency. The column already exists, so running it on our
   database is safe. If this step is forgotten, `149` runs the same
   backfill, so the budget currency is still filled.

## Known limits

- The plan reads budgets and spending in the stored primary amounts, not in
  each viewer's currency as Budgets now does. A household that uses one
  currency sees the same numbers in both.
- A category paid back more than it cost shows negative in its spending
  block in the plan; Budgets shows zero there.

4. Start the new images. The `migrate` step runs `alembic upgrade head`,
   from `124` through `149`.
5. Check that `alembic current` says `149 (head)` and that
   `categories.kind` still has the old values.

## Going back

Restore the dump from step 1 into an empty database, then start the old
images (`0.20.0-metas.10`). The new revisions cannot be undone in place:
`downgrade` from `149` would drop the kinds.

## What people notice

- Everyone signs in again once. Sessions issued before 0.24.0 are refused.
  Access tokens keep working.
- New members join a workspace through an invitation they accept. Current
  members stay.
