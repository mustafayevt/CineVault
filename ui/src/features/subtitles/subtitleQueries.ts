import { useQuery } from "@tanstack/react-query";

import { commands } from "../../bindings";
import { hasMessage, t } from "../../i18n/catalog";
import { isBrowser } from "../../lib/transport";

export const accountKey = ["subtitle-account"] as const;

// Native failures only contain stable codes. Never echo transport errors with credentials.
export function problem(reason: unknown): string {
  const code = typeof reason === "string" ? reason : "";
  const key = "subtitles.error." + code;
  return t(hasMessage(key) ? key : "subtitles.error.provider");
}

export async function readResult<T>(
  request: Promise<{ status: "ok"; data: T } | { status: "error"; error: string }>,
): Promise<T> {
  const result = await request.catch(() => {
    throw new Error(problem(null));
  });
  if (result.status === "error") throw new Error(problem(result.error));
  return result.data;
}

export function useSubtitleAccount() {
  return useQuery({
    queryKey: accountKey,
    queryFn: () => readResult(commands.subtitlesConfigured()),
    enabled: !isBrowser(),
    retry: false,
    staleTime: Infinity,
  });
}
