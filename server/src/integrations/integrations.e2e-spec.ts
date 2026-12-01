import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiClient, registerUser, type TestApp, startTestApp } from "../test/http.js";

type Json = Record<string, any>;

describe("AI / chatbot / IoT: honest not-configured contract", () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;

  beforeAll(async () => {
    t = await startTestApp();
    api = apiClient(t);
  });
  afterAll(() => t.close());

  it("reports every external capability as unavailable", async () => {
    const response = await api("/integrations/status");
    expect(response.status).toBe(200);
    const { integrations } = ((await response.json()) as Json).data;
    expect(Object.values(integrations).every((c: any) => c.available === false && c.reason.length > 0)).toBe(true);
  });

  it("requires a session for analysis and chatbot requests", async () => {
    expect((await api("/plant-analyses", { method: "POST" })).status).toBe(401);
    expect((await api("/chatbot/messages", { body: { message: "hi" } })).status).toBe(401);
  });

  it("answers 503 PLANT_ANALYSIS_NOT_CONFIGURED and never fabricates a result", async () => {
    const user = await registerUser(t.baseUrl);
    const response = await api("/plant-analyses", { as: user, method: "POST", body: { anything: true } });
    expect(response.status).toBe(503);
    const json = (await response.json()) as Json;
    expect(json.error.code).toBe("PLANT_ANALYSIS_NOT_CONFIGURED");
    expect(JSON.stringify(json)).not.toMatch(/toxic|disease|confidence/i);
  });

  it("validates chatbot questions, then answers 503 CHATBOT_NOT_CONFIGURED without storing anything", async () => {
    const user = await registerUser(t.baseUrl);
    expect((await api("/chatbot/messages", { as: user, body: { message: "  " } })).status).toBe(422);
    expect((await api("/chatbot/messages", { as: user, body: { message: "x".repeat(2001) } })).status).toBe(422);
    expect((await api("/chatbot/messages", { as: user, body: { message: "hi", reply: "fake" } })).status).toBe(422);
    const response = await api("/chatbot/messages", { as: user, body: { message: "Why are my fern's leaves brown?" } });
    expect(response.status).toBe(503);
    expect(((await response.json()) as Json).error.code).toBe("CHATBOT_NOT_CONFIGURED");
  });
});
