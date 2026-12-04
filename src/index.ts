/**
 * olog — the log is the state machine.
 *
 * Ontology-organized logging: every log line is one typed state transition of
 * one entity, so the log replays into a state machine and the places where the
 * code broke its own contract become the debugging output.
 *
 * See https://olog.cc — and the SKILL at https://olog.cc/SKILL.md.
 */

export { Olog, writeLog, type OlogOptions } from './log.ts';
export {
  parseOntology,
  validateOntology,
  deriveInitial,
  hasStateMachine,
  newTypeSpec,
  type Ontology,
  type TypeSpec,
  type RelSpec,
} from './ontology.ts';
export { replay } from './replay.ts';
export type {
  OlogEvent,
  Anomaly,
  AnomalyKind,
  EntityState,
  ReplayResult,
} from './event.ts';

import { Olog } from './log.ts';

/** `olog.open(dir)` — the short form. */
export const olog = { open: (dir: string, opts?: Parameters<typeof Olog.open>[1]) => Olog.open(dir, opts) };

export default olog;
