/**
 * Tiny declarative state machine. Transition tables are plain data so they can be rendered in
 * docs, shared with the UI ("which buttons are allowed?") and unit-tested exhaustively.
 * Guards that need data (PIN checks, distances, time) live in the calling domain module.
 */
export interface TransitionDef<S extends string, E extends string, A extends string> {
  event: E;
  from: readonly S[];
  to: S;
  actors: readonly A[];
}

export class TransitionError extends Error {
  constructor(
    readonly machine: string,
    readonly from: string,
    readonly event: string,
    readonly actor: string,
  ) {
    super(`${machine}: ${event} not allowed from ${from} by ${actor}`);
    this.name = 'TransitionError';
  }
}

export interface Machine<S extends string, E extends string, A extends string> {
  name: string;
  transitions: readonly TransitionDef<S, E, A>[];
  /** The next state, or throws TransitionError. */
  next(from: S, event: E, actor: A): S;
  can(from: S, event: E, actor: A): boolean;
  /** Events this actor may fire from this state, for driving UI buttons. */
  allowedEvents(from: S, actor: A): E[];
}

export function defineMachine<S extends string, E extends string, A extends string>(
  name: string,
  transitions: readonly TransitionDef<S, E, A>[],
): Machine<S, E, A> {
  const find = (from: S, event: E, actor: A) =>
    transitions.find((t) => t.event === event && t.from.includes(from) && t.actors.includes(actor));
  return {
    name,
    transitions,
    next(from, event, actor) {
      const transition = find(from, event, actor);
      if (!transition) throw new TransitionError(name, from, event, actor);
      return transition.to;
    },
    can: (from, event, actor) => find(from, event, actor) !== undefined,
    allowedEvents: (from, actor) => [
      ...new Set(
        transitions
          .filter((t) => t.from.includes(from) && t.actors.includes(actor))
          .map((t) => t.event),
      ),
    ],
  };
}
