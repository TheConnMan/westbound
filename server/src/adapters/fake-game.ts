import { IllegalActions, type GameRules, type Json } from "../domain/ports";

function totals(state: Json): number[] {
  return (state as { totals: number[] }).totals;
}

export const fakeGame: GameRules = {
  version: "race-v1",
  createGame(config) {
    const { seatCount } = config as { seatCount: number; options: Json };
    return { totals: Array.from({ length: seatCount }, () => 0) };
  },
  legalActions() {
    return [1, 2, 3];
  },
  applyTurn(state, seat, actions) {
    const amount = actions[0];
    if (actions.length === 0) return { state, events: [{ type: "passed", seat }] };
    if (actions.length !== 1 || (amount !== 1 && amount !== 2 && amount !== 3)) {
      throw new IllegalActions("Choose one move from 1 to 3");
    }
    const next = [...totals(state)];
    next[seat] += amount;
    return { state: { totals: next }, events: [{ type: "added", seat, amount }] };
  },
  isOver(state) {
    return totals(state).some((value) => value >= 10);
  },
  score(state) {
    return totals(state);
  },
  botTurn(_state, _seat, _seed, level) {
    return [level === "easy" ? 1 : 3];
  },
};
