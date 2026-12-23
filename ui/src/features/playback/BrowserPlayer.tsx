import { useState } from "react";

import { Button } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import { t } from "../../i18n/catalog";
import { CopyButton } from "../disclosure/CopyButton";
import { TrackChoices } from "./TrackChoices";
import { useBrowserPlayback } from "./playbackBackend";
import type { Playlist } from "./playbackBackend";

export function BrowserPlayer() {
  const playlist = useBrowserPlayback((state) => state.playlist);
  return playlist === null ? null : <Player key={playlist.base} playlist={playlist} />;
}

/** The stream and download address always refer to the selected part and require a signed-in
 * browser. A plain link is also available on home networks where Clipboard needs HTTPS. */
function Player({ playlist }: { playlist: Playlist }) {
  const [part, setPart] = useState(0);
  const [failed, setFailed] = useState(false);
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const src = `${playlist.base}/${part}`;
  const select = (next: number) => {
    setFailed(false);
    setPart(next);
  };
  return (
    <Dialog
      open
      className="w-[min(90vw,960px)]"
      title={playlist.title}
      onOpenChange={(open) => {
        if (!open) useBrowserPlayback.setState({ playlist: null });
      }}
    >
      {playlist.parts > 1 && (
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: playlist.parts }, (_, index) => (
            <Button
              key={index}
              aria-pressed={part === index}
              variant={part === index ? "primary" : "default"}
              onClick={() => select(index)}
            >
              {t("detail.play.part", { number: index + 1 })}
            </Button>
          ))}
        </div>
      )}
      {failed ? (
        <p role="alert" className="text-text">
          {t("detail.play.unsupported")}
        </p>
      ) : (
        // The library file supplies any embedded captions through the native player controls.
        // eslint-disable-next-line jsx-a11y/media-has-caption
        <video
          key={src}
          ref={setVideo}
          className="max-h-[65vh] w-full"
          controls
          autoPlay
          playsInline
          src={src}
          onEnded={() => {
            if (part + 1 < playlist.parts) select(part + 1);
          }}
          onError={() => setFailed(true)}
        />
      )}
      {video !== null && <TrackChoices video={video} format={playlist.formats?.[part]} />}
      <div className="flex flex-wrap items-center gap-2">
        <a className="text-text underline" href={src} target="_blank" rel="noopener noreferrer">
          {t("detail.play.link")}
        </a>
        <CopyButton
          value={new URL(src, window.location.origin).href}
          label={t("detail.play.copy")}
          failure={t("detail.play.copyFailed")}
        />
        <form method="post" action={src} className="ml-auto">
          <Button type="submit">{t("detail.play.download")}</Button>
        </form>
      </div>
    </Dialog>
  );
}
