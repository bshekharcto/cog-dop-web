/** One demo user in the guide shown on the demo site's login page (data in demo-guide.ts; empty stand-in in production builds). */
export interface DemoGuideEntry {
  username: string;
  title: string;
  /** What this person sees. */
  sees: string;
  /** What this person can do. */
  can: string;
  /** Where to click first. */
  tryFirst: string;
}
