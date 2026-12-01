'use client';

/**
 * Records a short video statement in the browser (front camera + microphone)
 * while the speaker reads an on-screen script in Urdu or English. Stops by
 * itself at 2 minutes. Where recording is not possible (old browser, refused
 * permission) the phone's own camera app can be used through the upload
 * button instead.
 */

import { useEffect, useRef, useState } from 'react';
import { Camera, Circle, RotateCcw, Square, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  formatClock,
  pickRecorderMimeType,
  videoClipIssue,
  VIDEO_MAX_SECONDS,
  VIDEO_MIN_SECONDS,
  type ScriptLang,
} from '@/lib/domain/handover';
import { cn } from '@/lib/utils';
import { errorMessage } from '@/lib/utils/error-message';

type Phase = 'idle' | 'starting' | 'recording' | 'review';
interface Clip { blob: Blob; url: string; seconds: number }

export function VideoStatementRecorder({ id, script, onSave, saving }: {
  /** Unique per recorder on the page (labels and inputs). */
  id: string;
  script: (lang: ScriptLang) => string[];
  onSave: (blob: Blob, seconds: number) => Promise<void>;
  saving: boolean;
}) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [clip, setClip] = useState<Clip | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lang, setLang] = useState<ScriptLang>('ur');
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const clipUrl = useRef<string | null>(null);

  const stopStream = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  };

  const showClip = (next: Clip | null) => {
    if (clipUrl.current) URL.revokeObjectURL(clipUrl.current);
    clipUrl.current = next?.url ?? null;
    setClip(next);
  };

  useEffect(() => () => {
    stopStream();
    if (recorder.current?.state === 'recording') recorder.current.stop();
    if (clipUrl.current) URL.revokeObjectURL(clipUrl.current);
  }, []);

  const stop = () => {
    if (recorder.current?.state === 'recording') recorder.current.stop();
  };

  const start = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('This browser cannot record here. Use “Upload from phone camera” instead.');
      return;
    }
    setPhase('starting');
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: true,
      });
    } catch {
      setPhase('idle');
      setError('Camera or microphone permission was refused. Allow it in the browser, or use “Upload from phone camera”.');
      return;
    }
    const mimeType = pickRecorderMimeType((mime) => MediaRecorder.isTypeSupported(mime));
    // ~1 Mbps keeps a 2-minute statement around 15 MB.
    const media = new MediaRecorder(stream.current, { ...(mimeType ? { mimeType } : {}), videoBitsPerSecond: 1_000_000 });
    const chunks: Blob[] = [];
    const startedAt = performance.now();
    media.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    media.onstop = () => {
      const seconds = (performance.now() - startedAt) / 1000;
      stopStream();
      const blob = new Blob(chunks, { type: media.mimeType || mimeType || 'video/webm' });
      showClip({ blob, url: URL.createObjectURL(blob), seconds });
      setPhase('review');
      if (seconds < VIDEO_MIN_SECONDS) setError(videoClipIssue(seconds, blob.size, blob.type));
    };
    recorder.current = media;
    media.start(1000);
    setElapsed(0);
    setPhase('recording');
    timer.current = setInterval(() => {
      const seconds = (performance.now() - startedAt) / 1000;
      setElapsed(seconds);
      if (seconds >= VIDEO_MAX_SECONDS) stop();
    }, 250);
  };

  const upload = (file: File | undefined) => {
    if (!file) return;
    setError(null);
    const url = URL.createObjectURL(file);
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.onloadedmetadata = () => {
      const seconds = probe.duration;
      showClip({ blob: file, url, seconds });
      setPhase('review');
      setError(Number.isFinite(seconds) ? videoClipIssue(seconds, file.size, file.type) : null);
    };
    probe.onerror = () => {
      URL.revokeObjectURL(url);
      setError('That file could not be read as a video.');
    };
    probe.src = url;
  };

  const save = async () => {
    if (!clip) return;
    const issue = videoClipIssue(clip.seconds, clip.blob.size, clip.blob.type);
    if (issue) { setError(issue); return; }
    try {
      await onSave(clip.blob, clip.seconds);
      showClip(null);
      setPhase('idle');
    } catch (cause) {
      setError(errorMessage(cause, 'The video could not be saved. Try again.'));
    }
  };

  const again = () => { showClip(null); setError(null); setPhase('idle'); setElapsed(0); };
  const lines = script(lang);
  const progress = Math.min(100, (elapsed / VIDEO_MAX_SECONDS) * 100);

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="space-y-2 rounded-lg border bg-muted/40 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium">Read this on camera</span>
          <div className="flex gap-1" role="group" aria-label="Script language">
            {(['ur', 'en'] as const).map((value) => (
              <Button key={value} type="button" size="sm" variant={lang === value ? 'default' : 'outline'}
                aria-pressed={lang === value} onClick={() => setLang(value)}>
                {value === 'ur' ? 'اردو' : 'English'}
              </Button>
            ))}
          </div>
        </div>
        <ol lang={lang} dir={lang === 'ur' ? 'rtl' : 'ltr'}
          className={cn('list-decimal space-y-2 ps-5', lang === 'ur' ? 'text-lg leading-loose' : 'text-base')}>
          {lines.map((line) => <li key={line}>{line}</li>)}
        </ol>
        <p className="text-xs text-muted-foreground">
          Face and product in frame, quiet place. {VIDEO_MIN_SECONDS} seconds to {VIDEO_MAX_SECONDS / 60} minutes.
        </p>
      </div>

      <div className="space-y-3">
        <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-black">
          {(phase === 'starting' || phase === 'recording') && (
            <video
              ref={(element) => { if (element && stream.current && element.srcObject !== stream.current) element.srcObject = stream.current; }}
              autoPlay muted playsInline aria-label="Camera preview" className="size-full -scale-x-100 object-cover"
            />
          )}
          {phase === 'review' && clip && (
            <video src={clip.url} controls playsInline aria-label="Recorded statement" className="size-full object-contain" />
          )}
          {phase === 'idle' && (
            <div className="flex size-full flex-col items-center justify-center gap-2 text-white/70">
              <Camera className="size-8" aria-hidden />
              <span className="text-sm">Camera is off</span>
            </div>
          )}
          {phase === 'recording' && (
            <span className="absolute left-2 top-2 flex items-center gap-1.5 rounded-full bg-black/60 px-2 py-1 text-xs text-white">
              <Circle className="size-2.5 fill-red-500 text-red-500 motion-safe:animate-pulse" aria-hidden />
              REC {formatClock(elapsed)} / {formatClock(VIDEO_MAX_SECONDS)}
            </span>
          )}
        </div>

        {phase === 'recording' && (
          <div className="relative h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className="h-full bg-red-500 transition-[width] duration-200" style={{ width: `${progress}%` }} />
            <div className="absolute inset-y-0 w-0.5 bg-foreground/60" style={{ left: `${(VIDEO_MIN_SECONDS / VIDEO_MAX_SECONDS) * 100}%` }} />
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {(phase === 'idle' || phase === 'starting') && (
            <>
              <Button type="button" onClick={start} disabled={phase === 'starting'}>
                <Circle className="mr-2 size-4 fill-current" aria-hidden />
                {phase === 'starting' ? 'Opening camera…' : 'Start recording'}
              </Button>
              <Button type="button" variant="outline" asChild>
                <label htmlFor={`${id}-upload`} className="cursor-pointer">
                  <Upload className="mr-2 size-4" aria-hidden /> Upload from phone camera
                </label>
              </Button>
              <input id={`${id}-upload`} type="file" accept="video/*" capture="user" className="sr-only"
                onChange={(event) => { upload(event.target.files?.[0]); event.target.value = ''; }} />
            </>
          )}
          {phase === 'recording' && (
            <Button type="button" variant="destructive" onClick={stop}>
              <Square className="mr-2 size-4 fill-current" aria-hidden /> Stop
            </Button>
          )}
          {phase === 'review' && (
            <>
              <Button type="button" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save statement'}</Button>
              <Button type="button" variant="outline" onClick={again} disabled={saving}>
                <RotateCcw className="mr-2 size-4" aria-hidden /> Record again
              </Button>
            </>
          )}
        </div>
        <p role="status" aria-live="polite" className="sr-only">
          {phase === 'recording' ? 'Recording' : phase === 'review' ? 'Recording ready to review' : ''}
        </p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
    </div>
  );
}
