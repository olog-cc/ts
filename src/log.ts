/**
 * The log — a directory with an ontology and a JSONL file.
 *
 *   <dir>/ontology.tsv        the ontology
 *   <dir>/olog.log.jsonl      the events, one per line, append-only
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import type { OlogEvent, ReplayResult } from './event.ts';
import { parseOntology, validateOntology, type Ontology } from './ontology.ts';
import { replay } from './replay.ts';

export interface OlogOptions {
  /** The ontology file. Defaults to `<dir>/ontology.tsv`. */
  ontology?: string;
  /** The event file. Defaults to `<dir>/olog.log.jsonl`. */
  log?: string;
  /** The replay unit. Defaults to `run`. */
  run?: string;
}

export class Olog {
  readonly dir: string;
  readonly ontologyPath: string;
  readonly logPath: string;
  readonly run: string;
  ontology: Ontology;

  private events_: OlogEvent[] = [];
  private nextSeq_: number = 0;

  private constructor(dir: string, opts: OlogOptions = {}) {
    this.dir = dir;
    this.ontologyPath = opts.ontology ?? path.join(dir, 'ontology.tsv');
    this.logPath = opts.log ?? path.join(dir, 'olog.log.jsonl');
    this.run = opts.run ?? 'run';

    const text = existsSync(this.ontologyPath) ? readFileSync(this.ontologyPath, 'utf8') : '';
    this.ontology = parseOntology(text);
    this.load();
  }

  /** Open a log directory. The ontology may be empty — `validate()` will say so. */
  static open(dir: string, opts: OlogOptions = {}): Olog {
    return new Olog(dir, opts);
  }

  /** Read the events from disk. */
  load(): OlogEvent[] {
    this.events_ = [];
    this.nextSeq_ = 0;
    if (!existsSync(this.logPath)) return this.events_;

    const text = readFileSync(this.logPath, 'utf8');
    for (const line of text.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const e = JSON.parse(trimmed) as OlogEvent;
      this.events_.push(e);
      if (e.seq >= this.nextSeq_) this.nextSeq_ = e.seq + 1;
    }
    return this.events_;
  }

  /** The events, in file order. */
  events(): OlogEvent[] {
    return this.events_;
  }

  /**
   * Append one event.
   *
   * `props` are the facts; `links` are the relationships to other entities.
   * There is no level, no message, no context — the event names a state.
   */
  emit(
    type: string,
    id: string,
    op: string,
    props?: Record<string, unknown>,
    links?: Record<string, string[]>,
  ): OlogEvent {
    const e: OlogEvent = {
      seq: this.nextSeq_++,
      ts: Date.now(),
      run: this.run,
      type,
      id,
      op,
      ...(props && Object.keys(props).length > 0 ? { props } : {}),
      ...(links && Object.keys(links).length > 0 ? { links } : {}),
    };
    this.append(e);
    return e;
  }

  /**
   * Record a relationship between two entities.
   *
   * The subject's state does not change: the event's `op` is the state it is
   * already in, which is always a legal self-transition.
   */
  link(from: string, rel: string, to: string): OlogEvent {
    const subject = this.find(from);
    if (!subject) throw new Error(`link: no entity with id "${from}"`);

    const links: Record<string, string[]> = {};
    links[rel] = [to];
    return this.emit(subject.type, subject.id, subject.state, undefined, links);
  }

  /** Fold the log into a state machine. */
  replay(): ReplayResult {
    return replay(this.events_, this.ontology);
  }

  /** The problems in the ontology itself. Empty means it is coherent. */
  validate(): string[] {
    return validateOntology(this.ontology);
  }

  /** The entity with this id, in any type — its current state. */
  find(id: string): { type: string; id: string; state: string } | undefined {
    let found: { type: string; id: string; state: string } | undefined;
    for (const e of this.events_) {
      if (e.id === id) found = { type: e.type, id: e.id, state: e.op };
    }
    return found;
  }

  private append(e: OlogEvent): void {
    const line = JSON.stringify(e) + '\n';
    // the directory may not exist yet — a log directory is created on first write
    mkdirSync(path.dirname(this.logPath), { recursive: true });
    appendFileSync(this.logPath, line);
    this.events_.push(e);
  }
}

/** Replace the log file — for tests and for starting a fresh run. */
export function writeLog(path_: string, events: OlogEvent[]): void {
  writeFileSync(path_, events.map((e) => JSON.stringify(e)).join('\n') + (events.length ? '\n' : ''));
}
