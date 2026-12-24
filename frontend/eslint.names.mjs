import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';

/** Catches a used but never imported name, which the build lets through and the browser crashes on. */
export default [{
  files: ['src/**/*.{js,jsx}'],
  plugins: { 'react-hooks': reactHooks },
  languageOptions: {
    ecmaVersion: 2024,
    sourceType: 'module',
    parserOptions: { ecmaFeatures: { jsx: true } },
    globals: { ...globals.browser, ...globals.node },
  },
  linterOptions: { reportUnusedDisableDirectives: false },
  rules: { 'no-undef': 'error' },
}];
