/** `ng serve`: cog-core-api running on this PC (same address the Beta web app uses in development). */
export const environment = {
  production: false,
  apiUrl: 'http://localhost:8080/api',
  /** Set to false to connect to cog-core-api; true to run in self-contained demo mock mode */
  useMock: true,
};
