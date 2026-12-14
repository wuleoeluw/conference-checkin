import withNuxt from './.nuxt/eslint.config.mjs'
import vueParser from 'vue-eslint-parser'
import tsParser from '@typescript-eslint/parser'

export default withNuxt({
  files: ['**/*.vue'],
  rules: {
    'vue/html-self-closing': 'off'
  },
  languageOptions: {
    parser: vueParser,
    parserOptions: {
      parser: tsParser,
      sourceType: 'module',
      ecmaVersion: 'latest',
      extraFileExtensions: ['.vue']
    }
  }
})
