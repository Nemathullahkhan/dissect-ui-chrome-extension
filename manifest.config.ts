import { defineManifest } from '@crxjs/vite-plugin'
import packageJson from './package.json'

export default defineManifest({
  manifest_version: 3,
  name: 'disect-ui',
  version: packageJson.version,
  description: 'Click elements, add notes, copy a prompt with source info for your coding agent.',
  permissions: ['activeTab', 'scripting', 'storage', 'clipboardWrite'],
  action: {
    default_title: 'disect-ui — select element',
  },
  background: {
    service_worker: 'src/background.ts',
    type: 'module',
  },
  content_scripts: [
    {
      matches: ['<all_urls>'],
      js: ['src/content/page-world.ts'],
      world: 'MAIN',
      run_at: 'document_start',
    },
    {
      matches: ['<all_urls>'],
      js: ['src/content/index.ts'],
    },
  ],
})