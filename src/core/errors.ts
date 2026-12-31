export class EnvlyError extends Error {
  readonly hint: string | undefined;

  constructor(message: string, hint?: string) {
    super(message);
    this.name = "EnvlyError";
    this.hint = hint;
  }
}

export class StorageError extends EnvlyError {
  constructor(message: string, hint?: string) {
    super(message, hint);
    this.name = "StorageError";
  }
}
