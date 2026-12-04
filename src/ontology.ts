/**
 * The ontology — a flat TSV of typed rules.
 *
 * The `req` / `forbid` / `enum` / `rel` / `rfrom` / `rto` vocabulary is
 * inherited from x-cmd's `ondb` module; `trans` is the one thing olog adds,
 * because it is the one thing that makes a log a state machine.
 */

export interface TypeSpec {
  name: string;
  /** The declared state vocabulary (`enum <T> state …`). */
  states: string[];
  /** Required properties, checked on the entity's merged props after the fold. */
  req: string[];
  /** Forbidden properties, checked on every event. */
  forbid: string[];
  /** Allowed values, checked whenever the property appears on an event. */
  enums: Record<string, string[]>;
  /** Legal transitions: `[from, to]`. `from` may be `*`. */
  trans: Array<[string, string]>;
  /** Derived: the states that are a `from` but never a `to`. */
  initial: string[];
}

export interface RelSpec {
  name: string;
  /** Allowed subject types. */
  from: string[];
  /** Allowed object types. */
  to: string[];
}

export interface Ontology {
  types: Record<string, TypeSpec>;
  rels: Record<string, RelSpec>;
}

export function newTypeSpec(name: string): TypeSpec {
  return { name, states: [], req: [], forbid: [], enums: {}, trans: [], initial: [] };
}

/** Fields are separated by tabs; runs of spaces are accepted too. */
function fields(line: string): string[] {
  return line.trim().split(/[\t ]+/).filter((f) => f.length > 0);
}

/**
 * Parse an ontology. Directives may appear in any order; a type referenced
 * before it is declared is created on the spot.
 */
export function parseOntology(text: string): Ontology {
  const types: Record<string, TypeSpec> = {};
  const rels: Record<string, RelSpec> = {};

  const type = (name: string): TypeSpec => (types[name] ??= newTypeSpec(name));
  const rel = (name: string): RelSpec => (rels[name] ??= { name, from: [], to: [] });

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.length === 0 || line.startsWith('#')) continue;
    const f = fields(line);
    const directive = f[0];

    switch (directive) {
      case 'type':
        type(f[1]);
        break;
      case 'enum': {
        const t = type(f[1]);
        const prop = f[2];
        const values = f[3] ? f[3].split(',').map((v) => v.trim()).filter(Boolean) : [];
        if (prop === 'state') t.states = values;
        else t.enums[prop] = values;
        break;
      }
      case 'trans':
        type(f[1]).trans.push([f[2], f[3]]);
        break;
      case 'req':
        type(f[1]).req.push(f[2]);
        break;
      case 'forbid':
        type(f[1]).forbid.push(f[2]);
        break;
      case 'rel':
        rel(f[1]);
        break;
      case 'rfrom':
        rel(f[1]).from.push(f[2]);
        break;
      case 'rto':
        rel(f[1]).to.push(f[2]);
        break;
      default:
        break; // unknown directives are ignored, not fatal
    }
  }

  for (const t of Object.values(types)) t.initial = deriveInitial(t);
  return { types, rels };
}

/**
 * Initial states are derived, not declared: the states that appear as a `from`
 * in some transition but never as a `to`. `*` is not a state.
 */
export function deriveInitial(t: TypeSpec): string[] {
  const froms = new Set<string>();
  const tos = new Set<string>();
  for (const [f, to] of t.trans) {
    if (f !== '*') froms.add(f);
    tos.add(to);
  }
  return [...froms].filter((f) => !tos.has(f)).sort();
}

/** A type has a state machine only if it has transitions. */
export function hasStateMachine(t: TypeSpec): boolean {
  return t.trans.length > 0;
}

/**
 * Check the ontology is coherent. Returns the problems found; empty means fine.
 */
export function validateOntology(o: Ontology): string[] {
  const problems: string[] = [];

  for (const t of Object.values(o.types)) {
    if (t.trans.length === 0 && t.states.length > 0) {
      problems.push(`type ${t.name} declares a state vocabulary but no transition — it has no state machine`);
    }
    for (const [f, to] of t.trans) {
      if (f !== '*' && t.states.length > 0 && !t.states.includes(f)) {
        problems.push(`type ${t.name} has a transition from "${f}", which is not in its state vocabulary`);
      }
      if (t.states.length > 0 && !t.states.includes(to)) {
        problems.push(`type ${t.name} has a transition to "${to}", which is not in its state vocabulary`);
      }
    }
    if (t.states.length > 0 && t.states.length !== new Set(t.states).size) {
      problems.push(`type ${t.name} has duplicate states in its vocabulary`);
    }
    if (t.initial.length === 0 && t.trans.length > 0) {
      problems.push(`type ${t.name} has transitions but no initial state — every entity would be an unknown_entity`);
    }
  }

  for (const r of Object.values(o.rels)) {
    for (const t of r.from) {
      if (!o.types[t]) problems.push(`relation ${r.name} allows subject type ${t}, which is not declared`);
    }
    for (const t of r.to) {
      if (!o.types[t]) problems.push(`relation ${r.name} allows target type ${t}, which is not declared`);
    }
  }

  return problems;
}
