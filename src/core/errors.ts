export class PocketError extends Error {
  readonly hint: string | undefined;

  constructor(message: string, hint?: string) {
    super(message);
    this.name = "PocketError";
    this.hint = hint;
  }
}

export class StorageError extends PocketError {
  constructor(message: string, hint?: string) {
    super(message, hint);
    this.name = "StorageError";
  }
}
