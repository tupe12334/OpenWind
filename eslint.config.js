import js from "@eslint/js";
import tsPlugin from "@typescript-eslint/eslint-plugin";
import tsParser from "@typescript-eslint/parser";
import agentRecommendedIncremental from "eslint-config-agent/recommended-incremental";
import globals from "globals";

/**
 * ESLint flat config.
 *
 * CRITICAL: The import boundary rules here enforce the platform's dependency
 * rule. Violations are errors, not warnings. They will fail CI.
 *
 * Rule summary:
 *   modules/* → cannot import from other modules/*
 *   packages/* → cannot import from apps/* or modules/*
 *   apps/* → cannot import from other apps/*
 *   All code → no direct process.env (use @platform/config)
 *   All code → no 'any' type (use unknown + type guards)
 *
 * The shared `eslint-config-agent` ruleset is layered in first, in its
 * `recommended-incremental` (relaxed, warn-level) form: it reports the shared
 * backlog without failing a lint run. Every platform-specific layer below it
 * is applied afterwards, so the boundary, security and TypeScript rules in
 * this file keep their error severity and still fail the build.
 */

/**
 * Test and build-tool files, which are deliberately excluded from the
 * per-package tsconfigs (see the test layer at the bottom of this file).
 * The shared ruleset turns on type-aware rules, so it is scoped off these
 * files until a tsconfig covers them.
 */
const UNTYPED_FILES = [
  "**/*.test.ts",
  "**/*.spec.ts",
  "tests/**/*.ts",
  "**/vitest.config.ts",
];

/**
 * A flat-config block whose only key (besides `name`) is `ignores` is a
 * *global* ignore: it drops files from the run entirely. Such a block must be
 * passed through untouched — adding UNTYPED_FILES to it would stop ESLint
 * reading those files at all, instead of just skipping the shared ruleset.
 *
 * @param {import('eslint').Linter.FlatConfig} layer
 * @returns {boolean}
 */
function isGlobalIgnores(layer) {
  if (!layer.ignores) {
    return false;
  }
  return Object.keys(layer).every((key) => key === "ignores" || key === "name");
}

/** @type {import('eslint').Linter.FlatConfig[]} */
export default [
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/coverage/**",
      "**/.next/**",
      "**/build/**",
    ],
  },

  // ─── Shared ruleset (warn-level during adoption) ──────────────────────────
  ...agentRecommendedIncremental.map((layer) =>
    isGlobalIgnores(layer)
      ? layer
      : { ...layer, ignores: [...(layer.ignores ?? []), ...UNTYPED_FILES] }
  ),

  // ─── Base JS rules ────────────────────────────────────────────────────────
  js.configs.recommended,

  // ─── TypeScript rules ─────────────────────────────────────────────────────
  {
    files: ["**/*.ts", "**/*.tsx"],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        // The shared config enables `projectService`, which supersedes
        // `project` — setting both is a parse error.
        tsconfigRootDir: import.meta.dirname,
      },
      globals: {
        ...globals.node,
        ...globals.browser,
      },
    },
    rules: {
      // ── TypeScript strictness ──────────────────────────────────────────
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unsafe-assignment": "error",
      "@typescript-eslint/no-unsafe-member-access": "error",
      "@typescript-eslint/no-unsafe-call": "error",
      "@typescript-eslint/no-unsafe-return": "error",
      "@typescript-eslint/no-unsafe-argument": "error",
      "@typescript-eslint/explicit-function-return-type": ["error", {
        allowExpressions: true,
        allowTypedFunctionExpressions: true,
        allowHigherOrderFunctions: true,
      }],
      "@typescript-eslint/consistent-type-imports": ["error", {
        prefer: "type-imports",
        fixStyle: "separate-type-imports",
      }],
      "@typescript-eslint/no-import-type-side-effects": "error",
      "@typescript-eslint/no-unused-vars": ["error", {
        argsIgnorePattern: "^_",
        varsIgnorePattern: "^_",
        caughtErrorsIgnorePattern: "^_",
      }],
      "@typescript-eslint/require-await": "error",
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
      "@typescript-eslint/await-thenable": "error",
      "@typescript-eslint/no-unnecessary-condition": "error",
      "@typescript-eslint/prefer-nullish-coalescing": "error",
      "@typescript-eslint/prefer-optional-chain": "error",
      "@typescript-eslint/no-non-null-assertion": "error",

      // ── General quality ───────────────────────────────────────────────
      // Disabled in favour of @typescript-eslint/no-unused-vars (which
      // understands TypeScript type-only parameter names and has the
      // correct argsIgnorePattern config).
      "no-unused-vars": "off",
      "no-console": ["error", { allow: ["warn", "error"] }],
      "no-debugger": "error",
      "prefer-const": "error",
      "no-var": "error",
      eqeqeq: ["error", "always"],
    },
  },

  // ─── Boundary rules: modules/* ────────────────────────────────────────────
  {
    files: ["modules/**/*.ts", "modules/**/*.tsx"],
    rules: {
      // modules cannot import from other modules
      "no-restricted-imports": ["error", {
        patterns: [
          {
            group: ["@modules/*"],
            message:
              "Modules cannot import from other modules. Use the event bus or entity engine relations API instead.",
          },
        ],
      }],
    },
  },

  // ─── Boundary rules: packages/* ──────────────────────────────────────────
  {
    files: ["packages/**/*.ts", "packages/**/*.tsx"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [
          {
            group: ["@platform/app-*", "../../apps/*", "../../../apps/*"],
            message: "Packages cannot import from apps.",
          },
          {
            group: ["@modules/*"],
            message: "Packages cannot import from modules.",
          },
        ],
      }],
    },
  },

  // ─── Boundary rules: packages/entity-engine ──────────────────────────────
  {
    files: ["packages/entity-engine/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [
          {
            group: ["@platform/workflow-engine", "@platform/automation-engine"],
            message:
              "entity-engine cannot import from workflow-engine or automation-engine (dependency flows downward only).",
          },
        ],
      }],
    },
  },

  // ─── Boundary rules: packages/workflow-engine ────────────────────────────
  {
    files: ["packages/workflow-engine/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [
          {
            group: ["@platform/automation-engine"],
            message:
              "workflow-engine cannot import from automation-engine (dependency flows downward only).",
          },
        ],
      }],
    },
  },

  // ─── Security: no direct process.env ─────────────────────────────────────
  {
    files: ["apps/**/*.ts", "packages/**/*.ts", "modules/**/*.ts"],
    ignores: ["packages/config/**/*.ts", "**/*.test.ts", "**/*.spec.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "MemberExpression[object.name='process'][property.name='env']",
          message:
            "Do not read process.env directly. Import from @platform/config instead.",
        },
      ],
    },
  },

  // ─── Tests: relaxed rules + disable type-checked rules ───────────────────
  // Test files are excluded from the per-package tsconfigs (they're compiled by
  // vitest, not tsc). Disabling type-checked rules avoids "file not in project"
  // errors while still linting test code for obvious mistakes.
  {
    files: UNTYPED_FILES,
    // The shared ruleset is what registers `@typescript-eslint` everywhere
    // else, and it is scoped off these files — so register the plugin here or
    // the rules below silently do nothing.
    plugins: { "@typescript-eslint": tsPlugin },
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        // Opt out of type-aware linting. `projectService` has to be turned off
        // alongside `project`, or the shared config's project service still
        // tries to resolve these files and fails.
        project: false,
        projectService: false,
      },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/explicit-function-return-type": "off",
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-call": "off",
      "@typescript-eslint/no-unsafe-return": "off",
      "@typescript-eslint/no-unsafe-argument": "off",
      "@typescript-eslint/no-unnecessary-condition": "off",
      "@typescript-eslint/require-await": "off",
      "@typescript-eslint/no-floating-promises": "off",
      "@typescript-eslint/no-misused-promises": "off",
      "@typescript-eslint/await-thenable": "off",
      "@typescript-eslint/prefer-nullish-coalescing": "off",
      "@typescript-eslint/prefer-optional-chain": "off",
      "@typescript-eslint/no-non-null-assertion": "off",
      "no-restricted-imports": "off",
    },
  },
];
