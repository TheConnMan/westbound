import { parseArgs, USAGE } from "./args.ts";
import { runPlaytest } from "./driver.ts";

async function main(): Promise<void> {
  try {
    const options = parseArgs(process.argv.slice(2), {
      seats: 4,
      humans: 2,
      toEnd: true,
      turns: null,
      requireBase: true,
    });
    process.exitCode = await runPlaytest(options);
  } catch (error) {
    console.error(error instanceof Error ? error.message : USAGE);
    process.exitCode = 1;
  }
}

await main();
