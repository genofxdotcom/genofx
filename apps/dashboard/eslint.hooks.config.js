// Minimal lint that CI enforces: ONLY the rule whose violation white-screens the app.
//   react-hooks/rules-of-hooks  — a hook after an early `return` throws "Rendered more/fewer hooks than during
//   the previous render" the moment the early-return condition flips (loading → loaded, session expiry, …).
// The full `npm run lint` has a large pre-existing backlog (no-explicit-any …), so it can't gate deploys yet;
// this one is at zero and must stay there.
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist"] },
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: { parser: tseslint.parser },
    plugins: { "react-hooks": reactHooks },
    linterOptions: { reportUnusedDisableDirectives: false },
    rules: { "react-hooks/rules-of-hooks": "error" },
  },
);
