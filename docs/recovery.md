# Recovery and local export

Use one process per state file. Stop the mirror before inspecting or changing its queue with the reconciliation commands. Keep the state directory private. It contains full records for pending items and a bounded history of delivered identifiers.

## Upgrade from the single-file snapshot

1. Stop the old mirror and back up `state.json`. Check that your source DID and X account match the old deployment. Older files lack a destination identity. The first upgraded start records the configured DID and app name. Keep authentication for that app pointed at the intended X account.
2. Give the process write permission on the **directory** containing the snapshot. For Docker Compose copy the old file to `./data/state.json` before starting and make the directory writable by the image's `node` user. The default Compose file mounts `./data` at `/app/data`. A bind mount of a single file prevents atomic replacement.
3. Use a different state file for each source and destination. An invalid or incompatible snapshot stops startup. Do not delete it to clear an error. Recover the last sound snapshot, check recent deliveries on the destination, then resume.
4. Check the logs and the `pending` counts on `/healthz`. Readiness measures stream freshness. It cannot establish that a destination accepted a post.

Upgrading preserves the known delivery history. It cannot reconstruct a post already omitted from an older snapshot. Compare the source and destination before any manual backfill. Downgrading while work is pending can discard it.

## What happens at restart

Each supported create event, its source record and the cursor are saved in a single snapshot before publication. Writes are serialized to a temporary file, flushed and renamed. An I/O failure halts the worker. Reconnection requests the exact saved timestamp. The [Jetstream `/subscribe` service](https://github.com/bluesky-social/jetstream-legacy/blob/8a65de4eda28bed1cafcbcf25b0cd46ac6f2148b/pkg/consumer/persist.go#L159-L183) includes the cursor in replay. The mirror skips delivered URIs at that timestamp and accepts unseen records with the same timestamp. Custom endpoints must also support inclusive microsecond cursors. Events outside the server's retention period may need manual recovery.

| State | Recovery |
| --- | --- |
| `queued` | Ready to prepare. A self-reply waits for a real parent ID. Check the reply and repost filters if queued work remains. |
| `failed` | Preparation failed or X explicitly rejected the request. After bounded retries the record remains for a new attempt at process restart. |
| `sending` | Saved immediately before the destination call. If interrupted, public sends become uncertain. Local outbox files are safe to rewrite by URI. |
| `uncertain` | A timeout, connection loss, malformed result, missing ID or interrupted public send may already have created a post. Inspect X before deciding. |

The source queue stops accepting work at 1,000 unresolved records to bound snapshot size. Fix the underlying issue and drain or reconcile the queue promptly. Avoid leaving the mirror offline past the stream provider's replay window. Existing remote posts are never automatically edited or deleted. If the mirror sees a deletion before sending starts it drops that unsent create. A source edit does not update a queued create.

## Reconcile a stopped X mirror

Use the same configuration and state file. The following commands read or update local state only.

```bash
npm run reconcile -- list
```

Look up the pending URI on the source and match it to your X timeline. If delivery was confirmed, record the real numeric X ID. This also works for a missing parent shown under `waitingFor`. If you cannot confirm the outcome, leave it uncertain.

```bash
npm run reconcile -- sent 'at://did:plc:example/app.bsky.feed.post/example' 123456789
```

Only after verifying there was **no post**, mark an uncertain item for retry. Restart the mirror when it is safe to resume posting. An incorrect retry decision can duplicate a post.

```bash
npm run reconcile -- retry 'at://did:plc:example/app.bsky.feed.post/example'
```

## Export to a directory

```bash
BSKY_DID=did:plc:YOUR_DID DESTINATION=outbox OUTBOX_DIR=./outbox npm start
```

The local destination writes one UTF-8 JSON file per source URI with `uri`, `parentId` and the original `record`. Its name is the lowercase SHA-256 of the URI followed by `.json`. A self-reply's parent ID is the parent filename without its extension. Reposts preserve the subject URI. Media remain source references. No X credentials, additional media requests or external publishing calls are needed. The Jetstream connection is live.

Treat the filename as an idempotency key when consuming files. Replaying the same event can replace a file. Keep a separate consumption ledger if a downstream action is irreversible. The outbox is a local destination, never an automatic queue for X.
