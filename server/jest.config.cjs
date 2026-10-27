module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  testMatch: ['<rootDir>/src/**/*.test.ts'],
  moduleNameMapper: {
    '^@exam-system/shared$': '<rootDir>/../packages/shared/src/index.ts',
  },
  testTimeout: 120000,
  clearMocks: true,
};
