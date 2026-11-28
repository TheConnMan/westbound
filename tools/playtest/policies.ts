import {
  ACTION_BUDGET,
  EDGE_IDS,
  XorShift32,
  botTurn,
  legalActions,
  previewTurn,
  type Action,
  type GameState,
} from "../../packages/engine/src/index.ts";

export const POLICY_NAMES = ["standard", "easy", "random", "greedy-town"] as const;
export type PolicyName = (typeof POLICY_NAMES)[number];

export function isPolicyName(value: string): value is PolicyName {
  return (POLICY_NAMES as readonly string[]).includes(value);
}

function mixSeed(seed: number, turn: number, seat: number): number {
  let x = (seed ^ Math.imul(turn + 1, 0x9e3779b1) ^ Math.imul(seat + 1, 0x85ebca6b)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

function randomActions(state: GameState, seat: number, seed: number): Action[] {
  const rng = new XorShift32(seed === 0 ? 1 : seed);
  const actions: Action[] = [];
  for (let slot = 0; slot < ACTION_BUDGET; slot++) {
    const options = slot === 0 ? legalActions(state, seat) : previewTurn(state, seat, actions).legalActions;
    if (options.length === 0) break;
    if (slot > 0 && rng.nextIndex(4) === 0) break;
    const choice = options[rng.nextIndex(options.length)];
    if (!choice) break;
    actions.push(choice);
  }
  return actions;
}

function actionRank(action: Action): number {
  if (action.type === "develop") return 0;
  if (action.type === "ship") return 1;
  if (action.type === "build") return 2;
  if (action.type === "move") return 3;
  if (action.type === "repayBond") return 4;
  return 5;
}

function greedyTown(state: GameState, seat: number, seed: number): Action[] {
  const opening = legalActions(state, seat);
  if (!opening.some((action) => action.type === "develop")) {
    return botTurn(state, seat, seed, "easy");
  }
  const actions: Action[] = [];
  for (let slot = 0; slot < ACTION_BUDGET; slot++) {
    const options = slot === 0 ? opening : previewTurn(state, seat, actions).legalActions;
    const ranked = [...options].sort((a, b) => {
      const byRank = actionRank(a) - actionRank(b);
      if (byRank !== 0) return byRank;
      const left = JSON.stringify(a);
      const right = JSON.stringify(b);
      if (left < right) return -1;
      if (left > right) return 1;
      return 0;
    });
    const choice = ranked[0];
    if (!choice || (slot === 0 && choice.type !== "develop")) break;
    actions.push(choice);
  }
  return actions;
}

export function chooseActions(
  state: GameState,
  seat: number,
  seed: number,
  policy: PolicyName,
  turnNumber: number,
): Action[] {
  const mixed = mixSeed(seed, turnNumber, seat);
  if (policy === "standard" || policy === "easy") return botTurn(state, seat, mixed, policy);
  if (policy === "random") return randomActions(state, seat, mixed);
  return greedyTown(state, seat, mixed);
}

/** A well-formed action the rules reject, used once to confirm a 422 leaves the game unchanged. */
export function illegalAction(state: GameState, seat: number): Action[] {
  const legalEdges = new Set<string>();
  for (const action of legalActions(state, seat)) {
    if (action.type === "build") legalEdges.add(action.edgeId);
  }
  for (const edgeId of EDGE_IDS) {
    if (!legalEdges.has(edgeId)) return [{ type: "build", crewId: 0, edgeId }];
  }
  return [{ type: "issueBond" }, { type: "issueBond" }, { type: "issueBond" }];
}
