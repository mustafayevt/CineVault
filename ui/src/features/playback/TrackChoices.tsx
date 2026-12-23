import { useEffect, useReducer } from "react";

import { Select } from "../../components/Select";
import { t } from "../../i18n/catalog";
import type { PartFormat } from "./playbackBackend";

interface AudioTrack {
  label: string;
  language: string;
  enabled: boolean;
}

type Player = HTMLVideoElement & { audioTracks?: EventTarget & ArrayLike<AudioTrack> };

function trackOption(track: { label: string; language: string }, index: number) {
  const name = t("detail.play.track", { number: index + 1 });
  const description = track.label || track.language;
  return { value: String(index), label: description ? `${name} · ${description}` : name };
}

/** Only probe complete codec identifiers. A MediaInfo label such as HEVC does not tell
 * the profile or level. Container support alone cannot guarantee playback. */
function compatibility(video: Player, format: PartFormat): string {
  const id = format.codecId;
  const exact = /^(?:avc[13]\.[a-f\d]{6}|(?:hvc1|hev1|vp09|av01)\.[a-z\d.]+|vp8|vp9)$/i.test(id);
  const type = exact ? `${format.mime}; codecs="${id}"` : format.mime;
  const answer = video.canPlayType(type);
  if (!answer) return t("detail.play.incompatible");
  if (exact && answer === "probably") return t("detail.play.compatible");
  return t("detail.play.uncertain");
}

/** Browser track lists can change after loading, including through the native player menu.
 * Use only the tracks the player offers. It can omit streams listed by MediaInfo. */
export function TrackChoices({ video, format }: { video: Player; format?: PartFormat }) {
  const [, refresh] = useReducer((value: number) => value + 1, 0);
  const audioTracks = video.audioTracks;
  const textTracks = video.textTracks;
  useEffect(() => {
    const lists = [audioTracks, textTracks];
    const events = ["addtrack", "removetrack", "change"];
    video.addEventListener("loadedmetadata", refresh);
    for (const list of lists) {
      for (const event of events) list?.addEventListener?.(event, refresh);
    }
    return () => {
      video.removeEventListener("loadedmetadata", refresh);
      for (const list of lists) {
        for (const event of events) list?.removeEventListener?.(event, refresh);
      }
    };
  }, [audioTracks, textTracks, video]);
  const audio = Array.from(audioTracks ?? []);
  const captions = Array.from(textTracks ?? []).filter(
    (track) => track.kind === "subtitles" || track.kind === "captions",
  );
  const showing = captions.findIndex((track) => track.mode === "showing");
  const formats = format
    ? [format.video || format.mime, ...new Set(format.audio)].filter(Boolean).join(" · ")
    : "";
  return (
    <div className="flex flex-wrap items-center gap-2 text-(length:--fs-13) text-text-2">
      {audio.length > 1 && (
        <Select
          aria-label={t("detail.play.audio")}
          options={audio.map(trackOption)}
          value={String(audio.findIndex((track) => track.enabled))}
          onValueChange={(value) => {
            audio.forEach((track, index) => {
              track.enabled = String(index) === value;
            });
            refresh();
          }}
        />
      )}
      {captions.length > 0 && (
        <Select
          aria-label={t("detail.play.captions")}
          options={[{ value: "off", label: t("detail.play.off") }, ...captions.map(trackOption)]}
          value={showing < 0 ? "off" : String(showing)}
          onValueChange={(value) => {
            captions.forEach((track, index) => {
              track.mode = String(index) === value ? "showing" : "disabled";
            });
            refresh();
          }}
        />
      )}
      {format && (
        <div className="w-full">
          <p>
            {formats} · {compatibility(video, format)}
          </p>
          {format.audio.length > 1 && audio.length < 2 && (
            <p>{t("detail.play.audioUnavailable")}</p>
          )}
          {format.subtitles > 0 && captions.length === 0 && (
            <p>{t("detail.play.subsUnavailable")}</p>
          )}
        </div>
      )}
    </div>
  );
}
