import { parseArgs } from "./args.ts";
import { runPlaytest } from "./driver.ts";

// Three rounds at the default table. A round is one turn per seat.
const SMOKE_ROUNDS = 3;

async function main(): Promise<void> {
  try {
    const options = parseArgs(process.argv.slice(2), {
      seats: 3,
      humans: 2,
      toEnd: false,
      turns: null,
      requireBase: true,
    });
    if (!options.toEnd && options.turns === null) options.turns = options.seats * SMOKE_ROUNDS;
    process.exitCode = await runPlaytest(options);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Smoke failed");
    process.exitCode = 1;
  }
}

await main();
