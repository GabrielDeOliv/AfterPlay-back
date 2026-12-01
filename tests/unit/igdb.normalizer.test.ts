import { describe, expect, it } from "vitest";
import {
  HERO_STANDARD_ASPECT,
  HERO_WIDE_ASPECT,
  normalizeIgdbGame,
  normalizeIgdbSearchItem,
  normalizeIgdbTrendingItem,
  pickHeroImageId,
} from "../../src/services/providers/igdb.normalizer.js";
import { igdbGameFixture } from "../helpers/fixtures.js";

describe("normalizeIgdbGame", () => {
  it("normaliza os campos da IGDB para o formato do AfterPlay", () => {
    expect(normalizeIgdbGame(igdbGameFixture())).toEqual({
      source: "igdb",
      externalId: 119133,
      externalUrl: "https://www.igdb.com/games/elden-ring",
      name: "Elden Ring",
      alternativeNames: ["ELDEN RING", "エルデンリング"],
      coverUrl: "https://images.igdb.com/igdb/image/upload/t_cover_big/co4jni.jpg",
      synopsis: "Elden Ring is an action RPG.",
      releaseDate: "2022-02-25",
      platforms: ["PC (Microsoft Windows)", "PlayStation 5"],
      developers: ["FromSoftware"],
      publishers: ["Bandai Namco Entertainment"],
      genres: ["Role-playing (RPG)", "Adventure"],
      franchise: "Souls",
      ageRatings: ["PEGI 16", "ESRB M"],
      ratings: [{ source: "igdb", value: 94.57, count: 1234, scale: 100 }],
    });
  });

  it("devolve sinopse nula quando a IGDB não fornece descrição", () => {
    expect(normalizeIgdbGame(igdbGameFixture({ summary: undefined, storyline: "   " }))?.synopsis).toBeNull();
  });

  it("usa storyline apenas quando não há summary, sem duplicar textos", () => {
    expect(normalizeIgdbGame(igdbGameFixture({ summary: undefined }))?.synopsis).toBe("The Golden Order has been broken.");
  });

  it("preserva parágrafos e remove espaços excedentes da sinopse", () => {
    const game = normalizeIgdbGame(igdbGameFixture({ summary: "  Primeiro   parágrafo.\r\n\r\n\r\n\r\nSegundo parágrafo.  " }));
    expect(game?.synopsis).toBe("Primeiro parágrafo.\n\nSegundo parágrafo.");
  });

  it("não inventa nota quando a IGDB não tem avaliação", () => {
    expect(normalizeIgdbGame(igdbGameFixture({ total_rating: undefined }))?.ratings).toEqual([]);
  });

  it("aceita nota sem contagem de votos, mantendo a escala 0–100", () => {
    expect(normalizeIgdbGame(igdbGameFixture({ total_rating_count: undefined }))?.ratings).toEqual([
      { source: "igdb", value: 94.57, count: null, scale: 100 },
    ]);
  });

  it("remove nomes duplicados e o próprio nome dos nomes alternativos", () => {
    const game = normalizeIgdbGame(
      igdbGameFixture({
        alternative_names: [{ name: "Elden Ring" }, { name: "ER" }, { name: "ER" }],
        genres: [{ name: "RPG" }, { name: "RPG" }],
      }),
    );
    expect(game?.alternativeNames).toEqual(["ER"]);
    expect(game?.genres).toEqual(["RPG"]);
  });

  it("deixa campos opcionais vazios quando ausentes", () => {
    expect(normalizeIgdbGame({ id: 1, name: "Jogo mínimo" })).toMatchObject({
      externalUrl: null,
      coverUrl: null,
      releaseDate: null,
      developers: [],
      publishers: [],
      platforms: [],
      franchise: null,
      ageRatings: [],
    });
  });

  it("descarta jogos sem nome", () => {
    expect(normalizeIgdbGame({ id: 1, name: " " })).toBeNull();
    expect(normalizeIgdbSearchItem({ id: 1 })).toBeNull();
  });
});

describe("normalizeIgdbTrendingItem", () => {
  it("prefere arte, depois captura de tela, para a imagem do destaque", () => {
    const withArt = normalizeIgdbTrendingItem(igdbGameFixture({ artworks: [{ image_id: "art1" }], screenshots: [{ image_id: "sc1" }] }));
    const withShot = normalizeIgdbTrendingItem(igdbGameFixture({ artworks: [], screenshots: [{ image_id: "sc1" }] }));
    const none = normalizeIgdbTrendingItem(igdbGameFixture());

    expect(withArt?.heroImageUrl).toBe("https://images.igdb.com/igdb/image/upload/t_1080p/art1.jpg");
    expect(withShot?.heroImageUrl).toBe("https://images.igdb.com/igdb/image/upload/t_1080p/sc1.jpg");
    expect(none?.heroImageUrl).toBeNull();
  });
});

describe("pickHeroImageId", () => {
  const image = (image_id: string, width: number, height: number) => ({ image_id, width, height });

  it("prefere o banner panorâmico no desktop e o 16:9 no celular", () => {
    const game = igdbGameFixture({
      artworks: [image("quadrada", 2160, 2160), image("hd", 3840, 2160), image("panorama", 3840, 1240)],
    });

    expect(pickHeroImageId(game, HERO_WIDE_ASPECT)).toBe("panorama");
    expect(pickHeroImageId(game, HERO_STANDARD_ASPECT)).toBe("hd");
  });

  it("descarta imagens verticais, quadradas e pequenas", () => {
    const game = igdbGameFixture({
      artworks: [image("vertical", 1440, 1920), image("icone", 128, 128), image("pequena", 640, 360)],
      screenshots: [image("captura", 1920, 1080)],
    });

    expect(pickHeroImageId(game, HERO_WIDE_ASPECT)).toBe("captura");
  });

  it("prefere a imagem em maior resolução quando o formato é igual", () => {
    const game = igdbGameFixture({ artworks: [image("baixa", 1280, 720), image("alta", 3840, 2160)] });
    expect(pickHeroImageId(game, HERO_STANDARD_ASPECT)).toBe("alta");
  });

  it("sem dimensões conhecidas, usa a primeira arte ou captura", () => {
    expect(pickHeroImageId(igdbGameFixture({ artworks: [{ image_id: "a1" }] }), HERO_WIDE_ASPECT)).toBe("a1");
    expect(pickHeroImageId(igdbGameFixture({ screenshots: [{ image_id: "s1" }] }), HERO_WIDE_ASPECT)).toBe("s1");
    expect(pickHeroImageId(igdbGameFixture(), HERO_WIDE_ASPECT)).toBeUndefined();
  });

  it("só usa imagem pequena quando não há alternativa melhor", () => {
    const game = igdbGameFixture({ artworks: [image("unica", 1200, 480)] });
    expect(pickHeroImageId(game, HERO_WIDE_ASPECT)).toBe("unica");
  });
});
