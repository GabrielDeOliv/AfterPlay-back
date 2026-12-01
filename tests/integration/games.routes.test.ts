import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app.js";
import type { GameDetailsResponse, GameSearchResponse } from "../../src/types/game.types.js";
import { ExternalServiceError } from "../../src/utils/app-error.js";

const searchResponse: GameSearchResponse = {
  items: [],
  page: 1,
  pageSize: 20,
  hasMore: false,
  unavailableSources: [],
};

function createTestApp(overrides: Partial<{ search: unknown; getDetails: unknown; getTrending: unknown; getTopRated: unknown; getRecentReleases: unknown }> = {}) {
  const service = {
    getTrending: vi.fn(async () => ({ featured: null, items: [] })),
    getTopRated: vi.fn(async () => ({ items: [] })),
    getRecentReleases: vi.fn(async () => ({ items: [], page: 1, hasMore: false })),
    search: vi.fn(async () => searchResponse),
    getDetails: vi.fn(async () => ({ name: "Elden Ring" }) as GameDetailsResponse),
    ...overrides,
  };
  const app = createApp({
    corsOrigins: ["http://localhost:5173"],
    gameCatalogService: service as never,
  });
  return { app, service };
}

describe("GET /api/v1/games/search", () => {
  it("busca jogos pelo termo informado", async () => {
    const { app, service } = createTestApp();

    const response = await request(app).get("/api/v1/games/search").query({ q: "  elden  ", page: "2" });

    expect(response.status).toBe(200);
    expect(response.body).toEqual(searchResponse);
    expect(service.search).toHaveBeenCalledWith("elden", 2);
  });

  it("rejeita termos curtos demais", async () => {
    const { app, service } = createTestApp();

    const response = await request(app).get("/api/v1/games/search").query({ q: "a" });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    expect(service.search).not.toHaveBeenCalled();
  });

  it("rejeita página inválida", async () => {
    const { app } = createTestApp();
    const response = await request(app).get("/api/v1/games/search").query({ q: "zelda", page: "0" });
    expect(response.status).toBe(400);
  });

  it("responde 503 quando o catálogo externo está indisponível", async () => {
    const { app } = createTestApp({
      search: vi.fn(async () => {
        throw new ExternalServiceError();
      }),
    });

    const response = await request(app).get("/api/v1/games/search").query({ q: "zelda" });

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe("EXTERNAL_SERVICE_UNAVAILABLE");
  });
});

describe("GET /api/v1/games/trending", () => {
  it("retorna o destaque e a lista em alta", async () => {
    const { app, service } = createTestApp();

    const response = await request(app).get("/api/v1/games/trending");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ featured: null, items: [] });
    expect(service.getTrending).toHaveBeenCalledWith(1);
    await request(app).get("/api/v1/games/trending").query({ page: "3" });
    expect(service.getTrending).toHaveBeenCalledWith(3);
    expect((await request(app).get("/api/v1/games/trending").query({ page: "0" })).status).toBe(400);
  });
});

describe("GET /api/v1/games/recent", () => {
  it("retorna os lançamentos recentes paginados", async () => {
    const { app, service } = createTestApp();

    const response = await request(app).get("/api/v1/games/recent").query({ page: "2" });

    expect(response.status).toBe(200);
    expect(service.getRecentReleases).toHaveBeenCalledWith(2);
  });
});

describe("GET /api/v1/games/top-rated", () => {
  it("retorna os jogos mais bem avaliados", async () => {
    const { app, service } = createTestApp();

    const response = await request(app).get("/api/v1/games/top-rated");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ items: [] });
    expect(service.getTopRated).toHaveBeenCalledWith(1);
    await request(app).get("/api/v1/games/top-rated").query({ page: "2" });
    expect(service.getTopRated).toHaveBeenCalledWith(2);
  });
});

describe("GET /api/v1/games/:source/:externalId", () => {
  it("retorna os detalhes do jogo pela IGDB ou pela RAWG", async () => {
    const { app, service } = createTestApp();

    expect((await request(app).get("/api/v1/games/igdb/119133")).status).toBe(200);
    expect((await request(app).get("/api/v1/games/rawg/326243")).status).toBe(200);
    expect(service.getDetails).toHaveBeenCalledWith("igdb", 119133);
    expect(service.getDetails).toHaveBeenCalledWith("rawg", 326243);
  });

  it("rejeita fontes não suportadas e ids inválidos", async () => {
    const { app } = createTestApp();

    expect((await request(app).get("/api/v1/games/steam/1")).status).toBe(400);
    expect((await request(app).get("/api/v1/games/igdb/abc")).status).toBe(400);
    expect((await request(app).get("/api/v1/games/igdb/-5")).status).toBe(400);
  });

  it("não expõe detalhes internos em erros inesperados", async () => {
    const { app } = createTestApp({
      getDetails: vi.fn(async () => {
        throw new Error("senha do banco: 123");
      }),
    });

    const response = await request(app).get("/api/v1/games/igdb/1");

    expect(response.status).toBe(500);
    expect(JSON.stringify(response.body)).not.toContain("senha");
    expect(response.body).toEqual({ error: { code: "INTERNAL_ERROR", message: "Erro interno do servidor." } });
  });
});

describe("App", () => {
  it("responde 404 padronizado para rotas inexistentes", async () => {
    const { app } = createTestApp();
    const response = await request(app).get("/api/v1/nao-existe");
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("NOT_FOUND");
  });

  it("envia cabeçalhos de segurança", async () => {
    const { app } = createTestApp();
    const response = await request(app).get("/api/v1/health");
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["x-powered-by"]).toBeUndefined();
  });
});
