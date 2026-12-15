/** Documented process exit codes. */
export const ExitCode = {
  /** Both runs completed and no write route went over its limit. */
  Pass: 0,
  /** Both runs completed and the candidate went over a write limit. */
  Fail: 1,
  /** A run could not finish: control missing, done signal not seen, page failed to load. */
  Inconclusive: 2,
  /** Bad arguments or an invalid config file. */
  Usage: 3,
  /** The tool itself could not run (for example Chromium is not installed). */
  Runtime: 4
} as const;
export type ExitCode = (typeof ExitCode)[keyof typeof ExitCode];

export class UsageError extends Error {
  override name = 'UsageError';
}

export class RuntimeError extends Error {
  override name = 'RuntimeError';
  constructor(message: string, readonly hint?: string) {
    super(message);
  }
}
