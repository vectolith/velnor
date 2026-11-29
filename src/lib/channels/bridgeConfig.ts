/**
 * Channel routing table and credential resolution for the Slack bridge.
 *
 * The bridge used to be single-tenant: one channel name constant, one
 * "velnor" Slack app token read straight out of the environment. It now routes
 * by name through BRIDGE_CHANNEL_MAP, defaults to #blud-agent, and reads the
 * blud app's credentials first (BLUD_*), falling back to the pre-rebrand
 * velnor names so an existing deployment keeps working during the switch.
 */

import type { VelnorState } from "../store";

export type BridgeRouteId = "agent" | "legacy";

export interface BridgeRoute {
  /** Slack channel (or channel id) this route posts into. */
  channel: string;
  /** Env var that can pin a channel id for this route without editing state. */
  channelEnvVar: string;
  /** What the route is for. */
  purpose: string;
}

/**
 * The routing map. A message is routed by route id, not by a display label:
 * "#blud-agent" is the agent route the bridge now posts to, and the old
 * "#velnor-agent" entry is kept deliberately as the fallback route.
 */
export const BRIDGE_CHANNEL_MAP: Record<BridgeRouteId, BridgeRoute> = {
  agent: {
    channel: "#blud-agent",
    channelEnvVar: "BLUD_SLACK_CHANNEL",
    purpose: "Blud agent replies, reminders and reposts",
  },
  legacy: {
    channel: "#velnor-agent",
    channelEnvVar: "SLACK_CHANNEL",
    purpose: "Pre-rebrand velnor channel, fallback only",
  },
};

export const DEFAULT_SLACK_CHANNEL = BRIDGE_CHANNEL_MAP.agent.channel;
export const LEGACY_SLACK_CHANNEL = BRIDGE_CHANNEL_MAP.legacy.channel;

/** True when the value is a route in the bridge's channel map. */
export function isBridgeChannel(value: string): boolean {
  const trimmed = (value || "").trim().toLowerCase();
  return Object.values(BRIDGE_CHANNEL_MAP).some((route) => route.channel.toLowerCase() === trimmed);
}

function envValue(name: string): string {
  return (process.env[name] || "").trim();
}

/**
 * BLUD_<NAME> wins, then VELNOR_<NAME>, then the legacy unprefixed name
 * (SLACK_BOT_TOKEN and friends). That ordering is what "wire the blud app's
 * token in place of velnor's" means in practice: the blud credential always
 * wins, the old one is only a fallback.
 */
export function bridgeEnv(name: string, legacyUnprefixed?: string): string {
  return (
    envValue("BLUD_" + name) ||
    envValue("VELNOR_" + name) ||
    (legacyUnprefixed ? envValue(legacyUnprefixed) : "")
  );
}

/** The Slack channel the bridge posts into. State wins, then env, then the map. */
export function resolveSlackChannel(state: VelnorState): string {
  const configured = (state.config?.slackChannel || "").trim();
  if (configured) return configured;
  const fromEnv =
    envValue(BRIDGE_CHANNEL_MAP.agent.channelEnvVar) ||
    envValue("VELNOR_" + BRIDGE_CHANNEL_MAP.agent.channelEnvVar) ||
    envValue(BRIDGE_CHANNEL_MAP.legacy.channelEnvVar);
  return fromEnv || DEFAULT_SLACK_CHANNEL;
}

/**
 * Slack accepts either a channel name (#general) or an id (C0123456789).
 * Anything else would be rejected by the API later, so refuse it at the edge.
 */
export function isValidSlackChannel(value: string): boolean {
  const trimmed = (value || "").trim();
  return /^#[a-z0-9][a-z0-9._-]{0,79}$/i.test(trimmed) || /^[CG][A-Z0-9]{6,}$/.test(trimmed);
}

/** The bot token the bridge posts with: settings first, then the blud app's. */
export function resolveSlackBotToken(config?: Record<string, unknown>): string {
  const configured = typeof config?.slackBotToken === "string" ? config.slackBotToken.trim() : "";
  return configured || bridgeEnv("SLACK_BOT_TOKEN", "SLACK_BOT_TOKEN");
}

/** The signing secret the bridge verifies inbound Slack requests with. */
export function resolveSlackSigningSecret(config?: Record<string, unknown>): string {
  const configured = typeof config?.slackSigningSecret === "string" ? config.slackSigningSecret.trim() : "";
  return configured || bridgeEnv("SLACK_SIGNING_SECRET", "SLACK_SIGNING_SECRET");
}
