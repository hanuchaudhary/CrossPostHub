import { Hono } from "hono";
import { z } from "zod";

import { disabledProviders } from "../../lib/platforms";
import { PROVIDER_IDS } from "../../modules/post/providers";
import { type AppEnv, dbFor } from "../shared";

const app = new Hono<AppEnv>();

app.get("/", async (c) => {
  const disabled = await disabledProviders(dbFor(c));
  return c.json({
    platforms: PROVIDER_IDS.map((provider) => ({
      provider,
      enabled: !disabled.includes(provider),
    })),
  });
});

app.put("/:provider", async (c) => {
  const provider = z.enum(PROVIDER_IDS).parse(c.req.param("provider"));
  const { enabled } = z
    .object({ enabled: z.boolean() })
    .parse(await c.req.json());
  await dbFor(c).platformSetting.upsert({
    where: { provider },
    create: { provider, enabled },
    update: { enabled },
  });
  return c.json({ success: true });
});

export default app;
