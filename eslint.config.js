import reactHooks from 'eslint-plugin-react-hooks';
import jsxA11y from 'eslint-plugin-jsx-a11y-x';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'spec', 'review'] },
  ...tseslint.configs.recommended,
  reactHooks.configs.flat['recommended-latest'],
  { files: ['src/**/*.tsx'], ...(jsxA11y.flatConfigs ?? jsxA11y.configs).recommended },
  {
    files: ['src/**'],
    rules: {
      // The token, a record's values and filled labels stay out of the console.
      'no-console': 'error',
      'no-eval': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: 'Stored text is shown as text.',
        },
      ],
    },
  },
);
