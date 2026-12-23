/**
 * The server said no, in words of its own, rather than not being reached.
 * P0001 is a "raise exception" written to be read, and 42501 is consent that's
 * missing. Asking again gets the same answer, so nothing retries or keeps
 * polling after one.
 */
export function refused(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return code === 'P0001' || code === '42501';
}
