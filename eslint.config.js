import tseslint from "typescript-eslint";
import hooks from "eslint-plugin-react-hooks";

export default tseslint.config(
  { ignores: ["**/dist/**", ".claude/**", "**/node_modules/**", "playwright-report/**", "test-results/**"] },
  ...tseslint.configs.recommended,
  { files: ["apps/web/**/*.{ts,tsx}"], plugins: { "react-hooks": hooks }, rules: { "react-hooks/rules-of-hooks": "error", "react-hooks/exhaustive-deps": "error" } },
  {
    // The rules engine must stay deterministic: time and randomness are passed in.
    files: ["packages/core/src/**/*.ts"],
    rules: {
      "no-restricted-properties": ["error", { object: "Date", property: "now" }, { object: "Math", property: "random" }],
      "no-restricted-globals": ["error", "setTimeout", "setInterval", "performance", "fetch"],
    },
  },
);
