import assert from "node:assert/strict";
import test from "node:test";
import {
  BRIDGE_CHANNEL_MAP,
  DEFAULT_SLACK_CHANNEL,
  DEFAULT_STATE,
  isBridgeChannel,
  isValidSlackChannel,
  LEGACY_SLACK_CHANNEL,
  resolveSlackBotToken,
  resolveSlackChannel,
} from "../src/lib/store";
import type { VelnorState } from "../src/lib/store";

// The suite must not depend on how the machine running it is configured: an
// ambient channel/token would otherwise leak into the default-resolution tests.
delete process.env.SLACK_CHANNEL;
delete process.env.BLUD_SLACK_CHANNEL;
delete process.env.VELNOR_SLACK_CHANNEL;
delete process.env.BLUD_SLACK_BOT_TOKEN;
delete process.env.VELNOR_SLACK_BOT_TOKEN;
delete process.env.SLACK_BOT_TOKEN;

function stateWith(channel?: string): VelnorState {
  return { ...structuredClone(DEFAULT_STATE), config: { ...DEFAULT_STATE.config, slackChannel: channel } };
}

test("the bridge routes #blud-agent by default and keeps #velnor-agent as the legacy route", () => {
  assert.equal(BRIDGE_CHANNEL_MAP.agent.channel, "#blud-agent");
  assert.equal(BRIDGE_CHANNEL_MAP.legacy.channel, "#velnor-agent");
  assert.equal(DEFAULT_SLACK_CHANNEL, "#blud-agent");
  assert.equal(LEGACY_SLACK_CHANNEL, "#velnor-agent");
  assert.equal(isBridgeChannel("#blud-agent"), true);
  assert.equal(isBridgeChannel("#velnor-agent"), true);
  assert.equal(isBridgeChannel("#random"), false);
});

test("the default Slack channel is the agent's own channel", () => {
  assert.equal(resolveSlackChannel(stateWith()), "#blud-agent");
});

test("a configured channel overrides the default", () => {
  assert.equal(resolveSlackChannel(stateWith("#ops-alerts")), "#ops-alerts");
  assert.equal(resolveSlackChannel(stateWith("C0123456789")), "C0123456789");
});

test("an empty or whitespace-only override falls back instead of posting nowhere", () => {
  assert.equal(resolveSlackChannel(stateWith("")), "#blud-agent");
  assert.equal(resolveSlackChannel(stateWith("   ")), "#blud-agent");
});

test("the deployment can pin the channel by environment, and state still wins", () => {
  try {
    process.env.BLUD_SLACK_CHANNEL = "C0CFWLMSP9V";
    assert.equal(resolveSlackChannel(stateWith()), "C0CFWLMSP9V");
    assert.equal(resolveSlackChannel(stateWith("#ops-alerts")), "#ops-alerts");

    // the pre-rebrand pin still resolves when the blud variable is unset
    delete process.env.BLUD_SLACK_CHANNEL;
    process.env.SLACK_CHANNEL = "C0CFWLMSP9V";
    assert.equal(resolveSlackChannel(stateWith()), "C0CFWLMSP9V");

    process.env.SLACK_CHANNEL = "  ";
    assert.equal(resolveSlackChannel(stateWith()), "#blud-agent");
  } finally {
    delete process.env.BLUD_SLACK_CHANNEL;
    delete process.env.SLACK_CHANNEL;
  }
});

test("the blud app token is preferred, with the velnor token only as fallback", () => {
  try {
    process.env.SLACK_BOT_TOKEN = "xoxb-legacy-unprefixed";
    assert.equal(resolveSlackBotToken(), "xoxb-legacy-unprefixed");

    process.env.VELNOR_SLACK_BOT_TOKEN = "xoxb-velnor";
    assert.equal(resolveSlackBotToken(), "xoxb-velnor");

    process.env.BLUD_SLACK_BOT_TOKEN = "xoxb-blud";
    assert.equal(resolveSlackBotToken(), "xoxb-blud");

    // settings still win over every env var
    assert.equal(resolveSlackBotToken({ slackBotToken: "xoxb-settings" }), "xoxb-settings");
  } finally {
    delete process.env.SLACK_BOT_TOKEN;
    delete process.env.VELNOR_SLACK_BOT_TOKEN;
    delete process.env.BLUD_SLACK_BOT_TOKEN;
  }
});

test("channel validation accepts names and ids, and rejects what Slack would reject", () => {
  for (const good of ["#blud-agent", "#velnor-agent", "#ops_alerts", "#eng-team.v2", "C0123456789", "G0123ABCDEF"]) {
    assert.equal(isValidSlackChannel(good), true, `${good} should be accepted`);
  }
  for (const bad of ["blud-agent", "#", "#has space", "@user", "C12", "", "#" + "x".repeat(90)]) {
    assert.equal(isValidSlackChannel(bad), false, `${bad} should be rejected`);
  }
});
