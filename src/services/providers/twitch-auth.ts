import { ProviderUnavailableError } from "./catalog-provider.js";

const TOKEN_URL = "https://id.twitch.tv/oauth2/token";
const REFRESH_MARGIN_MS = 60_000;

interface TwitchTokenResponse {
  access_token: string;
  expires_in: number;
  token_type: string;
}

interface TwitchAuthOptions {
  clientId: string;
  clientSecret: string;
  timeoutMs: number;
  fetchFn?: typeof fetch;
  now?: () => number;
}

// Token de aplicação (client credentials) da Twitch, usado pela IGDB. Mantido só em memória.
export class TwitchAppTokenManager {
  private token: string | null = null;
  private expiresAt = 0;
  private pending: Promise<string> | null = null;
  private readonly fetchFn: typeof fetch;
  private readonly now: () => number;

  constructor(private readonly options: TwitchAuthOptions) {
    this.fetchFn = options.fetchFn ?? fetch;
    this.now = options.now ?? Date.now;
  }

  async getToken(): Promise<string> {
    if (this.token && this.now() < this.expiresAt - REFRESH_MARGIN_MS) return this.token;
    this.pending ??= this.requestToken().finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  invalidate(): void {
    this.token = null;
    this.expiresAt = 0;
  }

  private async requestToken(): Promise<string> {
    const body = new URLSearchParams({
      client_id: this.options.clientId,
      client_secret: this.options.clientSecret,
      grant_type: "client_credentials",
    });

    let response: Response;
    try {
      response = await this.fetchFn(TOKEN_URL, {
        method: "POST",
        body,
        signal: AbortSignal.timeout(this.options.timeoutMs),
      });
    } catch {
      throw new ProviderUnavailableError("igdb", "Falha de rede ao autenticar na Twitch.");
    }

    if (!response.ok) {
      throw new ProviderUnavailableError("igdb", `Autenticação na Twitch recusada (HTTP ${response.status}).`);
    }

    const data = (await response.json()) as Partial<TwitchTokenResponse>;
    if (typeof data.access_token !== "string" || typeof data.expires_in !== "number") {
      throw new ProviderUnavailableError("igdb", "Resposta de autenticação da Twitch inválida.");
    }

    this.token = data.access_token;
    this.expiresAt = this.now() + data.expires_in * 1000;
    return this.token;
  }
}
