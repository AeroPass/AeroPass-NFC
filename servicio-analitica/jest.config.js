/** Pruebas unitarias: no requieren MySQL. Las de integración (*.it-spec.ts) se ejecutan con `npm run test:integracion`. */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  testMatch: ['**/src/**/*.spec.ts'],
  collectCoverageFrom: ['src/**/*.ts', '!src/main.ts', '!src/**/*.module.ts'],
};
