import { afterEach, describe, expect, it, vi } from "vitest";
import { RequestThrottle } from "../../src/utils/request-throttle.js";
import { TtlCache } from "../../src/utils/ttl-cache.js";

describe("TtlCache", () => {
  it("expira itens após o TTL", () => {
    let now = 0;
    const cache = new TtlCache<string>(1000, 10, () => now);
    cache.set("a", "valor");

    expect(cache.get("a")).toBe("valor");
    now = 1001;
    expect(cache.get("a")).toBeUndefined();
  });

  it("descarta o item mais antigo ao atingir o limite", () => {
    const cache = new TtlCache<number>(10_000, 2);
    cache.set("a", 1);
    cache.set("b", 2);
    cache.set("c", 3);

    expect(cache.get("a")).toBeUndefined();
    expect(cache.get("c")).toBe(3);
  });
});

describe("RequestThrottle", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("não inicia mais requisições por segundo que o limite", async () => {
    vi.useFakeTimers();
    const throttle = new RequestThrottle({ maxPerSecond: 2, maxConcurrent: 10 });
    const started: number[] = [];

    const tasks = [1, 2, 3].map((id) =>
      throttle.run(async () => {
        started.push(id);
      }),
    );

    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual([1, 2]);
    await vi.advanceTimersByTimeAsync(1000);
    await Promise.all(tasks);
    expect(started).toEqual([1, 2, 3]);
  });

  it("respeita o limite de requisições simultâneas", async () => {
    const throttle = new RequestThrottle({ maxPerSecond: 100, maxConcurrent: 2 });
    let active = 0;
    let maxActive = 0;

    await Promise.all(
      Array.from({ length: 5 }, () =>
        throttle.run(async () => {
          active += 1;
          maxActive = Math.max(maxActive, active);
          await new Promise((resolve) => setTimeout(resolve, 5));
          active -= 1;
        }),
      ),
    );

    expect(maxActive).toBe(2);
  });
});
