module.exports = {
  rootDir: "..",
  testEnvironment: "node",
  transform: {
    "^.+\\.(ts|tsx)$": "ts-jest",
  },
  moduleFileExtensions: ["js", "ts"],
  collectCoverageFrom: ["src/**/*.ts"],
  testMatch: ["**/tests/unit/**/(*.)+(spec|test).+(ts|tsx|js)"],
  clearMocks: true,
  setupFilesAfterEnv: ["reflect-metadata"],
};
