#!/usr/bin/env node
/**
 * Type-checks Vue single-file components with vue-tsc on TypeScript 6.
 *
 * TypeScript 7.0, the compiler of record of the repository, has no
 * programmatic API, which vue-tsc needs. `@typescript/typescript6`, published
 * by the TypeScript team, installs TypeScript 6 next to it under the npm
 * alias `@typescript/old`; given the `tsc` of that package, vue-tsc runs the
 * TypeScript 6 compiler. Arguments are those of `tsc`, for example
 * `vue-tsc6 -p tsconfig.vue.json`, resolved from the current directory.
 */
import { createRequire } from 'node:module';
import { run } from 'vue-tsc';

const require = createRequire(import.meta.url);

run(require.resolve('@typescript/typescript6/lib/tsc.js'));
