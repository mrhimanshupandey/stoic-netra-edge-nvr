/** Legacy module path — S3 moved the provider to lib/session.tsx.
 *  Re-exports keep existing imports (`./lib/auth`) compiling unchanged. */
export { SessionProvider as AuthProvider, useFrigateAuth, useSession } from './session'
export type { Site } from './session'
