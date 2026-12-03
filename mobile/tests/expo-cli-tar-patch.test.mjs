import assert from 'node:assert/strict';
import test from 'node:test';
import { createReadStream } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as tar from 'tar';
import {
  createTarV8LegacyStreamCompat,
  patchExpoCliTarImport,
} from '../scripts/patch-expo-cli-tar.mjs';

test('wraps Expo CLI tar import with the v8 Writable-stream compatibility adapter', () => {
  const source = [
    'const data = /*#__PURE__*/ _interopRequireDefault(require("tar"));',
    'const other = /*#__PURE__*/ _interopRequireDefault(require("other"));',
  ].join('\n');
  const result = patchExpoCliTarImport(source);
  assert.equal(result.changed, true);
  assert.equal(result.replacements, 1);
  assert.deepEqual(result.bindings, ['data']);
  assert.match(result.source, /createTarV8LegacyStreamCompat/);
  assert.match(result.source, /default:\s*\(function createTarV8LegacyStreamCompat/);
  assert.match(result.source, /require\("tar"\)/);
  assert.match(result.source, /const other = .*require\("other"\)/);
});

test('supports non-minified CommonJS declaration spacing and quote styles', () => {
  const source = "var tarClient = _interopRequireDefault(require('tar'));";
  const result = patchExpoCliTarImport(source);
  assert.equal(result.changed, true);
  assert.match(result.source, /var tarClient = \{ default: \(function createTarV8LegacyStreamCompat/);
});

test('is idempotent after the compatibility adapter has been injected', () => {
  const source = 'const data = { default: (function createTarV8LegacyStreamCompat(tarNamespace) {}) (require("tar")) };';
  const result = patchExpoCliTarImport(source);
  assert.equal(result.changed, false);
  assert.equal(result.source, source);
});

test('bridges Expo SDK 51 stream extraction to node-tar v8 and waits for extraction', async () => {
  const root = await mkdtemp(join(tmpdir(), 'expo-tar-compat-'));
  const sourceDir = join(root, 'source');
  const outputDir = join(root, 'output');
  const archivePath = join(root, 'template.tgz');

  try {
    await mkdir(sourceDir);
    await mkdir(outputDir);
    await writeFile(join(sourceDir, 'package.json'), '{"name":"fixture-template"}');
    await tar.c({ gzip: true, cwd: sourceDir, file: archivePath }, ['package.json']);

    const compatibleTar = createTarV8LegacyStreamCompat(tar);
    await pipeline(
      createReadStream(archivePath),
      compatibleTar.extract({ cwd: outputDir, strip: 0 }, [])
    );

    assert.equal(
      await readFile(join(outputDir, 'package.json'), 'utf8'),
      '{"name":"fixture-template"}'
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('propagates extraction failures through the Writable pipeline', async () => {
  const compatibleTar = createTarV8LegacyStreamCompat({
    extract: async ({ input }) => {
      for await (const chunk of input) {
        assert.ok(chunk);
      }
      throw new Error('fixture extraction failure');
    },
  });

  await assert.rejects(
    pipeline(Readable.from(['fixture']), compatibleTar.extract({}, [])),
    /fixture extraction failure/
  );
});

test('fails closed when Expo changes its compiled module shape', () => {
  assert.throws(
    () => patchExpoCliTarImport('const data = require("tar");'),
    /Refusing to modify an unknown bundle shape/
  );
});

test('does not change imports of packages other than tar', () => {
  const source = 'const data = _interopRequireDefault(require("other"));';
  assert.throws(() => patchExpoCliTarImport(source), /unknown bundle shape/);
});
