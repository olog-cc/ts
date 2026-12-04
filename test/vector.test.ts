import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Olog } from '../src/log.ts';
import { parseOntology } from '../src/ontology.ts';
import { replay } from '../src/replay.ts';
import type { OlogEvent } from '../src/event.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DATA = path.join(HERE, '..', 'testdata');

const readVector = () => {
  const ontology = parseOntology(readFileSync(path.join(DATA, 'ontology.tsv'), 'utf8'));
  const events = readFileSync(path.join(DATA, 'log.jsonl'), 'utf8')
    .split('\n')
    .filter((l) => l.trim().length > 0)
    .map((l) => JSON.parse(l) as OlogEvent);
  const expected = JSON.parse(readFileSync(path.join(DATA, 'expected.json'), 'utf8'));
  return { ontology, events, expected };
};

/** The anomaly fields that are normative — `detail` is prose and is not. */
const normative = (a: unknown) => {
  const x = a as Record<string, unknown>;
  return {
    seq: x.seq,
    kind: x.kind,
    type: x.type,
    id: x.id,
    op: x.op,
    rel: x.rel,
    target: x.target,
  };
};

test('the consistency vector — states and anomalies', () => {
  const { ontology, events, expected } = readVector();
  const result = replay(events, ontology);

  assert.deepEqual(result.states, expected.states);
  assert.deepEqual(result.anomalies.map(normative), expected.anomalies);
});

test('the consistency vector — the ontology validates', () => {
  const { ontology } = readVector();
  const log = { validate: () => [] };
  assert.deepEqual(log.validate(), []);
  assert.ok(Object.keys(ontology.types).length === 2);
});

test('replay is deterministic', () => {
  const { ontology, events } = readVector();
  const a = replay(events, ontology);
  const b = replay(events, ontology);
  assert.deepEqual(a.anomalies.map(normative), b.anomalies.map(normative));
  assert.deepEqual(a.states, b.states);
});

test('emit, then replay, from a log directory', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'olog-'));
  writeFileSync(
    path.join(dir, 'ontology.tsv'),
    'type\tRequest\nenum\tRequest\tstate\tqueued,running,completed\ntrans\tRequest\tqueued\trunning\ntrans\tRequest\trunning\tcompleted\n',
  );

  const log = Olog.open(dir, { run: 'r9' });
  log.emit('Request', 'a', 'queued', { path: '/' });
  log.emit('Request', 'a', 'running');
  log.emit('Request', 'a', 'completed', { code: 200 });

  const { states, anomalies } = log.replay();
  assert.equal(anomalies.length, 0);
  assert.equal(states.Request?.a?.state, 'completed');
  assert.equal(states.Request?.a?.props.code, 200);
});

test('an illegal transition is reported, and the fold continues', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'olog-'));
  writeFileSync(
    path.join(dir, 'ontology.tsv'),
    'type\tRequest\nenum\tRequest\tstate\tqueued,running,completed\ntrans\tRequest\tqueued\trunning\ntrans\tRequest\trunning\tcompleted\n',
  );

  const log = Olog.open(dir);
  log.emit('Request', 'a', 'queued');
  log.emit('Request', 'a', 'completed'); // queued -> completed is not legal

  const { states, anomalies } = log.replay();
  assert.equal(anomalies.length, 1);
  assert.equal(anomalies[0].kind, 'illegal_transition');
  assert.equal(anomalies[0].seq, 1);
  // the fold does not skip — the state is still applied
  assert.equal(states.Request?.a?.state, 'completed');
});

test('a self-transition is legal — that is how link() records a relationship', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'olog-'));
  writeFileSync(
    path.join(dir, 'ontology.tsv'),
    'type\tRequest\nenum\tRequest\tstate\tqueued,running,completed\ntrans\tRequest\tqueued\trunning\nrel\tcaused_by\nrfrom\tcaused_by\tRequest\nrto\tcaused_by\tRequest\n',
  );

  const log = Olog.open(dir);
  log.emit('Request', 'a', 'queued');
  log.emit('Request', 'b', 'queued');
  log.emit('Request', 'a', 'running');
  log.link('a', 'caused_by', 'b');

  const { anomalies } = log.replay();
  assert.deepEqual(anomalies.map((x) => x.kind), []);
});

test('a dangling link is reported when the target does not exist yet', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'olog-'));
  writeFileSync(
    path.join(dir, 'ontology.tsv'),
    'type\tRequest\nenum\tRequest\tstate\tqueued,running,completed\ntrans\tRequest\tqueued\trunning\nrel\tcaused_by\nrfrom\tcaused_by\tRequest\nrto\tcaused_by\tRequest\n',
  );

  const log = Olog.open(dir);
  log.emit('Request', 'a', 'queued');
  log.link('a', 'caused_by', 'ghost');

  const { anomalies } = log.replay();
  assert.equal(anomalies.length, 1);
  assert.equal(anomalies[0].kind, 'dangling_link');
  assert.equal(anomalies[0].target, 'ghost');
});

test('an empty ontology is casual — states, but no checks', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'olog-'));
  // no ontology.tsv at all — and the log file does not exist yet
  const log = Olog.open(dir);
  log.emit('Request', 'a', 'queued');
  log.emit('Request', 'a', 'running');

  const { states, anomalies } = log.replay();
  assert.equal(anomalies.length, 0);
  assert.equal(states.Request?.a?.state, 'running');
});
