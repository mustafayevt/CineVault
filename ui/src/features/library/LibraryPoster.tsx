import { useState } from "react";
import type { PosterDto } from "../../bindings";
import { PlaceholderPoster } from "../../components/PlaceholderPoster";
import { CachedImage } from "../images/CachedImage";

interface LibraryPosterProps {
  title: string;
  poster: PosterDto | null;
  size: "grid" | "list";
  reserveBadge?: boolean;
}

/** The adjacent title already names the row. Never leave an unreadable preview after an error. */
export function LibraryPoster(props: LibraryPosterProps) {
  return <PosterSource key={props.poster?.key} {...props} />;
}

function PosterSource({ title, poster, size, reserveBadge = false }: LibraryPosterProps) {
  const [failed, setFailed] = useState(false);
  if (!poster || failed)
    return (
      <span aria-hidden="true">
        <PlaceholderPoster title={title} reserveBadge={reserveBadge} />
      </span>
    );

  return (
    <CachedImage
      imageKey={poster.key}
      size={size}
      alt=""
      thumbhash={poster.thumbhash}
      ambient={poster.ambient}
      onError={() => setFailed(true)}
      className="size-full"
    />
  );
}
