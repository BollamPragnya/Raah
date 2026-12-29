// Integration tests: real PostgreSQL. Start one with `npm run db:local`, apply
// the schema (`npx prisma db push`) and point TEST_DATABASE_URL at it.
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  rootDir: 'src',
  testRegex: '.*\\.int-spec\\.ts$',
  testTimeout: 60000,
  moduleFileExtensions: ['js', 'json', 'ts'],
};
