// Errors that are the visitor's to fix, not the server's: the API answers them with 400 (403 for KeyRequired) and
// doesn't log them as failures. Plain classes, so the analysis code that also runs in the browser can throw them.

/** A request that can't be served as asked: a bad parameter, a trash fight, a player who isn't in the report. */
export class BadRequest extends Error {
  override name = 'BadRequest';
}

/** The visitor has used up their hourly lookups: every other lookup would be refused too, so the answer says `outage`. */
export class TooManyLookups extends BadRequest {
  override name = 'TooManyLookups';
}

/** A healer or tank view on the server's key while ROLES_NEED_OWN_KEY is on; the page offers the key form. */
export class KeyRequired extends BadRequest {
  override name = 'KeyRequired';
}
