# Review new and retained classrooms

A teacher preparing for a new term and someone cycling a single active slot
can produce the same pattern. Use this report to decide where to investigate
growth. No count establishes abuse or authorizes a change to access.

## Run privately

Use [the read-only query](../../scripts/classroom-creation-review.sql) on
demand in a fresh, dedicated operator session with an approved target and
full visibility. Test on a verified disposable database. Any live run needs
separate approval. Do not expose the query through an app route or grant new
permissions. It scans classroom and operation records, without reading answers,
rosters, names, account roles or file contents. It takes no action on accounts.

Require exactly one report and successful rollback. Row security that would
filter results causes an error. On denial, timeout, a missing relation or
incomplete output, close the session and mark coverage unknown. Keep the
five-second statement and one-second lock limits. Never substitute zero.
Keep only the necessary private aggregate. Even counts can identify a small
cohort when combined with a roster.

## Read the counts

- **New work.** The window includes the current partial Toronto day and the
  previous 29 calendar days. Include the start and exclude the statement time.
  Count stored ordinary creation operations and completed blueprint
  instantiations by original creator. Replaying the same successful request
  reuses its receipt. A second successful operation counts separately.
  Failed attempts, joins, blueprint imports and captures do not count.
- **Concentration.** Compare creators, creators with at least two operations,
  and the largest count by one creator. Check how many repeat creators have
  a result still archived under their ownership. For example, four new rooms
  from four creators yield zero repeat creators. Four from one creator yield
  one, even if three of the rooms now sit in the archive.
- **Coverage.** Count results now held by a different owner separately from
  missing links. Unknown completion times cover all completed, undated
  instantiations and cannot be assigned to the window. A deleted account can
  remove history. Compare recently created retained rooms with no matching
  window receipt. Legacy creation paths, purges and timing at the cutoff
  can explain gaps. Compaction can clear an ordinary creation link even when
  a stored archive still exists. Operations and rooms have different units.
  Do not add them or infer completeness from matching totals.
- **Retained work.** Inventory counts each current room once by current owner,
  regardless of age or creation method. Archived rooms include stored
  (cold) archives. The stored count is a subset. A tombstone records
  compaction rather than the original creation, so only relational rooms
  contribute to recent inventory counts. If both representations exist,
  the report excludes the room from inventory and reports a conflict.
  Related receipts count as unlinked. Investigate before relying on totals.
  See [archive states](classroom-lifecycle-archives.md#lifecycle-states).
  Check the number of owners retaining several rooms with zero or one unarchived. This includes fully archived
  portfolios. Unarchived rooms can still have separate billing restrictions.
  The largest owner and largest creator could be different people.
- **Restores.** Ordinary restore clears the archive timestamp. There is no
  complete history of those transitions in these tables. A restore can consume
  capacity without creating a new room. The report returns null for restores.

Compare with an equally timed prior reading from the same project. Overlapping
windows count some of the same operations. Check term changes, approved grants
and retained file and revision bytes before proposing any intervention.
The report cannot determine educator eligibility, plan, active quota or actual
cost. Preserve existing access, submissions and recovery. Follow the
[classroom policy](classroom-access-and-entitlements-roadmap.md) for grants.

## Check the contract

Run `node scripts/check-classroom-creation-review.mjs` to emit seven read-only
SQL cases. Run the output with error stop enabled against a disposable local
Pika schema. Expect seven single-row results of 1. Fixtures use synthetic
values with the database's actual column types. Run the unchanged report
separately to verify permissions and actual operation history.
