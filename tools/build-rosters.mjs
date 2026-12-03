#!/usr/bin/env node
// Builds the rosters an organization hands out: runs the source and the sinks its config names
// (tools/roster-pipeline.mjs).
//
//   node tools/build-rosters.mjs [--config tabane.config.mjs] [--check]
//
// The config is tabane.config.mjs in the working directory unless --config names another file;
// tabane.config.example.mjs is one to copy. --check runs the source and the checks, and
// delivers nothing. Exits non-zero, having delivered nothing, when the extension would not take
// the rosters whole. Exits non-zero as well when a sink fails or never finishes; the sinks
// before it have delivered by then.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { runPipeline } from './roster-pipeline.mjs';

async function main() {
  const { values } = parseArgs({
    options: {
      config: { type: 'string', default: 'tabane.config.mjs' },
      check: { type: 'boolean', default: false },
    },
  });
  const path = resolve(values.config);
  if (!existsSync(path)) {
    throw new Error(`${path} not found: copy tabane.config.example.mjs to it and adapt it`);
  }
  const { default: config } = await import(pathToFileURL(path).href);
  const { rosters, members, reports } = await runPipeline(config?.rosters, { deliver: !values.check });
  console.log(`${rosters} rosters, ${members} members`);
  for (const report of values.check ? ['checked only: nothing was delivered'] : reports) {
    console.log(report);
  }
}

// Node ends a script whose promise never settles without an error, so success is what has to
// be shown: the exit code stays 1 until main() has finished.
let finished = false;
process.exitCode = 1;
process.on('exit', () => {
  if (!finished) {
    console.error('build-rosters: the source or a sink never finished');
  }
});

main().then(
  () => {
    finished = true;
    process.exitCode = 0;
  },
  (error) => {
    finished = true;
    console.error(`build-rosters: ${error instanceof Error && error.message ? error.message : `failed with ${JSON.stringify(error) ?? String(error)} thrown instead of an error`}`);
  },
);
