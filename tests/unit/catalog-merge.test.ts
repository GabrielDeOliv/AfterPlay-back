import { describe, expect, it } from "vitest";
import {
  isSameGame,
  mergeCatalogGames,
  mergeSearchResults,
  normalizeTitle,
  platformKey,
} from "../../src/services/catalog-merge.js";
import { catalogGameFixture, rawgCatalogGameFixture, searchItemFixture } from "../helpers/fixtures.js";

describe("normalizeTitle", () => {
  it("ignora acentos, pontuação, símbolos e algarismos romanos", () => {
    expect(normalizeTitle("Baldur’s Gate III")).toBe(normalizeTitle("Baldurs Gate 3"));
    expect(normalizeTitle("Pokémon™ Scarlet")).toBe("pokemon scarlet");
    expect(normalizeTitle("Ratchet & Clank")).toBe("ratchet and clank");
  });

  it("ignora o ano entre parênteses que a RAWG coloca no nome", () => {
    expect(normalizeTitle("The Legend of Zelda: Ocarina of Time (1998)")).toBe(
      normalizeTitle("The Legend of Zelda: Ocarina of Time"),
    );
    expect(normalizeTitle("Blade Runner 2049")).toBe("blade runner 2049");
  });

  it("mantém subtítulos e marcas de edição", () => {
    expect(normalizeTitle("The Last of Us Remastered")).not.toBe(normalizeTitle("The Last of Us"));
  });
});

describe("platformKey", () => {
  it("reconhece a mesma plataforma com nomes diferentes", () => {
    expect(platformKey("PC (Microsoft Windows)")).toBe(platformKey("PC"));
    expect(platformKey("Xbox Series X|S")).toBe(platformKey("Xbox Series S/X"));
    expect(platformKey("Nintendo Switch 2")).toBe(platformKey("Nintendo Switch"));
    expect(platformKey("Nintendo 64")).not.toBe(platformKey("Nintendo Switch"));
  });
});

describe("isSameGame", () => {
  const base = { name: "Elden Ring", releaseDate: "2022-02-25", platforms: ["PC"] };

  it("associa jogos com mesmo nome, ano e plataformas compatíveis", () => {
    expect(isSameGame(base, { ...base, name: "ELDEN RING", platforms: ["PC (Microsoft Windows)"] })).toBe(true);
  });

  it("não associa apenas por nome parecido", () => {
    expect(isSameGame(base, { ...base, name: "Elden Ring: Nightreign" })).toBe(false);
  });

  it("separa remasters, remakes e edições especiais", () => {
    const original = { name: "The Last of Us", releaseDate: "2013-06-14", platforms: ["PlayStation 3"] };
    expect(isSameGame(original, { name: "The Last of Us Remastered", releaseDate: "2014-07-29", platforms: ["PlayStation 4"] })).toBe(false);
    const ocarina = { name: "The Legend of Zelda: Ocarina of Time", releaseDate: "1998-11-21", platforms: ["Nintendo 64"] };
    expect(isSameGame(ocarina, { ...ocarina, releaseDate: "2026-11-05", platforms: ["Nintendo Switch 2"] })).toBe(false);
    const remake = { ...ocarina, releaseDate: "2026-11-05", platforms: ["Nintendo Switch 2"] };
    expect(isSameGame(remake, { ...remake, platforms: ["Nintendo Switch"] })).toBe(true);
  });

  it("rejeita quando as plataformas ou desenvolvedoras não se cruzam", () => {
    expect(isSameGame(base, { ...base, platforms: ["Nintendo Switch"] })).toBe(false);
    expect(isSameGame({ ...base, developers: ["FromSoftware"] }, { ...base, developers: ["Outro Estúdio"] })).toBe(false);
  });

  it("aceita um ano de diferença só com plataforma ou desenvolvedora em comum", () => {
    expect(isSameGame(base, { ...base, releaseDate: "2023-01-10" })).toBe(true);
    expect(isSameGame({ ...base, platforms: [] }, { ...base, platforms: [], releaseDate: "2023-01-10" })).toBe(false);
  });

  it("sem data, exige outra evidência", () => {
    expect(isSameGame({ ...base, releaseDate: null }, base)).toBe(true);
    expect(isSameGame({ ...base, releaseDate: null, platforms: [] }, { ...base, platforms: [] })).toBe(false);
  });
});

describe("mergeSearchResults", () => {
  it("junta o mesmo jogo das duas fontes e mantém os demais separados", () => {
    const igdb = [
      searchItemFixture("igdb", 1, { name: "Elden Ring", releaseDate: "2022-02-25" }),
      searchItemFixture("igdb", 2, { name: "Elden Ring Nightreign", releaseDate: "2025-05-30" }),
    ];
    const rawg = [
      searchItemFixture("rawg", 10, { name: "ELDEN RING", releaseDate: "2022-02-25", coverUrl: "https://rawg/cover.jpg" }),
      searchItemFixture("rawg", 11, { name: "Elden Ring Fan Game", releaseDate: "2024-01-01" }),
    ];

    const groups = mergeSearchResults([igdb, rawg]);

    expect(groups.map((group) => group.members.map((m) => `${m.source}:${m.externalId}`))).toEqual([
      ["igdb:1", "rawg:10"],
      ["igdb:2"],
      ["rawg:11"],
    ]);
  });

  it("mantém separados quando há mais de uma correspondência possível", () => {
    const igdb = [
      searchItemFixture("igdb", 1, { name: "Doom", releaseDate: "2016-05-13" }),
      searchItemFixture("igdb", 2, { name: "Doom", releaseDate: "2016-05-13" }),
    ];
    const groups = mergeSearchResults([igdb, [searchItemFixture("rawg", 10, { name: "Doom", releaseDate: "2016-05-13" })]]);
    expect(groups).toHaveLength(3);
  });

  it("funciona com apenas uma fonte disponível", () => {
    expect(mergeSearchResults([[searchItemFixture("rawg", 10)]])).toHaveLength(1);
  });
});

describe("mergeCatalogGames", () => {
  it("prioriza a IGDB e usa a RAWG para completar o que falta, registrando a origem", () => {
    const merged = mergeCatalogGames([
      rawgCatalogGameFixture(),
      catalogGameFixture({ coverUrl: null, genres: [] }),
    ]);

    expect(merged.name).toBe("Elden Ring");
    expect(merged.coverUrl).toBe("https://media.rawg.io/media/games/elden-ring.jpg");
    expect(merged.genres).toEqual(["Action", "RPG"]);
    expect(merged.platforms).toEqual(["PC (Microsoft Windows)", "PlayStation 5"]);
    expect(merged.fieldSources).toMatchObject({
      name: ["igdb"],
      coverUrl: ["rawg"],
      genres: ["rawg"],
      platforms: ["igdb"],
      synopsis: ["igdb"],
      franchise: ["igdb"],
    });
  });

  it("escolhe uma única sinopse, sem concatenar", () => {
    const longIgdb = mergeCatalogGames([catalogGameFixture(), rawgCatalogGameFixture()]);
    expect(longIgdb.synopsis).toBe(catalogGameFixture().synopsis);

    const shortIgdb = mergeCatalogGames([
      catalogGameFixture({ synopsis: "Curta." }),
      rawgCatalogGameFixture({ synopsis: "Uma descrição bem mais completa vinda da RAWG, com detalhes suficientes sobre o jogo e o seu mundo." }),
    ]);
    expect(shortIgdb.synopsis).toContain("vinda da RAWG");
    expect(shortIgdb.fieldSources.synopsis).toEqual(["rawg"]);
  });

  it("trata jogos sem sinopse em nenhuma fonte", () => {
    const merged = mergeCatalogGames([catalogGameFixture({ synopsis: null }), rawgCatalogGameFixture({ synopsis: null })]);
    expect(merged.synopsis).toBeNull();
    expect(merged.fieldSources.synopsis).toBeUndefined();
  });

  it("mantém as notas de cada fonte separadas, na escala original", () => {
    const merged = mergeCatalogGames([catalogGameFixture(), rawgCatalogGameFixture()]);
    expect(merged.links).toEqual([
      expect.objectContaining({ source: "igdb", ratings: [{ source: "igdb", value: 94.57, count: 1234, scale: 100 }] }),
      expect.objectContaining({
        source: "rawg",
        ratings: [
          { source: "rawg", value: 4.38, count: 3120, scale: 5 },
          { source: "metacritic", value: 94, count: null, scale: 100 },
        ],
      }),
    ]);
  });
});
