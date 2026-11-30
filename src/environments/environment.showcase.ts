/**
 * SHOWCASE build (hosted demo site): a production build that ALSO accepts the demo accounts.
 * - demo usernames (see src/app/core/demo-accounts.ts) sign in to the sample data built into the app: no server call, nothing is written anywhere;
 * - every other username goes to the real production API below, exactly like the normal production build.
 * The normal production build (environment.ts + demo-accounts.prod.ts) keeps demo sign-in OFF.
 */
export const environment = {
  production: true,
  demo: true,
  apiUrl: 'https://api.cognecto.com/api',
  // shortcut: disabled until Boson ws_live is deployed in prod; restore 'wss://boson.cognecto.in/ws/live' once ready
  bosonWsUrl: '',
};
