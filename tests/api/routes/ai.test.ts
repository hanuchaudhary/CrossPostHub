import { expect, spyOn, test } from "bun:test";

import Anthropic from "../../../apps/api/node_modules/@anthropic-ai/sdk/index.mjs";
import ai from "../../../apps/api/src/routes/ai";
import { harness, isolate, json } from "../support";

isolate();
process.env.ANTHROPIC_BASE_URL = "http://127.0.0.1:9";

function reply(
  captions: Record<string, string>,
  stop_reason: Anthropic.StopReason = "end_turn"
) {
  return {
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: "claude-haiku-5-5",
    stop_reason,
    stop_details: null,
    content: [{ type: "text", text: JSON.stringify(captions) }],
    usage: { input_tokens: 1, output_tokens: 1 },
  } as unknown as Anthropic.Message;
}

function ready(planId: string | null = "pro", used = 0) {
  const h = harness(ai, "/ai");
  h.env.ANTHROPIC_API_KEY = "test-key";
  h.db.subscription.findFirst.mockResolvedValue(planId ? { planId } : null);
  h.db.aiUsage.count.mockResolvedValue(used);
  h.db.aiUsage.create.mockResolvedValue({});
  const create = spyOn(Anthropic.Messages.prototype, "create");
  return { h, create };
}

const body = {
  text: "Launching our new app today!",
  platforms: ["twitter", "linkedin"],
};
const ask = (h: ReturnType<typeof ready>["h"], input: unknown = body) =>
  h.request("/ai/captions", json(input));

test("ai captions requires a session", async () => {
  const h = harness(ai, "/ai", false);
  expect((await h.request("/ai/captions", json(body))).status).toBe(401);
});

test("ai captions validates text and platforms", async () => {
  const { h, create } = ready();
  for (const input of [
    { ...body, text: "" },
    { ...body, text: "x".repeat(5001) },
    { ...body, platforms: [] },
    { ...body, platforms: ["myspace"] },
    { ...body, platforms: ["twitter", "twitter"] },
  ])
    expect((await ask(h, input)).status).toBe(400);
  expect(create).not.toHaveBeenCalled();
});

test("ai captions returns 503 when the key is missing", async () => {
  const { h, create } = ready();
  h.env.ANTHROPIC_API_KEY = undefined;
  expect((await ask(h)).status).toBe(503);
  expect(create).not.toHaveBeenCalled();
});

test("ai captions is not on the free plan and stops at the monthly limit", async () => {
  const free = ready(null);
  expect((await ask(free.h)).status).toBe(403);
  expect(free.create).not.toHaveBeenCalled();
  const pro = ready("pro", 100);
  expect((await ask(pro.h)).status).toBe(403);
  expect(pro.create).not.toHaveBeenCalled();
  expect(pro.h.db.aiUsage.count.mock.calls[0]![0].where.userId).toBe("user-1");
});

test("ai captions returns one caption per platform and counts the request", async () => {
  const { h, create } = ready("premium", 499);
  create.mockResolvedValue(
    reply({ twitter: "New app!", linkedin: "We launched our new app." })
  );
  const response = await ask(h);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    captions: { twitter: "New app!", linkedin: "We launched our new app." },
    dropped: [],
  });
  const params = create.mock.calls[0]![0] as Anthropic.MessageCreateParams;
  expect(params.model).toBe("claude-haiku-5-5");
  expect(params.output_config?.effort).toBe("low");
  const schema = params.output_config?.format?.schema as {
    required: string[];
    additionalProperties: boolean;
  };
  expect(schema.required).toEqual(["twitter", "linkedin"]);
  expect(schema.additionalProperties).toBe(false);
  expect(params).not.toHaveProperty("temperature");
  expect(h.db.aiUsage.create).toHaveBeenCalledWith({
    data: { userId: "user-1" },
  });
});

test("ai captions drops a caption that is over the platform limit", async () => {
  const { h, create } = ready();
  create.mockResolvedValue(
    reply({ twitter: "x".repeat(281), linkedin: "Fine." })
  );
  expect(await (await ask(h)).json()).toEqual({
    captions: { linkedin: "Fine." },
    dropped: ["twitter"],
  });
});

for (const stop of ["refusal", "max_tokens"] as const) {
  test(`ai captions treats a ${stop} stop as an error and does not count it`, async () => {
    const { h, create } = ready();
    create.mockResolvedValue(reply({}, stop));
    const response = await ask(h);
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(h.db.aiUsage.create).not.toHaveBeenCalled();
  });
}

test("ai captions maps upstream errors and does not count them", async () => {
  const { h, create } = ready();
  create.mockRejectedValue(
    new Anthropic.InternalServerError(500, undefined, "boom", new Headers())
  );
  expect((await ask(h)).status).toBe(502);
  create.mockRejectedValue(
    new Anthropic.RateLimitError(429, undefined, "slow down", new Headers())
  );
  expect((await ask(h)).status).toBe(503);
  expect(h.db.aiUsage.create).not.toHaveBeenCalled();
});
