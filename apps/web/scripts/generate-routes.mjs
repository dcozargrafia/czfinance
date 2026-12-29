import { resolveConfig } from 'vite';

// Resolving the Vite config runs TanStack Start's own route generator, so this writes the same
// `routeTree.gen.ts` as `vite dev` and `vite build`. The router's CLI (`tsr generate`) leaves out
// the footer Start adds, and each command undid the other's change (#184).

// The plugin prints a generation error (two files for one route) and carries on, which would
// type-check a stale tree: any error it prints fails the command.
const printError = console.error;
console.error = (...args) => {
  process.exitCode = 1;
  printError(...args);
};

await resolveConfig({}, 'build');
