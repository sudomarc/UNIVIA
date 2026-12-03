import { access, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import process from 'node:process';

const require = createRequire(import.meta.url);

/**
 * Adapts node-tar v8's Promise/input API to the Writable stream API expected
 * by Expo SDK 51's @expo/cli 0.18.x npm template downloader.
 */
export function createTarV8LegacyStreamCompat(tarNamespace) {
  const { PassThrough, Writable } = require('node:stream');

  return {
    ...tarNamespace,
    extract(options, fileList) {
      const input = new PassThrough();
      const extraction = tarNamespace.extract({ ...options, input }, fileList);

      const output = new Writable({
        write(chunk, encoding, callback) {
          if (input.write(chunk)) {
            callback();
          } else {
            input.once('drain', callback);
          }
        },
        final(callback) {
          input.end();
          extraction.then(() => callback(), callback);
        },
        destroy(error, callback) {
          input.destroy(error ?? undefined);
          callback(error);
        },
      });

      extraction.catch((error) => output.destroy(error));
      return output;
    },
  };
}

export function patchExpoCliTarImport(source) {
  const compiledDefaultImport =
    /((?:const|let|var)\s+)([A-Za-z_$][\w$]*)(\s*=\s*)(?:\/\*#__PURE__\*\/\s*)?_interopRequireDefault\s*\(\s*require\(\s*(['"])tar\4\s*\)\s*\)\s*;?/g;

  const matches = [...source.matchAll(compiledDefaultImport)];
  if (matches.length > 0) {
    const compatibilityFactory =
      '(' + createTarV8LegacyStreamCompat.toString() + ')(require("tar"))';
    const patched = source.replace(
      compiledDefaultImport,
      (_match, declaration, binding, assignment) =>
        declaration + binding + assignment + '{ default: ' + compatibilityFactory + ' };'
    );
    return {
      source: patched,
      changed: true,
      replacements: matches.length,
      bindings: matches.map((match) => match[2]),
    };
  }

  const alreadyPatched =
    /(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*=\s*\{\s*default:\s*\(function createTarV8LegacyStreamCompat\(/;
  if (alreadyPatched.test(source)) {
    return { source, changed: false, replacements: 0, bindings: [] };
  }

  throw new Error(
    'Could not locate the expected compiled @expo/cli default import of tar. Refusing to modify an unknown bundle shape.'
  );
}

async function main() {
  if (process.env.npm_config_package_lock_only === 'true') {
    process.stdout.write('[expo-cli-tar-patch] Skipped during package-lock-only resolution.\n');
    return;
  }

  const mobileRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const tarNamespace = require('tar');
  if (typeof tarNamespace?.extract !== 'function') {
    throw new Error('The installed tar package does not expose a callable named export "extract".');
  }

  const cliEntrypoint = require.resolve('@expo/cli', { paths: [mobileRoot] });
  const cliBuildDir = resolve(dirname(cliEntrypoint), '..');
  const targetFile = resolve(cliBuildDir, 'src/utils/npm.js');
  await access(targetFile);

  const original = await readFile(targetFile, 'utf8');
  const result = patchExpoCliTarImport(original);
  const checkOnly = process.argv.includes('--check');

  if (checkOnly && result.changed) {
    throw new Error('The @expo/cli tar compatibility patch is missing; npm postinstall did not apply it.');
  }

  if (result.changed) {
    await writeFile(targetFile, result.source, 'utf8');
    process.stdout.write(
      '[expo-cli-tar-patch] Added node-tar v8 Writable-stream compatibility (' +
      result.replacements +
      ' import(s): ' +
      result.bindings.join(', ') +
      ').\n'
    );
  } else {
    process.stdout.write('[expo-cli-tar-patch] @expo/cli tar compatibility verified.\n');
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((error) => {
    process.stderr.write('[expo-cli-tar-patch] ' + error.message + '\n');
    process.exitCode = 1;
  });
}
