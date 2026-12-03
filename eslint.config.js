import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'dev-dist/**/*', 'node_modules/**/*', 'public/**/*', 'android/**/*', '.github/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
