interface ThrottleOptions {
  maxPerSecond: number;
  maxConcurrent: number;
}

// Limita quantas requisições começam por segundo e quantas ficam abertas ao mesmo tempo.
export class RequestThrottle {
  private readonly startedAt: number[] = [];
  private readonly queue: Array<() => void> = [];
  private active = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly options: ThrottleOptions) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    await new Promise<void>((resolve) => {
      this.queue.push(resolve);
      this.drain();
    });
    try {
      return await task();
    } finally {
      this.active -= 1;
      this.drain();
    }
  }

  private drain(): void {
    while (this.queue.length > 0 && this.active < this.options.maxConcurrent) {
      const now = Date.now();
      while (this.startedAt.length > 0 && now - (this.startedAt[0] ?? 0) >= 1000) {
        this.startedAt.shift();
      }
      if (this.startedAt.length >= this.options.maxPerSecond) {
        this.scheduleDrain(1000 - (now - (this.startedAt[0] ?? now)));
        return;
      }
      const next = this.queue.shift();
      if (!next) return;
      this.active += 1;
      this.startedAt.push(now);
      next();
    }
  }

  private scheduleDrain(delayMs: number): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.drain();
    }, Math.max(delayMs, 0));
  }
}
