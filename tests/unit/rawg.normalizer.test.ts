import { describe, expect, it } from "vitest";
import {
  htmlToText,
  normalizeRawgGame,
  normalizeRawgSearchItem,
} from "../../src/services/providers/rawg.normalizer.js";
import { rawgGameFixture } from "../helpers/fixtures.js";

describe("normalizeRawgGame", () => {
  it("normaliza os campos da RAWG para o formato do AfterPlay", () => {
    expect(normalizeRawgGame(rawgGameFixture())).toEqual({
      source: "rawg",
      externalId: 326243,
      externalUrl: "https://rawg.io/games/elden-ring",
      name: "Elden Ring",
      alternativeNames: [],
      coverUrl: "https://media.rawg.io/media/games/elden-ring.jpg",
      synopsis: "Elden Ring is a fantasy action RPG set in the Lands Between, written with George R. R. Martin.",
      releaseDate: "2022-02-25",
      platforms: ["PC", "PlayStation 5"],
      developers: ["FromSoftware"],
      publishers: ["Bandai Namco Entertainment"],
      genres: ["Action", "RPG"],
      franchise: null,
      ageRatings: ["ESRB Mature"],
      ratings: [
        { source: "rawg", value: 4.38, count: 3120, scale: 5 },
        { source: "metacritic", value: 94, count: null, scale: 100 },
      ],
    });
  });

  it("trata Metacritic como avaliação separada da nota da RAWG", () => {
    const onlyMetacritic = normalizeRawgGame(rawgGameFixture({ rating: 0, ratings_count: 0 }));
    expect(onlyMetacritic?.ratings).toEqual([{ source: "metacritic", value: 94, count: null, scale: 100 }]);
  });

  it("não exibe nota quando a RAWG não tem avaliações", () => {
    const game = normalizeRawgGame(rawgGameFixture({ rating: 0, ratings_count: 0, metacritic: null }));
    expect(game?.ratings).toEqual([]);
  });

  it("usa a descrição em HTML quando não há description_raw", () => {
    const game = normalizeRawgGame(
      rawgGameFixture({ description_raw: undefined, description: "<p>Primeiro &amp; único.</p><p>Segundo<br/>parágrafo.</p>" }),
    );
    expect(game?.synopsis).toBe("Primeiro & único.\n\nSegundo\nparágrafo.");
  });

  it("remove a repetição em espanhol que a RAWG anexa à descrição", () => {
    const game = normalizeRawgGame(
      rawgGameFixture({ description_raw: "English description.\n\nEspañol\nDescripción en español." }),
    );
    expect(game?.synopsis).toBe("English description.");
  });

  it("devolve sinopse nula quando a RAWG não tem descrição", () => {
    expect(normalizeRawgGame(rawgGameFixture({ description_raw: "", description: "" }))?.synopsis).toBeNull();
  });

  it("ignora URLs de imagem e slugs inválidos", () => {
    const item = normalizeRawgSearchItem(
      rawgGameFixture({ background_image: "javascript:alert(1)", slug: "../../etc" }),
    );
    expect(item?.coverUrl).toBeNull();
    expect(item?.externalUrl).toBeNull();
  });

  it("remove o ano entre parênteses do nome exibido", () => {
    expect(normalizeRawgSearchItem(rawgGameFixture({ name: "The Legend of Zelda: Ocarina of Time (1998)" }))?.name).toBe(
      "The Legend of Zelda: Ocarina of Time",
    );
  });

  it("aceita respostas incompletas", () => {
    expect(normalizeRawgSearchItem({ id: 5, name: "Só nome", platforms: null })).toMatchObject({
      releaseDate: null,
      platforms: [],
      ratings: [],
      coverUrl: null,
    });
    expect(normalizeRawgSearchItem({ id: 5 })).toBeNull();
  });
});

describe("htmlToText", () => {
  it("remove tags e decodifica entidades comuns", () => {
    expect(htmlToText("<h3>Título</h3><p>A &quot;B&quot; &lt;C&gt;</p>")).toBe('Título\n\nA "B" <C>\n\n');
  });
});
