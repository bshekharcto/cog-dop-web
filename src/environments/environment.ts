export const environment = {
  production: true,
  apiUrl: 'https://api.cognecto.com/api',
  bosonWsUrl: 'wss://telemetry.cognecto.com/ws/live',
  // Separate live-stream server. Share of browsers that use it, 0-100. 0 = nobody (original host only).
  bosonWsUrlNew: 'wss://live.cognecto.com/ws/live',
  bosonWsNewPercent: 100,
};
