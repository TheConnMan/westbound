// Minimal globals so this package typechecks with the repo tsconfig, which loads no @types.
declare const process: {
  argv: string[];
  env: Record<string, string | undefined>;
  pid: number;
  exitCode: number | undefined;
  cwd(): string;
  kill(pid: number, signal?: string): true;
  on(event: "SIGINT" | "SIGTERM", listener: () => void): void;
};

declare const console: {
  log(...args: unknown[]): void;
  error(...args: unknown[]): void;
};

declare function fetch(input: string, init?: FetchInit): Promise<FetchResponse>;
declare function setTimeout(callback: () => void, ms: number): number;

interface FetchInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}

interface FetchResponse {
  ok: boolean;
  status: number;
  text(): Promise<string>;
  headers: {
    get(name: string): string | null;
    getSetCookie(): string[];
  };
}

interface AbortSignal {
  readonly aborted: boolean;
}

declare const AbortSignal: {
  timeout(ms: number): AbortSignal;
};

interface ImportMeta {
  readonly url: string;
}

declare class URL {
  constructor(input: string, base?: string | URL);
  readonly origin: string;
  readonly protocol: string;
  readonly hostname: string;
  readonly pathname: string;
  readonly href: string;
}

declare module "node:crypto" {
  export function randomBytes(size: number): { toString(encoding: "base64url" | "hex"): string };
  export function randomInt(min: number, max: number): number;
}

declare module "node:fs" {
  export function existsSync(path: string): boolean;
  export function mkdirSync(path: string, options: { recursive: true }): void;
  export function readFileSync(path: string, encoding: "utf8"): string;
  export function rmSync(path: string, options: { recursive: true; force: true }): void;
  export function writeFileSync(path: string, data: string): void;
}

declare module "node:os" {
  export function tmpdir(): string;
}

declare module "node:path" {
  export function dirname(path: string): string;
  export function join(...parts: string[]): string;
  export function resolve(...parts: string[]): string;
}

declare module "node:url" {
  export function fileURLToPath(url: string | URL): string;
}

declare module "node:perf_hooks" {
  export const performance: { now(): number };
}

declare module "node:net" {
  export function createServer(): {
    listen(port: number, host: string, callback: () => void): void;
    address(): { port: number } | string | null;
    close(callback: () => void): void;
    on(event: "error", listener: (error: Error) => void): void;
  };
}

declare module "node:child_process" {
  export interface ChildProcess {
    readonly pid?: number;
    kill(signal?: string): boolean;
    on(event: "exit", listener: (code: number | null, signal: string | null) => void): void;
    on(event: "error", listener: (error: Error) => void): void;
    stdout: { on(event: "data", listener: (chunk: { toString(): string }) => void): void } | null;
    stderr: { on(event: "data", listener: (chunk: { toString(): string }) => void): void } | null;
  }
  export function spawn(
    command: string,
    args: readonly string[],
    options: {
      cwd: string;
      env: Record<string, string>;
      detached: boolean;
      stdio: ["ignore", "pipe", "pipe"];
    },
  ): ChildProcess;
}
