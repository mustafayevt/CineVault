import { RefreshCw } from "lucide-react";
import { Button } from "../../components/Button";
import { t } from "../../i18n/catalog";
import { useFormat } from "../../i18n/useFormat";
import type { ProviderStatus } from "../workspaces/providerEvents";
import { sourceContacts } from "./sourceContacts";
import type { ReleaseSearch } from "./useReleaseSearch";

function problem(status: ProviderStatus): string {
  if (status.state === "rejected" || status.state === "needs-key") return t("torrents.issue.key");
  switch (status.reason) {
    case "blocked":
      return t("torrents.issue.blocked");
    case "rate-limited":
      return t("torrents.issue.limited");
    case "timeout":
      return t("torrents.issue.timeout");
    case "unreachable":
      return t("torrents.issue.unreachable");
    default:
      return t("torrents.issue.answer");
  }
}

/** Keep partial results in view even when many indexers fail. */
export function SourceIssues({
  search,
}: {
  search: Pick<ReleaseSearch, "providers" | "retry" | "sources">;
}) {
  const format = useFormat();
  const failed = search.providers.filter(
    (row) => row.state !== "done" && row.state !== "searching",
  );
  if (failed.length === 0) return null;
  const contacts = sourceContacts();
  const names = new Map(search.sources.map((source) => [source.id, source.name]));
  return (
    <details className="mx-(--tr-inset) mb-2 max-h-40 shrink-0 overflow-auto text-(length:--fs-12) text-text-2 @max-[640px]/pane:mx-4">
      <summary className="cursor-pointer py-1">
        {t("torrents.issue.summary", { count: failed.length })}
      </summary>
      <ul className="m-0 list-none p-0">
        {failed.map((status) => {
          const name = names.get(status.provider) ?? status.provider;
          const contact = contacts.get(status.provider);
          return (
            <li
              key={status.provider}
              className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-solid border-line-row py-2"
            >
              <div className="min-w-40 flex-1">
                <strong className="mr-2 text-text">{name}</strong>
                {problem(status)}
                {contact === undefined ? null : (
                  <div className="text-text-muted">
                    {t("torrents.issue.last", { when: format.dateTime(contact) })}
                  </div>
                )}
              </div>
              {status.retryable ? (
                <Button
                  size="sm"
                  icon={RefreshCw}
                  aria-label={t("torrents.issue.retry", { name })}
                  onClick={() => search.retry(status.provider)}
                >
                  {t("torrentsFeed.retry")}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </details>
  );
}
