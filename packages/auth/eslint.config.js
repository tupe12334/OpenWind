import recommendedIncremental from 'eslint-config-agent/recommended-incremental'

// Warn-level on-ramp: the shared ruleset reports its full backlog but does not
// fail `turbo run lint`. Promote to `eslint-config-agent/recommended` once the
// warnings here are cleared.
export default [
  { ignores: ['dist/**', 'coverage/**'] },
  ...recommendedIncremental,
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          // Test files are excluded from tsconfig.json (vitest compiles them,
          // not tsc), so the project service has no program for them.
          allowDefaultProject: ['eslint.config.js', 'src/*.test.ts'],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
]
