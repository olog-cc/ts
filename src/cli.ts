#!/usr/bin/env node
/**
 * olog — the command line.
 *
 *   olog replay <dir>        fold the log into a state machine and say what broke
 *   olog replay <dir> --json the same, as JSON
 *   olog runs <dir>          list the replay units in the log
 *
 * The log format is language-agnostic: this reads a log written by any of the
 * olog implementations, whatever language wrote it.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';

import { Olog } from './log.ts';
import type { Anomaly, EntityState } from './event.ts';

const USAGE = `olog — the log is the state machine

  olog replay <dir>            fold the log, print the states and what broke
  olog replay <dir> --json     the same, as JSON
  olog runs <dir>              list the replay units in the log

<dir> is an olog directory: an ontology.tsv and an olog.log.jsonl.`;

const tty = process.stdout.isTTY;
const paint = (code: string, s: string) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
const dim = (s: string) => paint('2', s);
const bold = (s: string) => paint('1', s);
const green = (s: string) => paint('32', s);
const yellow = (s: string) => paint('33', s);
const red = (s: string) => paint('31', s);
const cyan = (s: string) => paint('36', s);

/** The anomaly kinds, and how loud they are. */
const SEVERITY: Record<string, string> = {
  illegal_transition: '31',
  unknown_entity: '31',
  dangling_link: '33',
  invalid_prop: '33',
  bad_relation: '33',
};

function printStates(log: Olog): void {
  const { states } = log.replay();
  const types = Object.keys(states).sort();

  if (types.length === 0) {
    console.log(dim('no entities yet — the log is empty'));
    return;
  }

  for (const type of types) {
    const bucket = states[type];
    for (const id of Object.keys(bucket).sort()) {
      const st: EntityState = bucket[id];
      const props = Object.keys(st.props).sort();
      console.log(`  ${cyan(type)}  ${bold(id)}  ${green(st.state)}`);
      if (props.length) {
        const line = props.map((k) => `${k}=${format(st.props[k])}`).join('  ');
        console.log(`      ${dim(line)}`);
      }
    }
  }
}

function format(value: unknown): string {
  if (value === null || value === undefined) return String(value);
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function printAnomalies(log: Olog): void {
  const { anomalies } = log.replay();

  if (anomalies.length === 0) {
    console.log();
    console.log(`${green('no anomalies')} — every transition in the log is legal`);
    return;
  }

  console.log();
  const noun = anomalies.length === 1 ? 'anomaly' : 'anomalies';
  console.log(`${red(String(anomalies.length))} ${noun}`);
  console.log();

  for (const a of anomalies) {
    const kind = paint(SEVERITY[a.kind] ?? '0', a.kind.padEnd(19));
    console.log(`  ${dim(`seq ${String(a.seq).padStart(3)}`)}  ${kind}  ${a.detail}`);
    if (a.rel) {
      console.log(`      ${dim(`relation ${a.rel}${a.target ? ` → ${a.target}` : ''}`)}`);
    }
  }
}

function replay(dir: string, asJson: boolean): void {
  const log = Olog.open(dir);

  const problems = log.validate();
  if (problems.length) {
    console.log(yellow('the ontology has problems:'));
    for (const p of problems) console.log(`  ${yellow('·')} ${p}`);
    console.log();
  }

  if (asJson) {
    const result = log.replay();
    console.log(
      JSON.stringify(
        {
          states: result.states,
          anomalies: result.anomalies.map((a: Anomaly) => ({
            seq: a.seq,
            kind: a.kind,
            type: a.type,
            id: a.id,
            op: a.op,
            rel: a.rel,
            target: a.target,
            detail: a.detail,
          })),
        },
        null,
        2,
      ),
    );
    return;
  }

  const { states } = log.replay();
  const count = Object.values(states).reduce((n, b) => n + Object.keys(b).length, 0);
  console.log();
  console.log(`${bold(String(count))} ${count === 1 ? 'entity' : 'entities'}`);
  console.log();
  printStates(log);
  printAnomalies(log);
  console.log();
}

function runs(dir: string): void {
  const log = Olog.open(dir);
  const seen = new Map<string, number>();
  for (const e of log.events()) seen.set(e.run, (seen.get(e.run) ?? 0) + 1);
  if (seen.size === 0) {
    console.log(dim('the log is empty'));
    return;
  }
  for (const [run, n] of seen) console.log(`  ${bold(run)}  ${dim(`${n} events`)}`);
}

function main(argv: string[]): void {
  const args = argv.slice();
  const asJson = args.includes('--json');
  const positional = args.filter((a) => !a.startsWith('--'));

  const command = positional[0];
  const dir = positional[1];

  if (!command || command === '--help' || command === '-h' || args.includes('--help')) {
    console.log(USAGE);
    return;
  }
  if (!dir) {
    console.error(`olog ${command}: need a directory`);
    console.error(USAGE);
    process.exit(64);
  }

  switch (command) {
    case 'replay':
      replay(path.resolve(dir), asJson);
      break;
    case 'runs':
      runs(path.resolve(dir));
      break;
    default:
      console.error(`olog: unknown command "${command}"`);
      console.error(USAGE);
      process.exit(64);
  }
}

main(process.argv.slice(2));
