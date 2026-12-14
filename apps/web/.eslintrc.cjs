/* eslint-env node */
module.exports = {
  root: true,
  extends: ["next/core-web-vitals", "next/typescript"],
  rules: {
    // surgical changes — block drive-by `any`s.
    "@typescript-eslint/no-explicit-any": "error",
    "@typescript-eslint/consistent-type-imports": "warn",
    // Allow `_`-prefixed args / vars to be unused — used for required-by-API
    // callback signatures (e.g., Drizzle's pgTable second-arg config callback
    // when no table.* references are needed).
    "@typescript-eslint/no-unused-vars": [
      "error",
      {
        argsIgnorePattern: "^_",
        varsIgnorePattern: "^_",
        caughtErrorsIgnorePattern: "^_",
      },
    ],
  },
};
