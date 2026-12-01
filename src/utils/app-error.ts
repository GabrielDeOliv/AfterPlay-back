export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Recurso não encontrado.") {
    super(404, "NOT_FOUND", message);
  }
}

export class ExternalServiceError extends AppError {
  constructor(message = "O catálogo externo está indisponível no momento. Tente novamente mais tarde.") {
    super(503, "EXTERNAL_SERVICE_UNAVAILABLE", message);
  }
}
