import { useStorefrontLocale } from "./localization";
import { useUiText } from "./ui-text";
import { openBiosync, resolveText, resolveAudio, editionBook } from "./biosync-client";
import { useEffect, useRef, useState, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Headphones,
  Search,
  Download,
  BookOpen,
  SkipBack,
  SkipForward,
  RotateCcw,
  RotateCw,
  Link2,
  Loader2,
} from "lucide-react";
import { toast } from "@/lib/toast";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, useAccount, type CatalogBook } from "./client";
import { type AudioEdition, type Playback, formatTime } from "./domain";
import {
  trackUrl,
  loadEdition,
  saveAudioOffline,
  saveCommercialAudioOffline,
  downloadAudioPackage,
  audioAssetKey,
} from "./audio-client";
import {
  licensedAudioBlob,
  storedLicensedAudio,
  validateLicensedDownload,
} from "./offline-audio-client";
import { offlineAccountId } from "./offline-account";
import { getRecord, getRecords, removeDownload, putRecord } from "./offline";
import { createActivity } from "./reading-activity";
export const narrationLabel = (e: AudioEdition) =>
  e.narration === "human"
    ? "Human narration"
    : e.narration === "computer"
      ? "Computer narration"
      : "Narration unclassified";
export function AudiobooksPage() {
  const { formatMoney, rightsCountry, locale } = useStorefrontLocale();
  const { data } = useAccount();
  const ui = useUiText();
  const [search, setSearch] = useState(""),
    [q, setQ] = useState(""),
    [kind, setKind] = useState("all"),
    [page, setPage] = useState(1),
    [sort, setSort] = useState("title");
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);
  const r = useQuery<{ results: AudioEdition[]; count: number; pages: number }>({
    queryKey: [
      "audio-catalog",
      q,
      kind,
      page,
      sort,
      rightsCountry,
      locale,
      data.user?.id || "guest",
    ],
    queryFn: ({ signal }) =>
      api(
        "/audiobooks?" +
          new URLSearchParams({ search: q, narration: kind, page: String(page), sort }),
        "GET",
        undefined,
        { signal },
      ),
  });
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="page-eyebrow">{ui("FORE AUDIOBOOKS")}</span>
          <h1>
            {ui("Let the story come to you")}
            <span className="gold-text">.</span>
          </h1>
          <p>
            {ui(
              "Commercial and public-domain audiobooks, with narration and rights information clearly marked.",
            )}
          </p>
        </div>
        <Headphones className="audio-heading-icon" size={48} />
      </div>
      <div className="catalog-search">
        <Search size={20} />
        <input
          aria-label={ui("Search audiobooks")}
          placeholder={ui("Search titles, authors, or narrators…")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <div className="collection-toolbar">
        <Tabs
          value={kind}
          onValueChange={(v) => {
            setKind(v);
            setPage(1);
          }}
        >
          <TabsList className="fore-tabs">
            <TabsTrigger value="all">{ui("All voices")}</TabsTrigger>
            <TabsTrigger value="human">{ui("Human")}</TabsTrigger>
            <TabsTrigger value="computer">{ui("Computer")}</TabsTrigger>
          </TabsList>
        </Tabs>
        <Select
          value={sort}
          onValueChange={(v) => {
            setSort(v);
            setPage(1);
          }}
        >
          <SelectTrigger aria-label={ui("Sort audiobooks")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="title">{ui("Title A–Z")}</SelectItem>
            <SelectItem value="new">{ui("Recently added")}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <p className="small muted">
        {r.data?.count ?? "—"}{" "}
        {ui("audiobook editions · Commercial titles and verified public-domain recordings")}
      </p>
      <div className="audio-results" aria-busy={r.isLoading}>
        {r.error ? (
          <p className="notice">
            {r.error.message} <button onClick={() => r.refetch()}>{ui("Retry")}</button>
          </p>
        ) : r.isLoading ? (
          <>
            <p role="status" className="sr-only">
              {ui("Finding recordings…")}
            </p>
            <div className="audio-grid audio-loading" aria-hidden="true">
              {Array.from({ length: 6 }, (_, index) => (
                <div className="audio-card" key={index}>
                  <div className="audio-cover">
                    <Headphones size={36} />
                  </div>
                  <div className="audio-loading-lines">
                    <i />
                    <i />
                    <i />
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : r.data?.results.length ? (
          <div className="audio-grid">
            {r.data.results.map((e) => (
              <a href={"/listen/" + e.id} className="audio-card" key={e.id}>
                <div className="audio-cover">
                  <Headphones size={36} />
                  <span>{e.title}</span>
                </div>
                <div>
                  <span className={"voice-badge " + e.narration}>{ui(narrationLabel(e))}</span>
                  <h2>{e.title}</h2>
                  <p>{e.authors.map((a) => a.name).join(", ")}</p>
                  <span className="small muted">
                    {e.narrator || ui("Narrator not listed")} ·{" "}
                    {e.tracks.length ? `${e.tracks.length} tracks` : ui("Tracks load when opened")}
                    {e.commercial && e.audioPublisher ? ` · ${e.audioPublisher}` : ""}
                  </span>
                  {e.commercial && (
                    <span className="small muted">
                      {e.hasAccess
                        ? ui("In your library")
                        : e.offer
                          ? formatMoney(e.offer.amountMinor, e.offer.currency)
                          : ui("Commercial edition")}
                    </span>
                  )}
                  {e.alignment && (
                    <span className="biosync-badge">
                      <Link2 size={13} />
                      {ui("BioSync · {checked} of {total} tracks checked", {
                        checked: e.coverage?.checkedTracks || 0,
                        total: e.tracks.length,
                      })}
                    </span>
                  )}
                </div>
              </a>
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <Headphones />
            <h2>{ui("No recordings match yet.")}</h2>
            <p>
              {ui(
                "Try another voice or search. Availability follows your storefront and each edition’s rights.",
              )}
            </p>
            <a
              href="https://www.gutenberg.org/browse/categories/2"
              target="_blank"
              rel="noreferrer"
              className="text-link"
            >
              {ui("Explore Gutenberg’s computer-audio catalog")}
            </a>
          </div>
        )}
      </div>
      {(r.data?.pages || 0) > 1 && (
        <div className="pagination">
          <button
            className="button outline"
            disabled={page === 1}
            onClick={() => setPage((p) => p - 1)}
          >
            {ui("Previous")}
          </button>
          <span>
            {page} / {r.data?.pages}
          </span>
          <button
            className="button outline"
            disabled={page === r.data?.pages}
            onClick={() => setPage((p) => p + 1)}
          >
            {ui("Next")}
          </button>
        </div>
      )}
    </>
  );
}
export function AudioDownloads({
  edition,
  book = null,
}: {
  edition: AudioEdition;
  book?: CatalogBook | null;
}) {
  const ui = useUiText();
  const [busy, setBusy] = useState(""),
    [progress, setProgress] = useState(""),
    abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  async function run(kind: string) {
    const controller = new AbortController();
    abort.current = controller;
    setBusy(kind);
    try {
      if (kind === "offline")
        await (edition.commercial
          ? saveCommercialAudioOffline(edition, controller.signal, setProgress)
          : saveAudioOffline(edition, controller.signal, setProgress));
      else if (edition.commercial)
        throw Error(
          "Commercial audiobooks use device-bound offline licenses and cannot be exported as unrestricted ZIP archives.",
        );
      else
        await downloadAudioPackage(
          edition,
          kind === "both" ? book : null,
          controller.signal,
          setProgress,
        );
      toast.success(
        kind === "offline" ? "Recording saved for offline listening" : "Your package is ready",
      );
    } catch (e) {
      if ((e as Error).name !== "AbortError") toast.error((e as Error).message);
    } finally {
      setBusy("");
      setProgress("");
    }
  }
  return (
    <div className="audio-downloads">
      <div className="inline-actions">
        <button className="button outline" disabled={!!busy} onClick={() => run("offline")}>
          <Download size={16} />
          {ui("Save audio offline")}
        </button>
        {!edition.commercial && (
          <button className="button outline" disabled={!!busy} onClick={() => run("audio")}>
            {ui("Audio ZIP")}
          </button>
        )}
        {book && !edition.commercial && (
          <button className="button gold" disabled={!!busy} onClick={() => run("both")}>
            <BookOpen size={16} />
            <Headphones size={16} />
            {ui("Download text + audio")}
          </button>
        )}
      </div>
      {busy && (
        <p role="status" className="small">
          {progress || "Preparing download…"}{" "}
          <button className="text-link" onClick={() => abort.current?.abort()}>
            {ui("Cancel")}
          </button>
        </p>
      )}
    </div>
  );
}
export function BookAudio({ book }: { book: CatalogBook }) {
  const ui = useUiText();
  const result = useQuery<{ results: AudioEdition[] }>({
      queryKey: ["book-audio", book.id],
      queryFn: () => api("/audiobooks?bookId=" + book.id),
      enabled: !book.uploaded,
    }),
    [id, setId] = useState("");
  const editions = result.data?.results || [],
    edition = editions.find((e) => e.id === id) || editions[0];
  if (!edition) return null;
  return (
    <section className="book-audio">
      <div className="section-heading">
        <h2>
          <Headphones size={21} />
          {ui("Also available to listen")}
        </h2>
        <span className="voice-badge">{ui(narrationLabel(edition))}</span>
      </div>
      {editions.length > 1 && (
        <Select value={edition.id} onValueChange={setId}>
          <SelectTrigger aria-label={ui("Audiobook edition")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {editions.map((e) => (
              <SelectItem key={e.id} value={e.id}>
                {e.narrator || e.title} · {ui(narrationLabel(e))}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <p>
        {edition.narrator || ui("Narrator not listed")} · {edition.tracks.length} {ui("tracks")}
      </p>
      <a className="button outline" href={"/listen/" + edition.id}>
        <Headphones size={16} />
        {ui("Open audiobook")}
      </a>
      <RecordingCoverage edition={edition} />
      <AudioDownloads edition={edition} book={book} />
      <p className="small muted">
        {edition.alignment
          ? ui("BioSync · {checked} of {total} tracks checked", {
              checked: edition.coverage?.checkedTracks || 0,
              total: edition.tracks.length,
            }) + ". Checked passages support text/audio handoff."
          : ui(
              "Text and audio can be downloaded together. A verified text-to-audio map is not yet available for this recording.",
            )}
      </p>
    </section>
  );
}
export function AudioPlayerPage({ id }: { id: string }) {
  const ui = useUiText();
  const { data, loading, error } = useAccount();
  const ownerId = data.user?.id || (error ? offlineAccountId() : "");
  const r = useQuery<AudioEdition>({
    queryKey: ["audio", id, ownerId],
    queryFn: () => loadEdition(id, ownerId),
    enabled: !loading,
  });
  if (r.error || !r.data)
    return (
      <div className="empty-state">
        <Headphones />
        <h2>{r.error ? "Recording unavailable" : "Opening recording…"}</h2>
        {r.error && <p>{r.error.message}</p>}
        {r.error && (
          <button className="button outline" onClick={() => void r.refetch()}>
            {ui("Retry")}
          </button>
        )}
      </div>
    );
  return <AudioPlayer key={`${id}:${ownerId}`} edition={r.data} />;
}
function AudioPlayer({ edition: e }: { edition: AudioEdition }) {
  if (e.commercial && !e.hasAccess) return <CommercialAudioPreview edition={e} />;
  return <EntitledAudioPlayer edition={e} />;
}
function CommercialAudioPreview({ edition: e }: { edition: AudioEdition }) {
  const { formatMoney } = useStorefrontLocale();
  const ui = useUiText();
  const price = e.offer ? formatMoney(e.offer.amountMinor, e.offer.currency) : "See price";
  return (
    <>
      <a className="text-link" href="/audiobooks">
        {ui("← Audiobooks")}
      </a>
      <div className="listening-layout">
        <div className="listen-art">
          <Headphones size={55} />
          <h1>{e.title}</h1>
          <p>{e.authors.map((a) => a.name).join(", ")}</p>
          <span className={"voice-badge " + e.narration}>{ui(narrationLabel(e))}</span>
        </div>
        <section className="player-panel">
          <span className="page-eyebrow">{ui("COMMERCIAL AUDIOBOOK")}</span>
          <h2>{price}</h2>
          <p>
            {e.audioPublisher || "Audio publisher"}
            {e.narrator ? ` · Narrated by ${e.narrator}` : ""}
          </p>
          {e.previewAvailable ? (
            <>
              <h3>{ui("Preview")}</h3>
              <audio
                controls
                preload="metadata"
                src={`/api/fore/audio/${encodeURIComponent(e.id)}/preview`}
              />
            </>
          ) : (
            <p className="muted">{ui("A preview is not available for this edition.")}</p>
          )}
          <a className="button gold" href={e.sourceUrl}>
            <BookOpen size={17} />
            {ui("View book & purchase options")}
          </a>
          <p className="small muted">
            {ui(
              "Full playback is unlocked only by an active purchase or eligible subscription entitlement. Offline copies use renewable device-bound licenses.",
            )}
          </p>
        </section>
      </div>
    </>
  );
}
function EntitledAudioPlayer({ edition: e }: { edition: AudioEdition }) {
  const ui = useUiText();
  const { data, signIn, loading } = useAccount(),
    audio = useRef<HTMLAudioElement>(null),
    [index, setIndex] = useState(0),
    [source, setSource] = useState(""),
    [seconds, setSeconds] = useState(0),
    [duration, setDuration] = useState(0),
    [speed, setSpeed] = useState(1),
    [sleep, setSleep] = useState("off"),
    [error, setError] = useState(""),
    [ready, setReady] = useState(false),
    [saveState, setSaveState] = useState(""),
    [conflict, setConflict] = useState(false),
    [playing, setPlaying] = useState(false);
  const track = e.tracks[index],
    sync = useRef<Awaited<ReturnType<typeof openBiosync>> | null>(null),
    conflictFlag = useRef(false),
    version = useRef(0),
    seek = useRef(0),
    resume = useRef(false),
    state = useRef({ trackId: track.id, seconds: 0, speed: 1 }),
    chain = useRef(Promise.resolve()),
    activity = useRef<ReturnType<typeof createActivity> | null>(null);
  state.current = { trackId: track.id, seconds, speed };
  const book = useQuery<CatalogBook>({
    queryKey: ["book", e.bookId],
    queryFn: () => api("/books/" + e.bookId),
    enabled: !!e.bookId,
  });
  useEffect(() => {
    if (!e.commercial) return;
    const owner = data.user?.id || offlineAccountId(),
      element = audio.current;
    const changed = () => {
      if (offlineAccountId() !== owner) {
        element?.pause();
        setSource("");
        setReady(false);
        setError("Your account changed. Reopen this recording after signing in.");
      }
    };
    window.addEventListener("storage", changed);
    window.addEventListener("cove-offline-account-change", changed);
    return () => {
      window.removeEventListener("storage", changed);
      window.removeEventListener("cove-offline-account-change", changed);
    };
  }, [e.commercial, data.user?.id]);
  async function save() {
    if (!ready || conflict) return;
    if (e.commercial && data.user?.id && offlineAccountId() !== data.user.id) return;
    const value = { ...state.current };
    const localId = `playback:${data.user?.id || "guest"}:${e.id}`;
    const local = { id: localId, ...value, version: version.current, pending: true };
    await putRecord("assets", local).catch(() => {});
    if (!e.commercial && e.alignment?.version === 2 && sync.current) {
      try {
        const m = await resolveAudio(e, value.trackId, value.seconds);
        if (m) await sync.current.save(e, m, "audio");
      } catch (error) {
        setSaveState((error as Error).message);
        if ((error as any).status === 409) {
          conflictFlag.current = true;
          setConflict(true);
          audio.current?.pause();
          return;
        }
      }
    }
    if (!data.user) return;
    setSaveState("Saving…");
    chain.current = chain.current
      .catch(() => {})
      .then(async () => {
        try {
          const p = await api("/audio/" + e.id + "/playback", "PUT", {
            ...value,
            version: version.current,
          });
          version.current = p.version;
          await putRecord("assets", { ...local, version: p.version, pending: false }).catch(
            () => {},
          );
          setSaveState(ui("Position saved"));
        } catch (err) {
          setSaveState((err as Error).message);
          if ((err as any).status === 409) {
            conflictFlag.current = true;
            setConflict(true);
            audio.current?.pause();
          }
        }
      });
    await chain.current;
  }
  useEffect(() => {
    if (loading) return;
    const element = audio.current;
    let canceled = false;
    (async () => {
      let p: Playback | null = null;
      const local = await getRecord("assets", `playback:${data.user?.id || "guest"}:${e.id}`).catch(
        () => null,
      );
      if (data.user) {
        try {
          p = await api("/audio/" + e.id + "/playback");
          if (local?.pending && local.version === (p?.version || 0)) p = local;
          else if (local?.pending)
            toast.message("A newer position was saved on another device. Using that bookmark.");
        } catch {
          p = local || null;
          setSaveState("Offline · position is saved on this device");
        }
      } else p = local || null;
      const params = new URLSearchParams(location.search);
      let next = p ? e.tracks.findIndex((t) => t.id === p!.trackId) : 0;
      let at = p?.seconds || 0;
      version.current = p?.version || 0;
      setSpeed(p?.speed || 1);
      if (!e.commercial && e.bookId) {
        sync.current = await openBiosync(e.bookId, data.user?.id || null);
        const pos = sync.current.current;
        if (
          pos &&
          pos.edition_id === e.id &&
          pos.epub_sha256 === e.epubSha256 &&
          e.tracks.some((t) => t.id === pos.track_id && t.sha256 === pos.audio_sha256)
        ) {
          next = e.tracks.findIndex((t) => t.id === pos.track_id);
          at = pos.seconds;
        }
      }
      if (!e.commercial && params.get("fromText") === "1") {
        const cfi = params.get("cfi"),
          hash = params.get("hash") || "";
        const m = cfi ? await resolveText(e, cfi, hash) : null;
        if (m) {
          next = e.tracks.findIndex((t) => t.id === m.trackId);
          at = m.seconds;
          resume.current = true;
          toast.message("Biosync: continuing from your text passage");
        } else
          toast.message(
            "No checked audio match for this passage. Your listening bookmark is preserved.",
          );
      }
      if (canceled) return;
      seek.current = at;
      setSeconds(at);
      setIndex(Math.max(0, next));
      setReady(true);
    })().catch((err) => {
      setError((err as Error).message);
      setReady(!data.user);
    });
    return () => {
      canceled = true;
      element?.pause();
    };
  }, [e, data.user, loading]);
  useEffect(() => {
    if (!ready) return;
    let canceled = false,
      blobUrl = "";
    setError("");
    setSource("");
    (async () => {
      const cached = e.commercial
        ? await licensedAudioBlob(e, track)
        : (await getRecord("assets", audioAssetKey(e, track)).catch(() => null))?.blob;
      if (canceled) return;
      if (cached) {
        blobUrl = URL.createObjectURL(cached);
        setSource(blobUrl);
      } else setSource(trackUrl(e.id, track.id));
    })().catch((failure: unknown) => {
      audio.current?.pause();
      if (!canceled)
        setError(
          failure instanceof Error ? failure.message : "Offline audio could not be verified.",
        );
    });
    return () => {
      canceled = true;
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [e, track, ready]);
  useEffect(() => {
    if (!e.commercial || !source.startsWith("blob:")) return;
    let checking = false,
      canceled = false;
    const check = async () => {
      if (checking || canceled) return;
      checking = true;
      try {
        const record = await storedLicensedAudio(e.id);
        if (!record) throw new Error("Offline access ended. Reconnect to Cove to continue.");
        await validateLicensedDownload(record, offlineAccountId(), e);
      } catch (failure) {
        audio.current?.pause();
        if (!canceled) {
          setSource("");
          setError(failure instanceof Error ? failure.message : "Offline access ended.");
        }
      } finally {
        checking = false;
      }
    };
    const timer = setInterval(() => void check(), 15_000);
    const accountChanged = () => void check();
    window.addEventListener("storage", accountChanged);
    window.addEventListener("cove-offline-account-change", accountChanged);
    void check();
    return () => {
      canceled = true;
      clearInterval(timer);
      window.removeEventListener("storage", accountChanged);
      window.removeEventListener("cove-offline-account-change", accountChanged);
    };
  }, [e, source]);
  useEffect(() => {
    if (!ready) return;
    const a = createActivity(
      e.commercial ? e.id : e.bookId || e.gutenbergId,
      data.user?.id || null,
      "listen",
    );
    activity.current = a;
    return () => {
      a.stop();
      activity.current = null;
    };
  }, [e.id, data.user?.id, ready]);
  useEffect(() => {
    const timer = setInterval(() => {
      if (audio.current && !audio.current.paused) void save();
    }, 15000);
    const hide = () => {
      if (document.visibilityState === "hidden") void save();
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [ready, conflict, data.user?.id]);
  useEffect(() => {
    if (audio.current) audio.current.playbackRate = speed;
  }, [speed, source]);
  useEffect(() => {
    if (sleep === "off") return;
    const t = setTimeout(
      () => {
        audio.current?.pause();
        setSleep("off");
        toast.message("Sleep timer finished");
      },
      Number(sleep) * 60000,
    );
    return () => clearTimeout(t);
  }, [sleep]);
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: e.title,
      artist: e.narrator || e.authors.map((a) => a.name).join(", "),
      album: track.title,
    });
    const handlers: Record<string, () => void> = {
      play: () => {
        void audio.current?.play();
      },
      pause: () => audio.current?.pause(),
      seekbackward: () => {
        if (audio.current) audio.current.currentTime = Math.max(0, audio.current.currentTime - 15);
      },
      seekforward: () => {
        if (audio.current)
          audio.current.currentTime = Math.min(
            audio.current.duration || 0,
            audio.current.currentTime + 15,
          );
      },
    };
    for (const [name, fn] of Object.entries(handlers))
      try {
        navigator.mediaSession.setActionHandler(name as MediaSessionAction, fn);
      } catch {}
    return () => {
      for (const name of Object.keys(handlers))
        navigator.mediaSession.setActionHandler(name as MediaSessionAction, null);
    };
  }, [e.id, track.title]);
  async function selectTrack(i: number, autoplay = false) {
    if (i < 0 || i >= e.tracks.length) return;
    audio.current?.pause();
    await save();
    seek.current = 0;
    resume.current = autoplay;
    setSeconds(0);
    setIndex(i);
  }
  const readHref = e.bookId
    ? `/read/${e.bookId}?audioEdition=${encodeURIComponent(e.id)}&track=${encodeURIComponent(track.id)}&at=${seconds}`
    : "";
  return (
    <>
      <a className="text-link" href="/audiobooks">
        {ui("← Audiobooks")}
      </a>
      <div className="listening-layout">
        <div className="listen-art">
          <Headphones size={55} />
          <h1>{e.title}</h1>
          <p>{e.authors.map((a) => a.name).join(", ")}</p>
          <span className={"voice-badge " + e.narration}>{ui(narrationLabel(e))}</span>
        </div>
        <section className="player-panel">
          <span className="page-eyebrow">{ui("NOW LISTENING")}</span>
          <h2>{track.title}</h2>
          <p>{e.narrator || ui("Narrator not listed")}</p>
          <audio
            ref={audio}
            src={source || undefined}
            controls
            preload="auto"
            onLoadedMetadata={() => {
              if (audio.current) {
                audio.current.currentTime = Math.min(
                  seek.current,
                  audio.current.duration || seek.current,
                );
                audio.current.playbackRate = speed;
                setDuration(audio.current.duration);
                if (resume.current) {
                  resume.current = false;
                  void audio.current.play().catch(() => setError("Press play to continue."));
                }
              }
            }}
            onTimeUpdate={() => {
              if (audio.current) {
                state.current.seconds = audio.current.currentTime;
                activity.current?.mediaPosition(
                  audio.current.currentTime,
                  audio.current.playbackRate,
                );
                setSeconds(audio.current.currentTime);
              }
            }}
            onPlay={() => {
              setPlaying(true);
              activity.current?.setPlaying(
                !audio.current?.seeking && (audio.current?.readyState || 0) >= 3,
              );
            }}
            onWaiting={() => activity.current?.setPlaying(false)}
            onStalled={() => activity.current?.setPlaying(false)}
            onSeeking={() => activity.current?.setPlaying(false)}
            onPlaying={() => activity.current?.setPlaying(true)}
            onSeeked={() =>
              activity.current?.setPlaying(
                !!audio.current && !audio.current.paused && audio.current.readyState >= 3,
              )
            }
            onPause={() => {
              setPlaying(false);
              activity.current?.setPlaying(false);
              void save();
            }}
            onEnded={() => {
              activity.current?.setPlaying(false);
              if (index < e.tracks.length - 1) {
                void selectTrack(index + 1, true);
              } else if (data.user && (e.commercial || e.bookId)) {
                // Commercial audiobooks can be subscription-only and have no associated ebook.
                const completion = e.commercial
                  ? api("/audio/" + encodeURIComponent(e.id) + "/complete", "POST")
                  : api("/library", "POST", {
                      bookId: e.bookId,
                      status: "finished",
                      progress: 1,
                    });
                void completion
                  .then(() => {
                    toast.success("Audiobook finished");
                  })
                  .catch((err: Error) => {
                    toast.error(
                      "Finished listening, but completion could not be saved: " + err.message,
                    );
                  });
              }
            }}
            onError={() => {
              if (source)
                setError("This track could not be loaded. Retry or choose a downloaded track.");
            }}
          />
          <div className="player-controls">
            <button
              className="icon-button"
              disabled={index === 0 || !ready}
              onClick={() => selectTrack(index - 1)}
              aria-label={ui("Previous track")}
            >
              <SkipBack size={22} />
            </button>
            <button
              className="icon-button"
              aria-label={ui("Rewind 15 seconds")}
              onClick={() => {
                if (audio.current) audio.current.currentTime = Math.max(0, seconds - 15);
              }}
            >
              <RotateCcw size={22} />
              <small>15</small>
            </button>
            <span>
              {formatTime(seconds)} / {Number.isFinite(duration) ? formatTime(duration) : "—"}
            </span>
            <button
              className="icon-button"
              aria-label={ui("Forward 15 seconds")}
              onClick={() => {
                if (audio.current) audio.current.currentTime = Math.min(duration, seconds + 15);
              }}
            >
              <RotateCw size={22} />
              <small>15</small>
            </button>
            <button
              className="icon-button"
              disabled={index === e.tracks.length - 1 || !ready}
              onClick={() => selectTrack(index + 1)}
              aria-label={ui("Next track")}
            >
              <SkipForward size={22} />
            </button>
          </div>
          <div className="review-options">
            <Select value={String(speed)} onValueChange={(v) => setSpeed(Number(v))}>
              <SelectTrigger aria-label={ui("Playback speed")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3].map((v) => (
                  <SelectItem key={v} value={String(v)}>
                    {v}
                    {ui("× speed")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={sleep} onValueChange={setSleep}>
              <SelectTrigger aria-label={ui("Sleep timer")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="off">{ui("Sleep timer off")}</SelectItem>
                {[5, 15, 30, 45, 60].map((v) => (
                  <SelectItem key={v} value={String(v)}>
                    {ui("Stop after")} {v} {ui("minutes")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {error && (
            <p className="notice">
              {error} <button onClick={() => audio.current?.load()}>{ui("Retry")}</button>
            </p>
          )}
          {conflict && (
            <p className="notice">
              {ui("Another device has a newer position.")}{" "}
              <button onClick={() => location.reload()}>{ui("Load latest position")}</button>
            </p>
          )}
          <p className="small muted" role="status">
            {data.user ? (
              saveState || "Your position saves as you listen."
            ) : (
              <button className="text-link" onClick={signIn}>
                {ui("Sign in to sync listening across devices")}
              </button>
            )}
          </p>
          {e.bookId && (
            <a
              className="button gold"
              href={readHref}
              onClick={async (event) => {
                event.preventDefault();
                audio.current?.pause();
                await save();
                if (conflictFlag.current) return;
                location.href = readHref;
              }}
            >
              <BookOpen size={17} />
              {e.alignment ? "Biosync · switch to text" : "Open text edition"}
            </a>
          )}
          <p className="small muted">
            {e.alignment
              ? ui("BioSync · {checked} of {total} tracks checked", {
                  checked: e.coverage?.checkedTracks || 0,
                  total: e.tracks.length,
                }) +
                ". Timing is checked automatically. Introductions and unmatched passages are excluded."
              : ui(
                  "This recording has no verified text alignment yet. Your text and listening bookmarks are kept separately.",
                )}
          </p>
          <RecordingCoverage edition={e} />
          <AudioDownloads edition={e} book={book.data || (e.bookId ? editionBook(e) : null)} />
          <a className="text-link small" href={e.sourceUrl} target="_blank" rel="noreferrer">
            {ui("Recording / edition details")}
          </a>
        </section>
      </div>
      <section className="track-list">
        <div className="section-heading">
          <h2>{ui("Tracks")}</h2>
          <span className="muted">
            {e.tracks.length} {ui("tracks")}
          </span>
        </div>
        {e.tracks.map((t, i) => (
          <div key={t.id} className={index === i ? "active" : ""}>
            <button disabled={!ready} onClick={() => selectTrack(i)}>
              <span>{String(i + 1).padStart(2, "0")}</span>
              <strong>{t.title}</strong>
              <span>
                {t.duration ? formatTime(t.duration) : ""}
                {index === i && playing ? " · Playing" : ""}
              </span>
            </button>
            {!e.commercial && (
              <a href={trackUrl(e.id, t.id)} download aria-label={"Download " + t.title}>
                <Download size={17} />
              </a>
            )}
          </div>
        ))}
      </section>
    </>
  );
}
export function OfflineDownloads() {
  const ui = useUiText();
  const { data, error } = useAccount();
  const ownerId = data.user?.id || (error ? offlineAccountId() : "");
  const [rows, setRows] = useState<any[]>([]);
  const load = useCallback(async () => {
    const records = (await getRecords("downloads")).filter((row) =>
      row.edition?.commercial || row.edition?.id?.startsWith("ca_")
        ? !!ownerId && row.ownerId === ownerId && !!row.commercialLicense?.receipt
        : true,
    );
    const visible = await Promise.all(
      records.map(async (row) => {
        if (!row.edition?.commercial) return row;
        try {
          await validateLicensedDownload(row, ownerId);
          return { ...row, offlineReady: true };
        } catch {
          return { ...row, offlineReady: false };
        }
      }),
    );
    setRows(visible);
  }, [ownerId]);
  useEffect(() => {
    void load().catch((failure: unknown) =>
      toast.error(
        failure instanceof Error ? failure.message : "Saved downloads could not be loaded.",
      ),
    );
  }, [load]);
  return (
    <section className="offline-downloads">
      <h2>{ui("Saved on this device")}</h2>
      {rows.filter((row) => !row.edition?.commercial || row.ownerId === ownerId).length ? (
        rows
          .filter((row) => !row.edition?.commercial || row.ownerId === ownerId)
          .map((r) => (
            <div className="offline-item" key={r.id}>
              <div>
                <a href={r.kind === "audio" ? "/listen/" + r.edition.id : "/read/" + r.book.id}>
                  {r.title}
                </a>
                <p className="small muted">
                  {(r.bytes / 1024 / 1024).toFixed(1)} MB ·{" "}
                  {r.offlineReady === false
                    ? "Reconnect and save again to renew access"
                    : r.complete
                      ? "Available offline"
                      : "Partially downloaded · open to resume"}
                  {r.commercialLicense?.expiresAt && (
                    <>
                      {" "}
                      {ui("· Access expires")}{" "}
                      {new Date(r.commercialLicense.expiresAt).toLocaleDateString()}
                    </>
                  )}
                </p>
              </div>
              <button
                className="text-link"
                onClick={() =>
                  removeDownload(r.id)
                    .then(load)
                    .catch((e) => toast.error(e.message))
                }
              >
                {ui("Remove download")}
              </button>
            </div>
          ))
      ) : (
        <p className="muted">
          {ui(
            "Use “Save offline” on a book or recording. Downloads stay in this browser until you remove them or clear site data.",
          )}
        </p>
      )}
    </section>
  );
}

function RecordingCoverage({ edition }: { edition: AudioEdition }) {
  const ui = useUiText();
  if (edition.commercial) return null;
  const coverage = edition.coverage;
  if (!coverage)
    return <p className="small muted">{ui("Recent storage verification is pending.")}</p>;
  return (
    <div className="small muted" aria-live="polite">
      <p>
        {coverage.completeRecording
          ? ui("All {total} tracks passed recent storage checks.", { total: coverage.totalTracks })
          : ui(
              "{prepared} of {total} tracks passed recent storage checks. Remaining tracks may need an online connection.",
              { prepared: coverage.preparedTracks, total: coverage.totalTracks },
            )}
      </p>
      <p>
        {ui(
          "{checked} of {total} tracks have verified passage timing. Whole-book text coverage has not been verified.",
          { checked: coverage.checkedTracks, total: coverage.totalTracks },
        )}
      </p>
    </div>
  );
}
