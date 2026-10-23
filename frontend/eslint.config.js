import js from '@eslint/js'
import { plugin as designSystem } from '@atlaskit/eslint-plugin-design-system'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: {
      '@atlaskit/design-system': designSystem,
    },
    rules: {
      '@atlaskit/design-system/ensure-design-token-usage': 'warn',
      '@atlaskit/design-system/no-deprecated-design-token-usage': 'warn',
      '@atlaskit/design-system/no-unsafe-design-token-usage': [
        'warn', { fallbackUsage: 'optional' },
      ],
      '@atlaskit/design-system/no-deprecated-apis': 'warn',
      '@atlaskit/design-system/no-deprecated-imports': 'warn',
      '@atlaskit/design-system/icon-label': 'warn',
      '@atlaskit/design-system/no-empty-icon-button-label': 'warn',
      '@atlaskit/design-system/no-unsafe-style-overrides': 'warn',
    },
  },
])
