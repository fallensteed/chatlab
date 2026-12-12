import { describe, expect, it } from 'vitest';
import { ESLint } from 'eslint';
import {
  chatlabEslintConfig as config,
  MAX_COGNITIVE_COMPLEXITY,
  MAX_FUNCTION_LINES,
  moduleBoundaryConfig,
  webStorageConfig,
} from '../src/eslint-config.mjs';

const ruleValue = (name) =>
  config
    .filter((entry) => !entry.files)
    .map((entry) => entry.rules?.[name])
    .findLast((value) => value !== undefined);

describe('shared ESLint config', () => {
  it('limits cognitive complexity to 10 (ADR-008)', () => {
    expect(MAX_COGNITIVE_COMPLEXITY).toBe(10);
    expect(ruleValue('sonarjs/cognitive-complexity')).toEqual(['error', 10]);
  });

  it('limits functions to 40 lines', () => {
    expect(MAX_FUNCTION_LINES).toBe(40);
    expect(ruleValue('max-lines-per-function')[1].max).toBe(40);
  });

  it('forbids any and non-null assertions', () => {
    expect(ruleValue('@typescript-eslint/no-explicit-any')).toBe('error');
    expect(ruleValue('@typescript-eslint/no-non-null-assertion')).toBe('error');
  });
});

describe('module boundary rules', () => {
  const lint = async (filePath, code) => {
    const eslint = new ESLint({
      overrideConfigFile: true,
      overrideConfig: moduleBoundaryConfig,
      cwd: '/repo',
    });
    const [result] = await eslint.lintText(code, { filePath: `/repo/${filePath}` });
    return result.messages.map((message) => message.message);
  };
  const modules = 'apps/server/src/modules';

  it.each([
    ['an adapter', "import { x } from '../adapters/user-repo';"],
    ['http', "import { x } from '../http/me';"],
    ['fastify', "import Fastify from 'fastify';"],
    ['drizzle-orm', "import { eq } from 'drizzle-orm';"],
    ['drizzle-orm subpath', "import { x } from 'drizzle-orm/pg-core';"],
    ['pg', "import pg from 'pg';"],
    ['openid-client', "import * as client from 'openid-client';"],
  ])('reports a domain file importing %s', async (_name, code) => {
    const messages = await lint(`${modules}/identity/domain/rule.ts`, code);
    expect(messages).toHaveLength(1);
  });

  it('reports a module importing another module domain file', async () => {
    const code = "import { record } from '../../audit/domain/entry';";
    const messages = await lint(`${modules}/identity/adapters/user-repo.ts`, code);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('only through its index.ts');
  });

  it('reports a domain file importing another module domain file', async () => {
    const code = "import { record } from '../../audit/domain/entry';";
    expect(await lint(`${modules}/identity/domain/rule.ts`, code)).toHaveLength(1);
  });

  it.each([
    [`${modules}/identity/domain/rule.ts`, "import { y } from './other';"],
    [`${modules}/identity/domain/rule.ts`, "import { z } from '@chatlab/contracts';"],
    [`${modules}/identity/domain/rule.ts`, "import { record } from '../../audit/index';"],
    [`${modules}/identity/http/me.ts`, "import { record } from '../../audit';"],
    [`${modules}/identity/http/me.ts`, "import { read } from '../adapters/user-repo';"],
  ])('allows %s with %s', async (filePath, code) => {
    expect(await lint(filePath, code)).toEqual([]);
  });
});

describe('web storage rules (ADR-006)', () => {
  const lint = async (filePath, code) => {
    const eslint = new ESLint({
      overrideConfigFile: true,
      overrideConfig: [
        { files: ['**/*.ts'], languageOptions: { globals: { document: 'readonly' } } },
        ...webStorageConfig,
      ],
      cwd: '/repo',
    });
    const [result] = await eslint.lintText(code, { filePath: `/repo/${filePath}` });
    return result.messages.map((message) => message.message);
  };

  it.each([
    'localStorage.setItem("a", "b");',
    'sessionStorage.clear();',
    'indexedDB.open("db");',
    'caches.open("c");',
    'window.localStorage.getItem("a");',
    'globalThis.indexedDB.open("db");',
    'document.cookie = "a=b";',
    'navigator.serviceWorker.register("/sw.js");',
  ])('reports %s in web code', async (code) => {
    const messages = await lint('apps/web/src/x.ts', code);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('ADR-006');
  });

  it('allows the same code outside the web app', async () => {
    expect(await lint('apps/server/src/x.ts', 'document.cookie = "a=b";')).toEqual([]);
  });
});
