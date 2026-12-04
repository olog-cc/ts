/**
 * The event — one line of JSONL.
 *
 * There is no level, no logger name, no MDC, no message. An event names an
 * entity, the transition it made, the facts about it, and the entities it is
 * related to.
 */

export interface OlogEvent {
  /** Monotonic within the log file. This is the replay order. */
  seq: number;
  /** Epoch milliseconds. */
  ts: number;
  /** The replay unit — one request, one build, one session. */
  run: string;
  /** A type declared in the ontology. */
  type: string;
  /** Entity id. Unique within `type`. */
  id: string;
  /** The transition. The entity's new state is `op`. */
  op: string;
  /** Properties. Merged into the entity on replay. */
  props?: Record<string, unknown>;
  /** Outgoing edges: `{"caused_by": ["job-2"]}`. The emitter is the subject. */
  links?: Record<string, string[]>;
}

export type AnomalyKind =
  | 'illegal_transition'
  | 'unknown_entity'
  | 'dangling_link'
  | 'invalid_prop'
  | 'bad_relation';

export interface Anomaly {
  /** The event's seq. For the "missing required property" case, the entity's last event. */
  seq: number;
  kind: AnomalyKind;
  /** The subject entity. */
  type: string;
  id: string;
  op: string;
  /** The relation, when the anomaly is about a link. Empty otherwise. */
  rel: string;
  /** The link target, when the anomaly is about a link. Empty otherwise. */
  target: string;
  /** Human-readable. Not normative — the fields above are. */
  detail: string;
}

export interface EntityState {
  /** The last `op` seen for this entity. */
  state: string;
  /** The merged properties. */
  props: Record<string, unknown>;
}

export interface ReplayResult {
  /** type → id → state */
  states: Record<string, Record<string, EntityState>>;
  /** Sorted by `seq`, ascending, stable within a `seq`. */
  anomalies: Anomaly[];
  /** The events, in the order they were folded. */
  timeline: OlogEvent[];
}
