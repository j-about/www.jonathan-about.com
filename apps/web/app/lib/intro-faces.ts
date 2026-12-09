/**
 * Families of the rain and trace faces of `@jonathan-about/fonts`, which only
 * the intro draws with; the page itself uses the terminal face.
 *
 * The names are written out rather than imported: the package's metadata
 * module belongs to the intro's chunk, and an import from the client entry
 * would make every page load that chunk. `test/intro-faces.test.ts` keeps
 * them equal to the package's.
 */
export const INTRO_FACE_FAMILIES: readonly string[] = ['BIZ UDGothic', 'Kosugi Maru'];
