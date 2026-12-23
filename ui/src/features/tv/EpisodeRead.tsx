import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { Button } from "../../components/Button";
import { Skeleton } from "../../components/Skeleton";
import { t } from "../../i18n/catalog";
import { currentTvBackend } from "./tvBackend";
import type { EpisodeDetail } from "./tvBackend";

/** Verify the parent before exposing the episode or mounting an editor for it. */
export function EpisodeRead({
  episodeId,
  showId,
  children,
}: {
  episodeId: string;
  showId: string;
  children: (detail: EpisodeDetail) => ReactNode;
}) {
  const episode = useQuery({
    queryKey: ["tv-episode", episodeId],
    queryFn: () => currentTvBackend().episode(episodeId),
    staleTime: 0,
  });
  const detail = episode.data;
  if (detail === undefined && episode.isError) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 break-words p-4">
        {t("show.episode.loadFailed", { reason: episode.error.message })}
        <Button size="sm" disabled={episode.isFetching} onClick={() => void episode.refetch()}>
          {t("detail.error.retry")}
        </Button>
      </div>
    );
  }
  if (detail === undefined) {
    return (
      <div aria-busy="true" className="flex gap-5 p-4">
        <Skeleton shape="tile" aspect="16 / 9" className="w-[240px] shrink-0" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton shape="line" width="80%" />
          <Skeleton shape="line" width="60%" />
        </div>
      </div>
    );
  }
  if (detail.id !== episodeId || detail.show_id !== showId) {
    return (
      <p role="alert" className="p-4 text-warn">
        {t("show.episode.mismatch")}
      </p>
    );
  }
  return children(detail);
}
