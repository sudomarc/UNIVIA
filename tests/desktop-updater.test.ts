import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  advanceUpdaterProgress,
  shortReleaseNotes,
  updaterProgressPercent,
} from '../src/lib/desktop-updater.ts';

test('updater progress displays a bounded percentage and supports unknown lengths', () => {
  let progress = advanceUpdaterProgress(
    { downloadedBytes: 0, contentLength: null },
    { event: 'Started', data: { contentLength: 1000 } }
  );
  progress = advanceUpdaterProgress(progress, { event: 'Progress', data: { chunkLength: 250 } });
  assert.deepEqual(progress, { downloadedBytes: 250, contentLength: 1000 });
  assert.equal(updaterProgressPercent(progress), 25);

  progress = advanceUpdaterProgress(progress, { event: 'Progress', data: { chunkLength: 900 } });
  assert.equal(updaterProgressPercent(progress), 100);
  assert.equal(
    updaterProgressPercent(
      advanceUpdaterProgress(
        { downloadedBytes: 0, contentLength: null },
        { event: 'Started', data: {} }
      )
    ),
    null
  );
});

test('updater reports finished downloads and rejects negative byte increments', () => {
  const started = advanceUpdaterProgress(
    { downloadedBytes: 4, contentLength: 9 },
    { event: 'Started', data: { contentLength: 9 } }
  );
  const progress = advanceUpdaterProgress(started, {
    event: 'Progress',
    data: { chunkLength: -3 },
  });
  assert.equal(progress.downloadedBytes, 0);
  assert.equal(advanceUpdaterProgress(progress, { event: 'Finished' }).downloadedBytes, 9);
});

test('release notes are rendered as bounded plain text with a safe fallback', () => {
  assert.equal(shortReleaseNotes('  Patch de sécurité  '), 'Patch de sécurité');
  assert.equal(shortReleaseNotes('  '), 'Cette version améliore UNIVIA.');
  assert.equal(shortReleaseNotes('x'.repeat(10), 5), 'xxxxx…');
});

test('desktop updater requires signed artifacts, explicit download/install permissions and user consent', () => {
  const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')) as {
    bundle: { createUpdaterArtifacts: boolean };
    app: { security: { capabilities: string[] } };
    plugins: { updater: { endpoints: string[]; pubkey: string; requireSignedVersion: boolean } };
  };
  const capability = JSON.parse(readFileSync('src-tauri/capabilities/updater.json', 'utf8')) as {
    permissions: string[];
    remote?: { urls?: string[] };
  };
  const component = readFileSync('src/components/desktop/DesktopUpdateNotice.tsx', 'utf8');
  const rootLayout = readFileSync('src/app/layout.tsx', 'utf8');

  assert.equal(config.bundle.createUpdaterArtifacts, true);
  assert.ok(config.plugins.updater.endpoints[0]?.startsWith('https://'));
  assert.ok(config.plugins.updater.pubkey.length > 32);
  assert.equal(config.plugins.updater.requireSignedVersion, true);
  assert.ok(config.app.security.capabilities.includes('updater'));
  assert.deepEqual(capability.permissions, [
    'updater:allow-check',
    'updater:allow-download',
    'updater:allow-install',
  ]);
  assert.deepEqual(capability.remote?.urls, ['https://univiaschool.vercel.app/*']);
  assert.match(rootLayout, /<DesktopUpdateNotice \/>/);
  assert.match(component, /await update\.download/);
  assert.match(component, /await update\.install\(\{ restartAfterInstall: true \}\)/);
  assert.match(component, /Version \$\{update\.version\} disponible/);
  assert.match(component, /Télécharger la mise à jour/);
  assert.match(component, /aria-label="Progression du téléchargement de la mise à jour"/);
  assert.match(component, /Une nouvelle version a été téléchargée/);
  assert.match(component, /Plus tard/);
  assert.match(component, /role="dialog"/);
  assert.doesNotMatch(component, /downloadAndInstall/);
});
