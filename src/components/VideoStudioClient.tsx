"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { translateStatus, type Locale } from "@/i18n/format";

interface StudioJob {
  id: string;
  job_type: string;
  status: string;
  progress_pct: number;
  error_message: string | null;
  created_at: string;
}

interface InitialProjectData {
  id: string;
  title: string;
  courseId: string;
  lessonId: string;
  status: string;
  edlJson: Record<string, unknown>;
  videoUrl: string | null;
  vttText: string | null;
  jobs: StudioJob[];
}

interface VideoClipSegment {
  id: string;
  startSec: number;
  endSec: number;
  label: string;
}

function parseVttCpsWarnings(vttText: string): number {
  const blocks = vttText.replace(/\r\n/g, "\n").split(/\n{2,}/);
  let highCpsCount = 0;
  for (const block of blocks) {
    const lines = block.trim().split("\n");
    const timingLine = lines.find((l) => l.includes("-->"));
    if (!timingLine) continue;
    const [startRaw, endRaw] = timingLine.split("-->").map((s) => s.trim().split(" ")[0]);
    const toSec = (t: string) => {
      const parts = t.split(":").map(Number);
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
      if (parts.length === 2) return parts[0] * 60 + parts[1];
      return 0;
    };
    const dur = Math.max(0.1, toSec(endRaw) - toSec(startRaw));
    const text = lines
      .slice(lines.indexOf(timingLine) + 1)
      .join(" ")
      .replace(/<[^>]+>/g, "")
      .trim();
    if (text.length / dur > 20) {
      highCpsCount += 1;
    }
  }
  return highCpsCount;
}

export function VideoStudioClient({
  courses,
  lessons,
  recentProjects,
  initialCourseId,
  initialLessonId,
  initialProject,
  aiConfigured,
  locale,
}: {
  courses: { id: string; title_es: string; title_en: string }[];
  lessons: { id: string; course_id: string; title_es: string; title_en: string }[];
  recentProjects: { id: string; title: string; status: string; created_at: string }[];
  initialCourseId: string;
  initialLessonId: string;
  initialProject?: InitialProjectData | null;
  aiConfigured: boolean;
  locale: Locale;
}) {
  const router = useRouter();
  const isEs = locale === "es";

  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const extraStreamsRef = useRef<MediaStream[]>([]);
  const pipIntervalRef = useRef<number | null>(null);
  const vuRafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const edlInit = initialProject?.edlJson ?? {};
  const initTrimStart = typeof edlInit.trimStartSec === "number" ? edlInit.trimStartSec : 0;
  const initTrimEnd = typeof edlInit.trimEndSec === "number" ? edlInit.trimEndSec : 0;
  const initClips = Array.isArray((edlInit.tracks as { videoClips?: unknown } | undefined)?.videoClips)
    ? ((edlInit.tracks as { videoClips: VideoClipSegment[] }).videoClips)
    : [];

  const [projectId, setProjectId] = useState<string | null>(initialProject?.id ?? null);
  const [title, setTitle] = useState(
    initialProject?.title || (isEs ? "Nueva video lección" : "New video lesson")
  );
  const [courseId, setCourseId] = useState(initialProject?.courseId ?? initialCourseId);
  const [lessonId, setLessonId] = useState(initialProject?.lessonId ?? initialLessonId);

  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedVideoDeviceId, setSelectedVideoDeviceId] = useState("");
  const [selectedAudioDeviceId, setSelectedAudioDeviceId] = useState("");
  const [vuLevel, setVuLevel] = useState(0);

  const [recordingState, setRecordingState] = useState<"idle" | "previewing" | "recording" | "recorded">(
    initialProject?.videoUrl ? "recorded" : "idle"
  );
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(initialProject?.videoUrl ?? null);
  const [trimStartSec, setTrimStartSec] = useState(initTrimStart);
  const [trimEndSec, setTrimEndSec] = useState<number>(initTrimEnd);
  const [durationSec, setDurationSec] = useState<number>(initTrimEnd);
  const [videoClips, setVideoClips] = useState<VideoClipSegment[]>(initClips);
  const [jobs, setJobs] = useState<StudioJob[]>(initialProject?.jobs ?? []);
  const [vttText, setVttText] = useState(
    initialProject?.vttText ??
      (isEs
        ? "WEBVTT\n\n00:00:00.000 --> 00:00:05.000\nBienvenidos a esta lección de Frateli.\n"
        : "WEBVTT\n\n00:00:00.000 --> 00:00:05.000\nWelcome to this Frateli lesson.\n")
  );

  const [aiTopic, setAiTopic] = useState("");
  const [teleprompter, setTeleprompter] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [publishedTarget, setPublishedTarget] = useState<{ courseId: string; lessonId: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const courseLessons = lessons.filter((l) => l.course_id === courseId);
  const highCpsCues = useMemo(() => parseVttCpsWarnings(vttText), [vttText]);

  function stopMediaResources() {
    if (pipIntervalRef.current !== null) {
      window.clearInterval(pipIntervalRef.current);
      pipIntervalRef.current = null;
    }
    if (vuRafRef.current !== null) {
      window.cancelAnimationFrame(vuRafRef.current);
      vuRafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    setVuLevel(0);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    extraStreamsRef.current.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    extraStreamsRef.current = [];
  }

  useEffect(() => {
    return () => {
      stopMediaResources();
      if (recordedUrl && recordedUrl.startsWith("blob:")) {
        URL.revokeObjectURL(recordedUrl);
      }
    };
  }, [recordedUrl]);

  async function refreshDeviceList() {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      const devices = await navigator.mediaDevices.enumerateDevices();
      setVideoDevices(devices.filter((d) => d.kind === "videoinput"));
      setAudioDevices(devices.filter((d) => d.kind === "audioinput"));
    } catch {
      // Ignore device enumeration issues
    }
  }

  function startVuMeter(stream: MediaStream) {
    try {
      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length === 0 || typeof AudioContext === "undefined") return;
      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(new MediaStream(audioTracks));
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      audioCtxRef.current = ctx;

      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteTimeDomainData(data);
        let peak = 0;
        for (let i = 0; i < data.length; i++) {
          const norm = Math.abs(data[i] - 128) / 128;
          if (norm > peak) peak = norm;
        }
        setVuLevel(Math.min(100, Math.round(peak * 140)));
        vuRafRef.current = window.requestAnimationFrame(tick);
      };
      vuRafRef.current = window.requestAnimationFrame(tick);
    } catch {
      // AudioContext unavailable
    }
  }

  async function saveChunkToOpfs(blob: Blob) {
    try {
      if (!("storage" in navigator) || !navigator.storage.getDirectory) return;
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle("frateli-studio-recovery.webm", { create: true });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
    } catch {
      // OPFS optional
    }
  }

  async function recoverFromOpfs() {
    try {
      if (!("storage" in navigator) || !navigator.storage.getDirectory) return;
      const root = await navigator.storage.getDirectory();
      const handle = await root.getFileHandle("frateli-studio-recovery.webm");
      const file = await handle.getFile();
      if (file.size > 0) {
        loadRecordedBlob(file);
        setStatusMsg(isEs ? "Grabación recuperada desde OPFS." : "Recording recovered from OPFS.");
      }
    } catch {
      setErrorMsg(isEs ? "No hay grabación previa guardada en OPFS." : "No OPFS recovery file found.");
    }
  }

  function loadRecordedBlob(blob: Blob) {
    if (recordedUrl && recordedUrl.startsWith("blob:")) URL.revokeObjectURL(recordedUrl);
    const url = URL.createObjectURL(blob);
    setRecordedBlob(blob);
    setRecordedUrl(url);
    setRecordingState("recorded");
  }

  async function startCapture(mode: "camera" | "screen" | "pip") {
    setErrorMsg(null);
    try {
      stopMediaResources();
      let stream: MediaStream;
      const audioConstraint: boolean | MediaTrackConstraints = selectedAudioDeviceId
        ? { deviceId: { exact: selectedAudioDeviceId } }
        : true;
      const videoConstraint: boolean | MediaTrackConstraints = selectedVideoDeviceId
        ? { deviceId: { exact: selectedVideoDeviceId } }
        : true;

      if (mode === "camera") {
        stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraint,
          audio: audioConstraint,
        });
      } else if (mode === "screen") {
        const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        extraStreamsRef.current.push(display);
        try {
          const mic = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint });
          extraStreamsRef.current.push(mic);
          stream = new MediaStream([...display.getVideoTracks(), ...mic.getAudioTracks()]);
        } catch {
          stream = display;
        }
      } else {
        // Screen + Camera PiP composite onto 1280x720 canvas
        const display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        const cam = await navigator.mediaDevices.getUserMedia({
          video: videoConstraint,
          audio: audioConstraint,
        });
        extraStreamsRef.current.push(display, cam);

        const screenVid = document.createElement("video");
        screenVid.srcObject = display;
        screenVid.muted = true;
        await screenVid.play();

        const camVid = document.createElement("video");
        camVid.srcObject = cam;
        camVid.muted = true;
        await camVid.play();

        const canvas = document.createElement("canvas");
        canvas.width = 1280;
        canvas.height = 720;
        const ctx = canvas.getContext("2d");

        pipIntervalRef.current = window.setInterval(() => {
          if (!ctx) return;
          ctx.fillStyle = "#0B1120";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(screenVid, 0, 0, canvas.width, canvas.height);
          const pipW = 288;
          const pipH = 162;
          const pipX = canvas.width - pipW - 24;
          const pipY = canvas.height - pipH - 24;
          ctx.fillStyle = "#1D4ED8";
          ctx.fillRect(pipX - 3, pipY - 3, pipW + 6, pipH + 6);
          ctx.drawImage(camVid, pipX, pipY, pipW, pipH);
        }, 33);

        const canvasStream = canvas.captureStream(30);
        stream = new MediaStream([
          ...canvasStream.getVideoTracks(),
          ...cam.getAudioTracks(),
        ]);
      }

      streamRef.current = stream;
      if (liveVideoRef.current) {
        liveVideoRef.current.srcObject = stream;
      }
      startVuMeter(stream);
      void refreshDeviceList();
      setRecordingState("previewing");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not access camera/screen");
    }
  }

  function startRecording() {
    if (!streamRef.current) return;
    setErrorMsg(null);
    chunksRef.current = [];
    const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9,opus")
      ? "video/webm;codecs=vp9,opus"
      : "video/webm";

    const recorder = new MediaRecorder(streamRef.current, { mimeType });
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) {
        chunksRef.current.push(ev.data);
        const partial = new Blob(chunksRef.current, { type: mimeType });
        void saveChunkToOpfs(partial);
      }
    };
    recorder.onstop = () => {
      const fullBlob = new Blob(chunksRef.current, { type: mimeType });
      loadRecordedBlob(fullBlob);
      stopMediaResources();
    };

    recorderRef.current = recorder;
    recorder.start(3000);
    setRecordingState("recording");
  }

  function stopRecording() {
    recorderRef.current?.stop();
  }

  function splitAtPlayhead() {
    const t = previewVideoRef.current
      ? Number(previewVideoRef.current.currentTime.toFixed(1))
      : Number(((trimStartSec + trimEndSec) / 2).toFixed(1));
    const effectiveEnd = trimEndSec > trimStartSec ? trimEndSec : durationSec || t + 1;
    if (t <= trimStartSec || t >= effectiveEnd) return;
    setVideoClips([
      { id: "clip-1", startSec: trimStartSec, endSec: t, label: "Clip 1" },
      { id: "clip-2", startSec: t, endSec: effectiveEnd, label: "Clip 2" },
    ]);
    setStatusMsg(
      isEs
        ? `Clip dividido en ${t}s (2 segmentos en EDL).`
        : `Split clip at ${t}s (2 EDL segments).`
    );
  }

  async function saveEdlDraft() {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      let targetId = projectId;
      if (!targetId) {
        const createRes = await fetch("/api/studio/projects", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title,
            courseId: courseId || null,
            lessonId: lessonId || null,
            contentLocale: locale,
          }),
        });
        const createData = await createRes.json();
        if (!createRes.ok) throw new Error(createData.error);
        targetId = createData.projectId as string;
        setProjectId(targetId);
      }

      const edlJson = {
        schemaVersion: 1,
        trimStartSec,
        trimEndSec: trimEndSec > trimStartSec ? trimEndSec : null,
        tracks: {
          videoClips:
            videoClips.length > 0
              ? videoClips
              : [{ id: "clip-1", startSec: trimStartSec, endSec: trimEndSec || durationSec, label: "Main" }],
          captions: vttText,
        },
      };

      const patchRes = await fetch(`/api/studio/projects/${targetId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          courseId: courseId || null,
          lessonId: lessonId || null,
          edlJson,
        }),
      });
      const patchData = await patchRes.json();
      if (!patchRes.ok) throw new Error(patchData.error);
      setStatusMsg(isEs ? "Borrador EDL guardado en el proyecto." : "EDL draft saved to project.");
      router.refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Save draft failed");
    } finally {
      setBusy(false);
    }
  }

  async function refreshProjectStatus() {
    if (!projectId) return;
    const res = await fetch(`/api/studio/projects/${projectId}`);
    if (res.ok) {
      const data = await res.json();
      setJobs(data.jobs || []);
    }
  }

  async function generateScript() {
    if (!aiTopic.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/ai/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "video_script",
          courseId: courseId || undefined,
          topic: aiTopic,
          durationMinutes: 4,
          locale,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setTeleprompter(data.draft.teleprompterScript);
      if (!title || title.startsWith("Nueva") || title.startsWith("New")) {
        setTitle(data.draft.title);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "AI script failed");
    } finally {
      setBusy(false);
    }
  }

  async function publishVideo() {
    if (!recordedBlob) {
      setErrorMsg(isEs ? "Primero graba o carga un video." : "Record or load a video first.");
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      let activeProjectId = projectId;
      if (!activeProjectId) {
        const createRes = await fetch("/api/studio/projects", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title,
            courseId: courseId || null,
            lessonId: lessonId || null,
            contentLocale: locale,
          }),
        });
        const createData = await createRes.json();
        if (!createRes.ok) throw new Error(createData.error);
        activeProjectId = createData.projectId as string;
        setProjectId(activeProjectId);
      }

      const initRes = await fetch(`/api/studio/projects/${activeProjectId}/uploads/init`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contentType: recordedBlob.type || "video/webm",
          fileName: "recording.webm",
          fileSizeBytes: recordedBlob.size,
        }),
      });
      const initData = await initRes.json();
      if (!initRes.ok) throw new Error(initData.error);

      const edl = {
        schemaVersion: 1,
        trimStartSec,
        trimEndSec: trimEndSec > trimStartSec ? trimEndSec : null,
        tracks: {
          videoClips,
        },
      };

      if (initData.uploadMode === "s3_presigned" && initData.presignedPutUrl) {
        const putRes = await fetch(initData.presignedPutUrl, {
          method: "PUT",
          headers: { "Content-Type": recordedBlob.type || "video/webm" },
          body: recordedBlob,
        });
        if (!putRes.ok) throw new Error("Failed direct S3/R2 upload");

        const completeRes = await fetch(`/api/studio/projects/${activeProjectId}/uploads/complete`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            assetId: initData.assetId,
            lessonId: lessonId || null,
            edl,
            vttText,
            durationSec,
            totalSizeBytes: recordedBlob.size,
          }),
        });
        if (!completeRes.ok) throw new Error("Failed to finalize video project");
      } else {
        const form = new FormData();
        form.append("file", recordedBlob, "recording.webm");
        form.append("assetId", initData.assetId);
        if (lessonId) form.append("lessonId", lessonId);
        form.append("edlJson", JSON.stringify(edl));
        form.append("vttText", vttText);
        form.append("durationSec", String(Math.round(durationSec)));

        const completeRes = await fetch(`/api/studio/projects/${activeProjectId}/uploads/complete`, {
          method: "POST",
          body: form,
        });
        if (!completeRes.ok) throw new Error("Failed to save local video");
      }

      if (courseId && lessonId) {
        setPublishedTarget({ courseId, lessonId });
      }
      setStatusMsg(
        isEs
          ? "Video guardado, encolado para optimización FFmpeg y publicado en la lección."
          : "Video saved, queued for FFmpeg optimization, and published to lesson."
      );
      void refreshProjectStatus();
      router.refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Publish failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <section className="card stack">
        <h1 style={{ margin: 0 }}>{isEs ? "Frateli Video Studio — Grabación y Edición" : "Frateli Video Studio — Record & Edit"}</h1>
        <p className="prose" style={{ color: "var(--text-secondary)", margin: 0 }}>
          {isEs
            ? "Graba cámara o pantalla con respaldo local OPFS, recorta tiempos con teclado, edita subtítulos WebVTT y publica directo al curso."
            : "Record camera or screen with OPFS crash recovery, trim via keyboard, edit WebVTT captions, and publish directly to your course."}
        </p>
        <div aria-live="polite">
          {errorMsg && <div className="alert alert-error" role="alert">{errorMsg}</div>}
          {statusMsg && (
            <div className="alert alert-success stack">
              <span>{statusMsg}</span>
              {publishedTarget && (
                <div>
                  <Link
                    href={`/teach/courses/${publishedTarget.courseId}?suggestedLessonId=${publishedTarget.lessonId}`}
                    className="btn btn-primary"
                  >
                    {isEs
                      ? "Sugerencias IA: Crear apoyo estilo Napkin y práctica automática →"
                      : "AI Suggestions: Create Napkin study support & auto practice →"}
                  </Link>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      <section className="grid-2">
        {/* Recorder & Preview */}
        <div className="card stack">
          <h2>{isEs ? "1. Captura de video" : "1. Video Capture"}</h2>
          <div className="row">
            <button type="button" className="btn btn-primary" onClick={() => startCapture("camera")}>
              {isEs ? "Activar cámara y micrófono" : "Enable camera & mic"}
            </button>
            <button type="button" className="btn" onClick={() => startCapture("screen")}>
              {isEs ? "Capturar pantalla" : "Capture screen"}
            </button>
            <button type="button" className="btn" onClick={() => startCapture("pip")}>
              {isEs ? "Pantalla + Cámara (PiP)" : "Capture Screen + Camera (PiP)"}
            </button>
            <button type="button" className="btn" onClick={recoverFromOpfs}>
              {isEs ? "Recuperar OPFS" : "Recover OPFS"}
            </button>
          </div>

          {(videoDevices.length > 0 || audioDevices.length > 0) && (
            <div className="grid-2">
              {videoDevices.length > 0 && (
                <div className="field" style={{ marginBottom: 0 }}>
                  <label htmlFor="studio-cam-dev">{isEs ? "Cámara" : "Camera"}</label>
                  <select
                    id="studio-cam-dev"
                    value={selectedVideoDeviceId}
                    onChange={(e) => setSelectedVideoDeviceId(e.target.value)}
                  >
                    <option value="">{isEs ? "Predeterminada" : "Default"}</option>
                    {videoDevices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label || d.deviceId.slice(0, 8)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {audioDevices.length > 0 && (
                <div className="field" style={{ marginBottom: 0 }}>
                  <label htmlFor="studio-mic-dev">{isEs ? "Micrófono" : "Microphone"}</label>
                  <select
                    id="studio-mic-dev"
                    value={selectedAudioDeviceId}
                    onChange={(e) => setSelectedAudioDeviceId(e.target.value)}
                  >
                    <option value="">{isEs ? "Predeterminado" : "Default"}</option>
                    {audioDevices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label || d.deviceId.slice(0, 8)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="studio-upload-local">
              {isEs ? "O cargar archivo de video existente" : "Or load an existing video file"}
            </label>
            <input
              id="studio-upload-local"
              type="file"
              accept="video/*"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) loadRecordedBlob(f);
              }}
            />
          </div>

          {(recordingState === "previewing" || recordingState === "recording") && (
            <div className="stack">
              <video
                ref={liveVideoRef}
                autoPlay
                muted
                playsInline
                style={{ width: "100%", borderRadius: "8px", background: "#000" }}
              />
              <div>
                <label htmlFor="studio-vu" className="hint">
                  {isEs ? "Nivel de micrófono (VU)" : "Microphone level (VU)"}
                </label>
                <progress
                  id="studio-vu"
                  max={100}
                  value={vuLevel}
                  style={{ width: "100%", height: "10px" }}
                />
              </div>
              <div className="row">
                {recordingState === "previewing" ? (
                  <button type="button" className="btn btn-danger" onClick={startRecording}>
                    ● {isEs ? "Iniciar grabación" : "Start recording"}
                  </button>
                ) : (
                  <button type="button" className="btn btn-primary" onClick={stopRecording}>
                    ■ {isEs ? "Detener grabación" : "Stop recording"}
                  </button>
                )}
              </div>
            </div>
          )}

          {recordingState === "recorded" && recordedUrl && (
            <div className="stack">
              <video
                ref={previewVideoRef}
                src={recordedUrl}
                controls
                onLoadedMetadata={(e) => {
                  const dur = e.currentTarget.duration || 0;
                  if (Number.isFinite(dur)) {
                    setDurationSec(dur);
                    if (trimEndSec === 0) setTrimEndSec(Number(dur.toFixed(1)));
                  }
                }}
                style={{ width: "100%", borderRadius: "8px", background: "#000" }}
              />
            </div>
          )}
        </div>

        {/* Teleprompter + AI Script */}
        <div className="card stack">
          <h2 style={{ margin: 0 }}>{isEs ? "2. Teleprompter y Guion con Gemini IA" : "2. Teleprompter & Gemini AI Script"}</h2>
          <div className="row">
            <div className="field" style={{ flex: "1 1 200px", minWidth: 0, marginBottom: 0 }}>
              <label htmlFor="ai-script-topic" className="visually-hidden">
                {isEs ? "Tema del guion" : "Script topic"}
              </label>
              <input
                id="ai-script-topic"
                placeholder={isEs ? "Tema para generar guion..." : "Topic for AI script..."}
                value={aiTopic}
                onChange={(e) => setAiTopic(e.target.value)}
              />
            </div>
            <button type="button" className="btn btn-primary" onClick={generateScript} disabled={busy || !aiConfigured}>
              {isEs ? "Generar guion IA" : "Generate AI script"}
            </button>
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="teleprompter-box">{isEs ? "Texto del Teleprompter" : "Teleprompter Script"}</label>
            <textarea
              id="teleprompter-box"
              style={{ minHeight: "220px", fontSize: "1.05rem", lineHeight: 1.7 }}
              value={teleprompter}
              onChange={(e) => setTeleprompter(e.target.value)}
              placeholder={isEs ? "Escribe o genera aquí el guion para leer mientras grabas..." : "Write or generate your script here..."}
            />
          </div>
        </div>
      </section>

      {/* Non-destructive Timeline Trim + Captions + Publish */}
      <section className="card stack">
        <h2>{isEs ? "3. Edición no destructiva, subtítulos WebVTT y publicación" : "3. Non-destructive Trim, WebVTT Captions & Publish"}</h2>
        <div className="grid-3">
          <div className="field">
            <label htmlFor="trim-start">{isEs ? "Inicio de recorte (seg)" : "Trim start (sec)"}</label>
            <input
              id="trim-start"
              type="number"
              step="0.5"
              min={0}
              value={trimStartSec}
              onChange={(e) => setTrimStartSec(Number(e.target.value))}
            />
          </div>
          <div className="field">
            <label htmlFor="trim-end">{isEs ? "Fin de recorte (seg)" : "Trim end (sec)"}</label>
            <input
              id="trim-end"
              type="number"
              step="0.5"
              min={0}
              value={trimEndSec}
              onChange={(e) => setTrimEndSec(Number(e.target.value))}
            />
          </div>
          <div style={{ display: "flex", alignItems: "flex-end", paddingBottom: "14px", gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn"
              onClick={() => {
                if (previewVideoRef.current) setTrimStartSec(Number(previewVideoRef.current.currentTime.toFixed(1)));
              }}
            >
              {isEs ? "Marcar inicio" : "Set In"}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                if (previewVideoRef.current) setTrimEndSec(Number(previewVideoRef.current.currentTime.toFixed(1)));
              }}
            >
              {isEs ? "Marcar fin" : "Set Out"}
            </button>
            <button type="button" className="btn" onClick={splitAtPlayhead}>
              {isEs ? "Dividir en cursor" : "Split at playhead"}
            </button>
          </div>
        </div>

        {videoClips.length > 0 && (
          <div className="row" style={{ gap: "8px" }}>
            {videoClips.map((clip) => (
              <span key={clip.id} className="badge badge-info">
                {clip.label}: {clip.startSec}s → {clip.endSec}s
              </span>
            ))}
          </div>
        )}

        <div className="field">
          <label htmlFor="vtt-editor">{isEs ? "Subtítulos accesibles (WebVTT)" : "Accessible Captions (WebVTT)"}</label>
          <textarea
            id="vtt-editor"
            value={vttText}
            onChange={(e) => setVttText(e.target.value)}
            style={{ fontFamily: "monospace", fontSize: "1rem", minHeight: "120px" }}
          />
          {highCpsCues > 0 && (
            <div className="alert alert-guide" role="status">
              {isEs
                ? `Advertencia de legibilidad: ${highCpsCues} bloque(s) superan 20 caracteres/segundo.`
                : `Caption readability warning: ${highCpsCues} cue(s) exceed 20 characters/second.`}
            </div>
          )}
        </div>

        <div className="grid-3">
          <div className="field">
            <label htmlFor="pub-title">{isEs ? "Título del proyecto" : "Project title"}</label>
            <input id="pub-title" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="pub-course">{isEs ? "Curso destino" : "Target course"}</label>
            <select
              id="pub-course"
              value={courseId}
              onChange={(e) => {
                setCourseId(e.target.value);
                setLessonId("");
              }}
            >
              <option value="">{isEs ? "Solo guardar en Studio" : "Save in Studio only"}</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>{isEs ? c.title_es : c.title_en}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="pub-lesson">{isEs ? "Lección destino" : "Target lesson"}</label>
            <select id="pub-lesson" value={lessonId} onChange={(e) => setLessonId(e.target.value)}>
              <option value="">{isEs ? "Seleccionar lección..." : "Select lesson..."}</option>
              {courseLessons.map((l) => (
                <option key={l.id} value={l.id}>{isEs ? l.title_es : l.title_en}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="row">
          <button type="button" className="btn" disabled={busy} onClick={() => void saveEdlDraft()}>
            {isEs ? "Guardar borrador EDL" : "Save EDL Draft"}
          </button>
          <button type="button" className="btn btn-primary" disabled={busy || !recordedBlob} onClick={publishVideo}>
            {busy ? (isEs ? "Publicando..." : "Publishing...") : isEs ? "Renderizar y publicar video" : "Render & Publish Video"}
          </button>
        </div>
      </section>

      {jobs.length > 0 && (
        <section className="card stack">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <h2 style={{ margin: 0 }}>{isEs ? "Estado de renderizado (FFmpeg)" : "Render Jobs (FFmpeg)"}</h2>
            <button type="button" className="btn" onClick={() => void refreshProjectStatus()}>
              {isEs ? "Actualizar estado" : "Refresh status"}
            </button>
          </div>
          <ul>
            {jobs.map((j) => (
              <li key={j.id}>
                <code>{j.job_type}</code> —{" "}
                <span className="badge">{translateStatus(j.status, locale)}</span> ({j.progress_pct}%)
                {j.error_message && ` — ${j.error_message}`}
              </li>
            ))}
          </ul>
        </section>
      )}

      {recentProjects.length > 0 && (
        <section className="card stack">
          <h2>{isEs ? "Proyectos recientes de Video Studio" : "Recent Video Studio Projects"}</h2>
          <ul>
            {recentProjects.map((p) => (
              <li key={p.id} style={{ marginBottom: "6px" }}>
                <Link href={`/studio/projects/${p.id}`} style={{ fontWeight: 700 }}>
                  {p.title}
                </Link>{" "}
                — <span className="badge">{translateStatus(p.status, locale)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
