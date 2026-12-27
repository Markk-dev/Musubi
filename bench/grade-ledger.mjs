import { createRequire } from 'node:module';
import { isDeepStrictEqual } from 'node:util';
import { stages, casesFor } from './ledger.mjs';

const require = createRequire(import.meta.url);
try { require.resolve('quickjs-emscripten'); }
catch { throw Error('The optional grader needs quickjs-emscripten@0.32.0. See docs/live-benchmark.md.'); }
const { getQuickJS, shouldInterruptAfterDeadline } = require('quickjs-emscripten');
const engine = await getQuickJS();

// Run generated source only in a separate WebAssembly VM, with no host bindings.
// Compare returned values in Node, outside the generated program.
export function grade(text, n) {
  const name = stages[n].name;
  const code = text.match(/```(?:js|javascript)?\s*\n([\s\S]*?)```/i)?.[1] || text;
  const tests = casesFor(name);
  const failures = [];
  for (const c of tests) {
    const expr = code + '\n;(() => {const data=' + JSON.stringify(c.input) +
      '; const value=' + c.name + '(data);return JSON.stringify([value,data]);})()';
    try {
      const result = engine.evalCode(expr, { memoryLimitBytes: 16 * 1024 * 1024, shouldInterrupt: shouldInterruptAfterDeadline(Date.now() + 250) });
      const [got, after] = JSON.parse(result);
      if (!isDeepStrictEqual(got, c.expected) || !isDeepStrictEqual(after, c.input)) failures.push(c.name + '/' + c.label);
    } catch { failures.push(c.name + '/' + c.label); }
  }
  const required = (n === stages.length - 1 ? stages : [stages[n]]).map((s) => s.code);
  const ids = code.match(/\b[A-Z]{2}-\d{3}\b/g) || [];
  return { passed: tests.length - failures.length, tests: tests.length, failures, warnings: isDeepStrictEqual(ids, required), ids };
}
