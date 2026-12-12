import js from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default defineConfig([
  globalIgnores(['**/dist/**', '.local/**']),
  {
    files: ['**/*.{js,mjs,cjs,jsx,ts,mts,tsx}'],
    extends: [js.configs.recommended],
  },
  {
    files: ['**/*.{ts,mts,tsx}'],
    extends: [tseslint.configs.recommended],
  },
  {
    files: ['client/src/**/*.{js,jsx,mjs,ts,tsx}'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['*.{js,mjs,cjs}', 'scripts/**/*.{js,mjs,cjs,mts}', 'client/*.ts', 'server/**/*.{js,mjs,cjs,ts}'],
    languageOptions: { globals: globals.node },
  },
])
