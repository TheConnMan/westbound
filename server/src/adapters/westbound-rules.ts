import {
  applyTurn,
  botTurn,
  createGame,
  isOver,
  legalActions,
  RULES_VERSION,
  RuleError,
  score,
  type Action,
  type GameState,
} from "../../../packages/engine/src/index.ts";
import { IllegalActions, type GameRules, type Json } from "../domain/ports";

function toGameState(value: Json): GameState {
  return value as unknown as GameState;
}

function asJson(value: unknown): Json {
  return value as Json;
}

export const westboundRules: GameRules = {
  version: RULES_VERSION,

  createGame(config: Json, seed: number): Json {
    if (!config || typeof config !== "object" || Array.isArray(config)) {
      throw new IllegalActions("Invalid game config");
    }
    const { seatCount } = config as { seatCount?: unknown; options?: Json };
    try {
      return asJson(createGame({ seatCount: seatCount as number }, seed));
    } catch (error) {
      if (error instanceof RuleError) {
        throw new IllegalActions(error.message);
      }
      throw error;
    }
  },

  legalActions(state: Json, seat: number): Json[] {
    return legalActions(toGameState(state), seat) as unknown as Json[];
  },

  applyTurn(
    state: Json,
    seat: number,
    actions: Json[],
    seed: number,
  ): { state: Json; events: Json[] } {
    try {
      const result = applyTurn(
        toGameState(state),
        seat,
        actions as unknown as Action[],
        seed,
      );
      return {
        state: asJson(result.state),
        events: result.events as unknown as Json[],
      };
    } catch (error) {
      if (error instanceof RuleError) {
        throw new IllegalActions(error.message);
      }
      throw error;
    }
  },

  isOver(state: Json): boolean {
    return isOver(toGameState(state));
  },

  score(state: Json): Json {
    return asJson(score(toGameState(state)));
  },

  botTurn(state: Json, seat: number, seed: number, level: string): Json[] {
    return botTurn(toGameState(state), seat, seed, level) as unknown as Json[];
  },
};
