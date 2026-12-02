/**
 * Dois projetos de teste:
 * - unit: domínio, aplicação e infraestrutura em Node puro, com SQLite real (node:sqlite).
 * - ui: componentes e telas com o preset jest-expo.
 */
const shared = {
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
  setupFiles: ['<rootDir>/tests/support/setupEnv.js'],
};

module.exports = {
  projects: [
    {
      ...shared,
      displayName: 'unit',
      testEnvironment: 'node',
      testMatch: ['**/tests/unit/**/*.test.ts', '**/tests/integration/**/*.test.ts', '**/tests/resilience/**/*.test.ts'],
      transform: { '^.+\.[jt]sx?$': ['babel-jest', { presets: ['babel-preset-expo'] }] },
    },
    {
      ...shared,
      displayName: 'ui',
      preset: 'jest-expo',
      testMatch: ['**/tests/ui/**/*.test.tsx'],
    },
  ],
};
