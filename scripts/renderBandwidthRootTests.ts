import assert from 'node:assert';
import { DatabaseSync } from 'node:sqlite';
import {
  buildSnapshotChunks, changedChunkIndexes, chunkHash, sortRowsStable,
} from '../server/tursoDurableStore.ts';
import {
  bandwidthSummary, recordBandwidth, recordTursoOutbound,
  outboundByTableSinceBoot, thaiDateKey,
} from '../server/bandwidthStats.ts';

// student_seen_questions at real scale: 9,072 rows mirrored in full on
// every debounced write was the main Render service-initiated egress.
const seen = Array.from({ length: 9072 }, (_, i) => ({
  owner_user_id: i % 2 ? 'uid-mali' : 'uid-mung',
  question_id: `q-${String(i).padStart(5, '0')}`,
  seen_count: 1 + (i % 5),
  last_seen_at: '2027-01-02T01:00:00.000Z',
}));
const pk = ['owner_user_id', 'question_id'];
const chunks1 = buildSnapshotChunks(sortRowsStable(seen, pk));
const fullBytes = chunks1.reduce((a, c) => a + Buffer.byteLength(c), 0);
const hashes1 = chunks1.map(chunkHash);

// One exam set touches 20 seen rows scattered across the table.
const seen2 = seen.map((r, i) => (i % 453 === 0
  ? { ...r, seen_count: r.seen_count + 1, last_seen_at: '2027-01-02T02:00:00.000Z' }
  : r));
const chunks2 = buildSnapshotChunks(sortRowsStable(seen2, pk));
const changed = changedChunkIndexes(hashes1, chunks2);
const diffBytes = changed.reduce((a, i) => a + Buffer.byteLength(chunks2[i]), 0);
console.log(`seen full=${fullBytes}B chunks=${chunks1.length} changed=${changed.length} diff=${diffBytes}B`);
assert.ok(fullBytes > 700_000, 'full snapshot is the old multi-hundred-KB send');
assert.ok(diffBytes < fullBytes / 5, `diff send ${diffBytes} must be <20% of full ${fullBytes}`);

// No net change -> nothing sent (boot-time explanation backup re-write).
assert.deepEqual(changedChunkIndexes(hashes1, chunks1), []);

// Latest-first ordering used to shift every chunk; stable PK order must
// keep an appended activity row in the last chunk only.
const activity = Array.from({ length: 1852 }, (_, i) => ({
  id: `evt-${String(i).padStart(6, '0')}`, user_id: 'uid-mali',
  title: 'heartbeat', detail: 'x'.repeat(80), created_at: '2027-01-02T01:00:00Z',
}));
const a1 = buildSnapshotChunks(sortRowsStable(activity, ['id']));
const a2 = buildSnapshotChunks(sortRowsStable(
  [...activity, { id: 'evt-001852', user_id: 'uid-mali', title: 'heartbeat', detail: 'x'.repeat(80), created_at: '2027-01-02T02:00:00Z' }],
  ['id'],
));
const aChanged = changedChunkIndexes(a1.map(chunkHash), a2);
console.log(`activity chunks=${a1.length} changedOnAppend=${aChanged.length}`);
assert.ok(aChanged.length <= 2, 'append dirties only tail chunk(s)');

// Outbound counters land in the daily summary by class.
const db = new DatabaseSync(':memory:');
const today = thaiDateKey();
recordBandwidth('turso_mirror', 0, diffBytes, today);
recordBandwidth('turso_qc_override', 0, 12_000, today);
recordBandwidth('turso_other', 0, 3_000, today);
recordTursoOutbound('turso_mirror', diffBytes, 'student_seen_questions');
const s = bandwidthSummary(db);
assert.equal(s.today.tursoMirrorBytes, diffBytes);
assert.equal(s.today.tursoQcBytes, 12_000);
assert.equal(s.today.tursoOtherBytes, 3_000);
assert.ok(s.today.totalBytes >= diffBytes + 15_000);
assert.equal(outboundByTableSinceBoot()[0].table, 'student_seen_questions');
console.log('renderBandwidthRootTests: PASS');

// Per-row mirror (seen/activity/audit/...): only mutated rows are sent.
{
  const changedRows = seen2.filter((r, i) => JSON.stringify(r) !== JSON.stringify(seen[i]));
  const perRowBytes = changedRows.reduce((a, r) => a + Buffer.byteLength(JSON.stringify(r)), 0);
  console.log(`seen perRow changed=${changedRows.length} bytes=${perRowBytes}`);
  assert.ok(perRowBytes < fullBytes / 100, 'per-row send is <1% of full snapshot');
}
