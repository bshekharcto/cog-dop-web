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
  bosonWsUrl: 'wss://telemetry.cognecto.com/ws/live',
  // Separate live-stream host + gradual rollout (see src/app/data/boson-ws-url.ts). 0 = nobody uses it unless they set localStorage bosonWs=new.
  bosonWsUrlNew: 'wss://live.cognecto.com/ws/live',
  bosonWsNewPercent: 100,
};
