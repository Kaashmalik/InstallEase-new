/** Message from an Error or a Supabase error object (plain object with `message`), else the fallback. */
export const errorMessage = (cause: unknown, fallback: string): string =>
  (typeof cause === 'object' && cause !== null && 'message' in cause && typeof cause.message === 'string' && cause.message)
  || fallback;
