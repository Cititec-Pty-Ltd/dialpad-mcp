import { DialpadAuthError } from '../types.js';

const REFUSED_NOTE =
  "Dialpad refused the contact search for this API key (HTTP 403), so this is the contact list filtered by name. It covers shared contacts only, not users' local contacts or leads.";

/**
 * Contact search, with a fallback. Dialpad can refuse GET /contacts/search (HTTP 403) for a key that may
 * read GET /contacts. That list filters by name only (and not with include_local, which Dialpad answers with HTTP 400), so a search by name alone is answered from it, with a
 * note; a search by phone or email reports the refusal and says what still works.
 */
export async function searchContacts(
  first: { path: string; query: Record<string, unknown> },
  args: Record<string, unknown>,
  get: <T>(path: string, query?: Record<string, unknown>) => Promise<T>,
  shape: (data: unknown, args: Record<string, unknown>) => unknown
): Promise<unknown> {
  try {
    return shape(await get<unknown>(first.path, first.query), args);
  } catch (err) {
    if (!(err instanceof DialpadAuthError) || err.status !== 403) throw err;
    const { name, phone, email, limit, cursor } = first.query;
    if (name === undefined || phone !== undefined || email !== undefined) {
      throw new DialpadAuthError(
        `${err.message}. Contacts can still be found by name alone (from the contact list), and calls by phone number with dialpad_search_calls.`,
        403
      );
    }
    const page = shape(await get<unknown>('/contacts', { name, limit, cursor }), args) as Record<string, unknown>;
    return { ...page, note: page.note ? `${REFUSED_NOTE} ${String(page.note)}` : REFUSED_NOTE };
  }
}
