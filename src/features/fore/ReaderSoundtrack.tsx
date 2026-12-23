import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Music2, SkipForward, X, Play, Pause } from "lucide-react";
import { api, useAccount } from "./client";
import { useStorefrontLocale } from "./localization";
import { useUiText } from "./ui-text";
import { PLAYED_LIMIT } from "./soundtrack-limits";
import { addPaceSample, alignQueue, type Anchor, type PaceSample } from "./soundtrack-alignment";

/** A guest's listening adaptation stays on this device (see listening-adaptation.ts). */
const ADAPTATION_KEY = "cove-listening-adaptation-v1";
const readGuestAdaptation = () => {
  try {
    return localStorage.getItem(ADAPTATION_KEY) || "";
  } catch {
    return "";
  }
};
type ListeningEvent = {
  recordingId: string;
  outcome: "completed" | "skipped" | "stopped";
  listenedSeconds: number;
  durationSeconds: number;
  targetEnergy: number;
};

type Recording = {
  id: string;
  title: string;
  composer: string;
  performer: string;
  attribution: string;
  license: string;
  licenseUrl: string;
  sourcePage: string;
  audioUrl: string;
  durationSeconds: number;
  fingerprint: string;
};
type PlaylistTrack = { id: string; recording: Recording; reasons: string[]; anchor?: Anchor };
type PlaylistReply = {
  productId?: string;
  provisional: boolean;
  reason?: string;
  scope?: { requested: string; effective: string; duration: string };
  readingTime?: { estimatedSeconds: number; lowerBoundOnly: boolean };
  playlist: { tracks: PlaylistTrack[]; completion: string } | null;
  target?: { energy?: number };
  limitations?: string[];
};
type Mode = "focus" | "atmosphere" | "immersion";
type Vocals = "none" | "limited" | "any";
const modes: Mode[] = ["focus", "atmosphere", "immersion"];
const vocalsOptions: Vocals[] = ["none", "limited", "any"];

/** Original, unedited recordings only. Selection never relaxes server-side rights gates. */
export function ReaderSoundtrack({
  bookId,
  spine,
  progress,
  passages = null,
  ready,
  expanded,
  onClose,
  onOpen,
  registered,
}: {
  bookId: string;
  spine: number | null;
  progress: number;
  /** Encoded passage measurements of the current chapter (numbers only). */
  passages?: string | null;
  ready: boolean;
  expanded: boolean;
  onClose: () => void;
  onOpen: () => void;
  registered: boolean;
}) {
  const ui = useUiText();
  const { data } = useAccount();
  const { rightsCountry, locale } = useStorefrontLocale();
  const owner = data.user?.id || "guest";
  const [mode, setMode] = useState<Mode>("atmosphere");
  const [vocals, setVocals] = useState<Vocals>("none");
  const [tracks, setTracks] = useState<PlaylistTrack[]>([]);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [message, setMessage] = useState("");
  const [updating, setUpdating] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [duration, setDuration] = useState(0);
  const audio = useRef<HTMLAudioElement>(null);
  const pending = useRef<PlaylistTrack[] | null>(null);
  const resumeAfterBoundary = useRef(false);
  // Listening outcomes (finished, skipped, stopped) adapt future playlists.
  const [guestAdaptation, setGuestAdaptation] = useState(readGuestAdaptation);
  const listening = useRef<ListeningEvent[]>([]);
  const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reported = useRef<string | null>(null);
  // Last playback position, still known after the audio element unmounts.
  const position = useRef(0);
  // Re-plan every 10% of a chapter; a whole-book scope re-plans every 2.5%
  // (10% of a book can be hours, leaving the music far behind the reader).
  const steps = spine === null ? 40 : 10;
  const bucket = Math.min(steps - 1, Math.max(0, Math.floor(progress * steps)));
  // Recordings heard in this book, most recent last; continuation requests
  // send them so the next stretch of music is new while new music remains.
  const played = useRef<string[]>([]);
  const continuing = useRef<string | null>(null);
  // The reader's live position and recent pace within this scope.
  const liveProgress = useRef(progress);
  liveProgress.current = progress;
  const paceSamples = useRef<PaceSample[]>([]);
  useEffect(() => {
    paceSamples.current = [];
  }, [bookId, spine]);
  useEffect(() => {
    paceSamples.current = addPaceSample(paceSamples.current, { at: Date.now(), progress });
  }, [progress]);
  const fetchPlaylist = (heard: string[], signal?: AbortSignal, filler?: { seconds: number }) => {
    // Plans start from where the reader is now, not the start of the stretch.
    const at = Math.min(0.99, Math.max(0, liveProgress.current));
    const params = new URLSearchParams({ mode, vocals, progress: at.toFixed(4) });
    if (filler) {
      params.set("sessionSeconds", String(Math.max(30, Math.min(7200, filler.seconds))));
      params.set("maxTracks", "6");
    }
    if (spine !== null) params.set("spine", String(spine));
    if (spine !== null && passages) params.set("vibe", passages);
    if (!registered && guestAdaptation) params.set("adapt", guestAdaptation);
    if (heard.length) params.set("played", heard.slice(-PLAYED_LIMIT).join(","));
    return api<PlaylistReply>(
      "/books/" + encodeURIComponent(bookId) + "/literary-profile/playlist?" + params,
      "GET",
      undefined,
      { signal },
    );
  };
  const query = useQuery({
    queryKey: [
      "reader-soundtrack-v1",
      bookId,
      spine,
      bucket,
      passages,
      registered ? "" : guestAdaptation,
      mode,
      vocals,
      rightsCountry,
      locale,
      owner,
    ],
    queryFn: ({ signal }) => fetchPlaylist(played.current, signal),
    enabled: ready && (expanded || playing),
    retry: false,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
  useEffect(() => {
    // Books, readers and legal contexts must never inherit another playlist.
    audio.current?.pause();
    pending.current = null;
    played.current = [];
    continuing.current = null;
    setTracks([]);
    setIndex(0);
    setPlaying(false);
    resumeAfterBoundary.current = false;
    setUpdating(false);
    setMessage("");
  }, [bookId, owner, rightsCountry]);
  useEffect(() => {
    const next = query.data?.playlist?.tracks;
    if (!next || !next.length) {
      if (query.data && playing) {
        pending.current = [];
        setUpdating(true);
      }
      return;
    }
    if (playing) {
      pending.current = next;
      setUpdating(true);
    } else {
      pending.current = null;
      setUpdating(false);
      setTracks(next);
      setIndex(0);
    }
    // Query identity changes only when chapter, reading bucket or listening mode changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.data]);
  const current = tracks[index];
  const flushListening = () => {
    flushTimer.current = null;
    const events = listening.current.splice(0, 20);
    if (!events.length) return;
    void api<{ state: string | null }>("/matching/listening", "POST", {
      events,
      ...(registered ? {} : { state: readGuestAdaptation() || undefined }),
    })
      .then((reply) => {
        if (!registered && reply.state) {
          try {
            localStorage.setItem(ADAPTATION_KEY, reply.state);
          } catch {
            // Private browsing: adaptation lasts for this page only.
          }
          setGuestAdaptation(reply.state);
        } else if (registered && events.some((e) => e.outcome === "skipped")) void query.refetch();
      })
      .catch(() => {
        // Listening signals are optional; never interrupt the music for them.
      });
  };
  const recordListening = (outcome: ListeningEvent["outcome"]) => {
    if (!current || reported.current === current.id + ":" + current.recording.fingerprint) return;
    const listenedSeconds = Math.max(
      0,
      Math.min(7200, audio.current?.currentTime || position.current || 0),
    );
    if (outcome !== "completed" && listenedSeconds < 1) return;
    reported.current = current.id + ":" + current.recording.fingerprint;
    listening.current.push({
      recordingId: current.id,
      outcome,
      listenedSeconds,
      durationSeconds: Math.max(
        1,
        Math.min(7200, duration || current.recording.durationSeconds || listenedSeconds || 1),
      ),
      targetEnergy: Math.max(0, Math.min(1, query.data?.target?.energy ?? 0.4)),
    });
    if (flushTimer.current) clearTimeout(flushTimer.current);
    flushTimer.current = setTimeout(flushListening, 1500);
  };
  const recordRef = useRef(recordListening);
  recordRef.current = recordListening;
  useEffect(() => {
    // Leaving the book (or the reader) mid-track counts as a stop.
    return () => {
      recordRef.current("stopped");
      if (flushTimer.current) {
        clearTimeout(flushTimer.current);
        flushTimer.current = null;
      }
      const events = listening.current.splice(0, 20);
      if (events.length)
        void api("/matching/listening", "POST", {
          events,
          ...(registered ? {} : { state: readGuestAdaptation() || undefined }),
        }).catch(() => undefined);
    };
  }, [bookId, registered]);
  useEffect(() => {
    reported.current = null;
    position.current = 0;
  }, [current?.id, current?.recording.fingerprint]);
  // Fetch what plays after the queue ends, so the music never stops while
  // the reader is still on the same stretch of the book.
  const continuation = async () => {
    const reply = await fetchPlaylist(played.current);
    return reply.playlist?.tracks ?? [];
  };
  useEffect(() => {
    // Only music that actually plays counts as heard; a track that was shown
    // but never started must not be skipped by the next re-plan.
    if (!current || !playing) return;
    const key = current.id + ":" + current.recording.fingerprint;
    played.current = [...played.current.filter((id) => id !== current.id), current.id].slice(
      -PLAYED_LIMIT,
    );
    // The last queued track is playing and no re-plan is waiting: prepare more.
    if (index !== tracks.length - 1 || pending.current !== null || continuing.current === key)
      return;
    continuing.current = key;
    void continuation()
      .then((next) => {
        if (next.length && pending.current === null && continuing.current === key)
          pending.current = next;
      })
      .catch(() => {
        // Retried when the track ends.
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, current?.recording.fingerprint, index, tracks, playing]);
  // Put a list in the player. A recording shared with the one that just
  // ended has no source change, so it is restarted directly.
  const commit = (list: PlaylistTrack[], autoPlay: boolean) => {
    setTracks(list);
    setIndex(0);
    if (
      list[0].id === current?.id &&
      list[0].recording.fingerprint === current?.recording.fingerprint
    ) {
      resumeAfterBoundary.current = false;
      if (autoPlay && audio.current) {
        audio.current.currentTime = 0;
        void audio.current.play().catch(() => {
          setPlaying(false);
          setMessage(ui("Playback was paused by your browser. Use the audio controls to resume."));
        });
      }
    } else resumeAfterBoundary.current = autoPlay;
  };
  const cannotContinue = () => {
    setUpdating(false);
    setPlaying(false);
    setMessage(ui("Music could not continue. Check your connection and press play."));
  };
  // Choose what plays next from where the reader actually is (see
  // soundtrack-alignment.ts): skip pieces the reader has passed, and play a
  // filler matched to the current position while the next piece's passage
  // is still ahead.
  const place = (queue: PlaylistTrack[], from: number, autoPlay: boolean) => {
    const decision = alignQueue(queue, from, liveProgress.current, paceSamples.current, Date.now());
    if (decision.kind === "exhausted") {
      setUpdating(true);
      void continuation()
        .then((next) => {
          setUpdating(false);
          if (!next.length) throw Error("empty");
          commit(next, autoPlay);
        })
        .catch(cannotContinue);
      return;
    }
    const rest = queue.slice(decision.index);
    if (decision.kind === "play") {
      commit(rest, autoPlay);
      return;
    }
    setUpdating(true);
    const waiting = rest.map((t) => t.id);
    void fetchPlaylist([...played.current, ...waiting], undefined, { seconds: decision.seconds })
      .then((reply) => {
        setUpdating(false);
        const filler = (reply.playlist?.tracks ?? []).filter((t) => !waiting.includes(t.id));
        // Anchored pieces keep their place after the filler.
        commit(filler.length ? [...filler, ...rest] : rest, autoPlay);
      })
      .catch(() => {
        // Without a filler, playing the next piece early beats silence.
        setUpdating(false);
        commit(rest, autoPlay);
      });
  };
  const advance = (autoPlay: boolean) => {
    const next = pending.current;
    if (next !== null) {
      pending.current = null;
      setUpdating(false);
      if (!next.length) {
        setTracks([]);
        setIndex(0);
        setPlaying(false);
        setMessage(ui("No eligible recording is available for the new passage."));
        return;
      }
      place(next, 0, autoPlay);
    } else place(tracks, index + 1, autoPlay);
  };
  useEffect(() => {
    if (!resumeAfterBoundary.current) return;
    resumeAfterBoundary.current = false;
    const player = audio.current;
    if (player) {
      player.currentTime = 0;
      void player.play().catch(() => {
        setPlaying(false);
        setMessage(ui("Playback was paused by your browser. Use the audio controls to resume."));
      });
    }
  }, [current?.id, current?.recording.fingerprint]);
  const feedback = async (reason: "good_fit" | "poor_fit" | "too_intense") => {
    if (!current || !registered) return;
    try {
      await api("/matching/feedback", "POST", {
        productId: query.data?.productId ?? bookId,
        spine,
        mode,
        recordingId: current.id,
        reason,
      });
      setMessage(ui("Feedback saved privately for your matching preferences."));
      await query.refetch();
    } catch {
      setMessage(ui("Feedback could not be saved. Check your connection and try again."));
    }
  };
  const timestamp = (seconds: number) =>
    `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
  // Closing hides the entire interface. The same mounted audio element keeps
  // playing until the reader pauses it, leaves, or its existing rights check fails.
  return (
    <section
      role="region"
      aria-label={ui("Reading soundtrack")}
      className="reader-soundtrack"
      aria-hidden={!expanded}
      style={{ display: expanded ? undefined : "none" }}
    >
      <header className="soundtrack-heading">
        <span>
          <Music2 size={16} aria-hidden="true" /> {ui("Soundtrack")}
        </span>
        <button type="button" aria-label={ui("Close soundtrack")} onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      {query.isPending && (
        <p className="soundtrack-status" role="status">
          {ui("Finding music for this chapter…")}
        </p>
      )}
      {query.isError && (
        <p className="soundtrack-status" role="alert">
          {ui("Music is temporarily unavailable.")}{" "}
          <button onClick={() => void query.refetch()}>{ui("Retry")}</button>
        </p>
      )}
      {!current && !query.isPending && !query.isError && (
        <p className="soundtrack-status" role="status">
          {ui("No matching music for this passage yet.")}
        </p>
      )}
      {current && (
        <>
          <div className="soundtrack-track">
            <strong>{current.recording.title}</strong>
            <span>
              {current.recording.composer}
              {current.recording.performer ? ` · ${current.recording.performer}` : ""}
            </span>
          </div>
          <audio
            ref={audio}
            hidden
            preload="none"
            src={current.recording.audioUrl}
            onLoadedMetadata={(event) =>
              setDuration(
                Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0,
              )
            }
            onTimeUpdate={(event) => {
              position.current = event.currentTarget.currentTime;
              setElapsed(event.currentTarget.currentTime);
            }}
            onPlay={(event) => {
              setPlaying(true);
              setMessage("");
              document.querySelectorAll<HTMLAudioElement>("audio").forEach((other) => {
                if (other !== event.currentTarget) other.pause();
              });
            }}
            onPause={() => setPlaying(false)}
            onEnded={() => {
              recordListening("completed");
              advance(true);
            }}
            onError={() => {
              setMessage(ui("This recording is unavailable. Choose another track."));
              void query.refetch();
              advance(playing);
            }}
          />
          <div className="soundtrack-playback">
            <button
              className="soundtrack-play"
              type="button"
              aria-label={ui(playing ? "Pause soundtrack" : "Play soundtrack")}
              onClick={() => {
                if (playing) audio.current?.pause();
                else
                  void audio.current
                    ?.play()
                    .catch(() => setMessage(ui("Use play to resume music.")));
              }}
            >
              {playing ? <Pause size={18} /> : <Play size={18} />}
            </button>
            <input
              type="range"
              aria-label={ui("Seek soundtrack")}
              min={0}
              max={duration || 1}
              step={1}
              value={Math.min(elapsed, duration || 1)}
              onChange={(event) => {
                if (audio.current && duration)
                  audio.current.currentTime = Number(event.target.value);
              }}
            />
            <span>{timestamp(elapsed)}</span>
            <button
              type="button"
              aria-label={ui("Skip to next soundtrack recording")}
              onClick={() => {
                recordListening("skipped");
                advance(playing);
              }}
            >
              <SkipForward size={18} />
            </button>
          </div>
        </>
      )}
      <details className="soundtrack-options">
        <summary>{ui("Mood & details")}</summary>
        <div className="soundtrack-preferences">
          <div>
            <label htmlFor="soundtrack-style">{ui("Style")}</label>
            <select
              id="soundtrack-style"
              value={mode}
              onChange={(event) => setMode(event.target.value as Mode)}
            >
              {modes.map((value) => (
                <option key={value} value={value}>
                  {ui(value)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="soundtrack-vocals">{ui("Vocals")}</label>
            <select
              id="soundtrack-vocals"
              value={vocals}
              onChange={(event) => setVocals(event.target.value as Vocals)}
            >
              {vocalsOptions.map((value) => (
                <option key={value} value={value}>
                  {ui(value)}
                </option>
              ))}
            </select>
          </div>
        </div>
        {current && (
          <>
            <p className="soundtrack-attribution">{current.recording.attribution}</p>
            <p className="soundtrack-attribution">
              <a href={current.recording.licenseUrl} target="_blank" rel="noreferrer">
                {current.recording.license}
              </a>{" "}
              ·{" "}
              <a href={current.recording.sourcePage} target="_blank" rel="noreferrer">
                {ui("Recording source")}
              </a>
            </p>
            <p className="soundtrack-attribution">{current.reasons.join(" · ")}</p>
            {registered && (
              <div className="soundtrack-feedback">
                {(["good_fit", "poor_fit", "too_intense"] as const).map((reason) => (
                  <button key={reason} onClick={() => void feedback(reason)}>
                    {ui(
                      reason === "good_fit"
                        ? "Good fit"
                        : reason === "poor_fit"
                          ? "Poor fit"
                          : "Too intense",
                    )}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </details>
      {(message || updating) && (
        <p className="soundtrack-status" role="status">
          {message || ui("New music starts after this track.")}
        </p>
      )}
    </section>
  );
}
