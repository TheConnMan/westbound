// Ports the app core depends on. Adapters live in ./adapters; main.js is the only place that picks them.

/**
 * @typedef {{ id: string, username: string, displayName: string }} User
 * @typedef {{ id: string, title: string, status: 'waiting'|'active'|'completed', currentSeat: number|null, yourSeat: number|null, lastActivity: number }} GameIndexRow
 * @typedef {{ seat: number, kind: 'human'|'ai', userId: string|null, displayName: string|null, aiLevel: string|null, status: string, missedTurns: number, reclaimPending: boolean, replayCursor: number }} Seat
 * @typedef {{ id: string, title: string, hostId: string, status: 'waiting'|'active'|'completed', rulesVersion: string, state: any, scores: any, seats: Seat[],
 *   yourSeat: number|null, currentSeat: number|null, expectedTurn: number|null, round: number|null, deadline: number|null, revision: number,
 *   lastActivity: number, lobbyOpen: boolean, legalActions?: any }} GameView
 * @typedef {{ id: number, seat: number, userId: string, text: string, sentAt: number }} ChatMessage
 * @typedef {{ turn: number, round: number, seat: number, kind: string, actions: any[], events: any[], completedAt: number }} TurnRecord
 * @typedef {{ view: GameView, turns: TurnRecord[], hasMoreTurns: boolean, messages: ChatMessage[], hasMoreMessages: boolean }} PollResult
 * @typedef {{ gameId: string, title: string, openSeats: number, seatCount: number }} LobbyInfo
 *
 * The Api port: request and response over HTTP. Every method rejects with ApiError on a non-2xx answer.
 * @typedef {object} Api
 * @property {() => Promise<User|null>} me                 resolves null when signed out
 * @property {(a: {username: string, displayName: string, password: string}) => Promise<User>} register
 * @property {(a: {username: string, password: string}) => Promise<User>} login
 * @property {() => Promise<void>} logout
 * @property {() => Promise<GameIndexRow[]>} listGames
 * @property {(a: {title: string, seatCount: number, aiSeats?: {seat: number, level?: string}[]}) => Promise<{game: GameView, inviteUrl: string|null}>} createGame
 * @property {(token: string) => Promise<LobbyInfo>} getLobby
 * @property {(token: string) => Promise<GameView>} claimLobby
 * @property {(id: string) => Promise<{game: GameView, inviteUrl: string|null}>} rotateLobby
 * @property {(id: string) => Promise<GameView>} closeLobby
 * @property {(id: string, o?: {fillWithAi?: boolean}) => Promise<GameView>} startGame
 * @property {(id: string) => Promise<GameView>} getGame
 * @property {(id: string, c: {since: number, sinceId: number}) => Promise<PollResult>} poll
 * @property {(id: string, text: string) => Promise<ChatMessage>} sendMessage
 * @property {(id: string, turn: number) => Promise<{turn: number, rulesVersion: string, state: any}>} snapshot   the state after `turn` (0 is the opening)
 * @property {(id: string, t: {expectedTurn: number, actions: any[], requestId: string, rulesVersion: string}) => Promise<GameView>} submitTurn
 * @property {(id: string, turn: number) => Promise<GameView>} replayAck   move your seat's replay cursor forward to `turn`
 *
 * The Live port: push notifications of change. It never carries writes.
 * @typedef {{ onStatus?: (s: 'open'|'closed') => void, onReady?: (f: any) => void, onUpdated?: (f: {revision: number, latestTurn: number}) => void, onChat?: (m: ChatMessage, revision: number) => void }} LiveHandlers
 * @typedef {object} Live
 * @property {(gameId: string, h: LiveHandlers) => () => void} subscribe   returns an unsubscribe function
 */

export class ApiError extends Error {
  /** @param {number} status @param {string} code @param {string} message */
  constructor(status, code, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export {};
