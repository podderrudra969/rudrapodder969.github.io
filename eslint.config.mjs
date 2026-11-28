import firebaseRulesPlugin from "@firebase/eslint-plugin-security-rules";

export default [
  {
    ignores: ["dist/**/*", "node_modules/**/*", "src/**/*", "components/**/*", "server.ts"],
  },
  firebaseRulesPlugin.configs["flat/recommended"],
];
