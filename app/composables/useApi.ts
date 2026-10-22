import type { NitroFetchOptions, NitroFetchRequest } from 'nitropack'

/**
 * `$fetch` that forwards the incoming request's cookies during SSR. On the
 * client `$fetch` already sends cookies, so this is a no-op there.
 *
 * Use everywhere a page or composable hits an authed API route — otherwise SSR
 * data loads run unauthenticated and fail.
 */
export function useApi() {
  return async <T = unknown, R extends NitroFetchRequest = NitroFetchRequest>(
    request: R,
    options?: NitroFetchOptions<R>,
  ): Promise<T> => {
    const headers = import.meta.server
      ? { ...(options?.headers as Record<string, string> | undefined), ...useRequestHeaders(['cookie']) }
      : options?.headers
    // Cast: `$fetch<T>` returns `TypedInternalResponse<R, T, M>` which TS can't
    // reduce back to plain `T` through a generic wrapper. The runtime value is T.
    return (await $fetch(request, { ...options, headers } as NitroFetchOptions<R>)) as T
  }
}
