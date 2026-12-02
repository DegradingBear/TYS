import { defineConfig } from 'drizzle-kit'

// Used only by `npm run db:generate` to turn src/main/db/schema.ts into SQL migrations
// in ./drizzle. The app itself applies those migrations at startup (src/main/db/client.ts).
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/main/db/schema.ts',
  out: './drizzle'
})
