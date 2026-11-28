// The rules engine, imported by relative path (Vite compiles the TypeScript; Node strips its types in unit tests).
// The client runs the same pure engine as the server: legal actions, draft previews, scores and money formatting.
export * from '../../../packages/engine/src/index.ts';
