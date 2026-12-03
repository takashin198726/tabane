// What differs from one organization to the next, in one file. Copy it to tabane.config.mjs
// (git-ignored) and adapt it; node tools/build-rosters.mjs runs it.
//
// A source and a sink are functions, so yours can be written here or imported from files of
// your own. Keep tokens out of this file: read them from the environment inside the function.
import { jsonFile } from './tools/roster-sinks.mjs';

export default {
  rosters: {
    // Returns (or resolves with) the rosters to hand out. The people below are made up; a real
    // source looks them up, for example in an identity provider or in Slack. A workspace is
    // named by the id in Slack's URL: T…, or E… for an Enterprise org.
    source: async () => ({
      version: 1,
      workspaces: {
        T0EXAMPLE01: [
          {
            name: 'example partners',
            members: [
              { id: 'U0EXAMPLE01', label: '@Example Person' },
              { id: 'U0EXAMPLE02', label: '@Example Guest' },
            ],
          },
        ],
      },
    }),
    // Each is given the checked rosters, in order.
    sinks: [jsonFile(new URL('./data/rosters.json', import.meta.url))],
  },
};
