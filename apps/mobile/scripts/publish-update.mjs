// Sends a JavaScript-only update to every installed preview build (no new APK).
//   pnpm publish-update "Khata K4"
// The live API address and Google client ID come from eas.json's preview
// profile, so a local .env pointing at a laptop never ends up in testers' apps.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const eas = JSON.parse(readFileSync(new URL('../eas.json', import.meta.url), 'utf8'));
const live = eas.build.preview.env;
const message = process.argv.slice(2).join(' ').trim() || 'Update';

const result = spawnSync(
  'npx',
  ['eas-cli', 'update', '--channel', 'preview', '--environment', 'preview', '--platform', 'android', '--message', JSON.stringify(message)],
  { stdio: 'inherit', shell: true, env: { ...process.env, ...live } },
);
process.exit(result.status ?? 1);
