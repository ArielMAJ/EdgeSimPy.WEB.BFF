module.exports = {
  rootDir: "..",
  testEnvironment: "node",
  transform: {
    "^.+\\.(ts|tsx)$": "ts-jest",
  },
  moduleFileExtensions: ["js", "ts"],
  collectCoverageFrom: ["src/**/*.ts"],
  testMatch: ["**/tests/unit/**/(*.)+(spec|test).+(ts|tsx|js)"],
  // The build has a copy of the tests
  modulePathIgnorePatterns: ["<rootDir>/dist/"],
  clearMocks: true,
  setupFilesAfterEnv: ["reflect-metadata"],
};
