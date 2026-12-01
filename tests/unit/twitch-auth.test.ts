import { describe, expect, it, vi } from "vitest";
import { ProviderUnavailableError } from "../../src/services/providers/catalog-provider.js";
import { TwitchAppTokenManager } from "../../src/services/providers/twitch-auth.js";

function tokenResponse(token: string, expiresIn = 3600) {
  return new Response(JSON.stringify({ access_token: token, expires_in: expiresIn, token_type: "bearer" }));
}

describe("TwitchAppTokenManager", () => {
  it("reaproveita o token enquanto ele for válido", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => tokenResponse("t1"));
    const manager = new TwitchAppTokenManager({ clientId: "id", clientSecret: "secret", timeoutMs: 1000, fetchFn });

    expect(await manager.getToken()).toBe("t1");
    expect(await manager.getToken()).toBe("t1");
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("faz uma única requisição para chamadas simultâneas", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => tokenResponse("t1"));
    const manager = new TwitchAppTokenManager({ clientId: "id", clientSecret: "secret", timeoutMs: 1000, fetchFn });

    await Promise.all([manager.getToken(), manager.getToken(), manager.getToken()]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("renova o token antes de expirar", async () => {
    let now = 0;
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(tokenResponse("t1", 120))
      .mockResolvedValueOnce(tokenResponse("t2", 120));
    const manager = new TwitchAppTokenManager({
      clientId: "id",
      clientSecret: "secret",
      timeoutMs: 1000,
      fetchFn,
      now: () => now,
    });

    expect(await manager.getToken()).toBe("t1");
    now = 61_000;
    expect(await manager.getToken()).toBe("t2");
  });

  it("envia as credenciais no corpo com grant client_credentials", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => tokenResponse("t1"));
    const manager = new TwitchAppTokenManager({ clientId: "id", clientSecret: "secret", timeoutMs: 1000, fetchFn });

    await manager.getToken();

    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe("https://id.twitch.tv/oauth2/token");
    expect(String(init?.body)).toBe("client_id=id&client_secret=secret&grant_type=client_credentials");
  });

  it("falha sem expor o client secret", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => new Response("bad", { status: 400 }));
    const manager = new TwitchAppTokenManager({ clientId: "id", clientSecret: "super-secret", timeoutMs: 1000, fetchFn });

    const error = await manager.getToken().catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ProviderUnavailableError);
    expect((error as Error).message).not.toContain("super-secret");
  });
});
