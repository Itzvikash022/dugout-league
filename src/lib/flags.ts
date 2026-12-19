/**
 * Central feature flags for offline / MongoDB-only mode.
 * External APIs (Cricsheet, OAuth, SMTP, Web Push) are disabled by default
 * and can be re-enabled purely via environment variables.
 */
export function isMatchDataEnabled(): boolean {
  return process.env.MATCH_DATA_ENABLED === "true" || process.env.MATCH_DATA_ENABLED === "1";
}

export function isPushEnabled(): boolean {
  return process.env.PUSH_ENABLED === "true" || process.env.PUSH_ENABLED === "1";
}

export function isOAuthEnabled(): boolean {
  return process.env.OAUTH_ENABLED === "true" || process.env.OAUTH_ENABLED === "1";
}

export function isSmtpEnabled(): boolean {
  return process.env.SMTP_ENABLED === "true" || process.env.SMTP_ENABLED === "1";
}

export function getSeasonStartDate(): string {
  return process.env.SEASON_START_DATE?.trim() || "2027-03-27";
}

export function getSeasonStatus(): { dataStatus: "PENDING" | "LIVE"; seasonStartDate: string } {
  return {
    dataStatus: isMatchDataEnabled() ? "LIVE" : "PENDING",
    seasonStartDate: getSeasonStartDate(),
  };
}
