import { useState, useRef, useCallback, useEffect } from 'react';
import { API_BASE_URL } from '../../config/api';

export interface BrowserDetection {
  id: number;
  label: string;
  confidence: number;
  priority: number;
  bbox: [number, number, number, number];
}

export interface BrowserFrameData {
  frame_id: number;
  timestamp: string;
  frame_width: number;
  frame_height: number;
  fps: number;
  zone_type: string;
  scene: { label: string; confidence: number };
  interaction: string | null;
  detections: BrowserDetection[];
}

const PRIORITY_MAP: Record<string, number> = {
  person: 1,
  laptop: 2,
  keyboard: 2,
  mouse: 2,
  'cell phone': 2,
  chair: 3,
  couch: 3,
  monitor: 3,
  book: 3,
  bottle: 3,
  cup: 3,
  backpack: 3,
};

function inferInteraction(labels: Set<string>): string {
  if (!labels.has('person')) return 'Idle';
  if (labels.has('laptop') || labels.has('keyboard') || labels.has('mouse')) return 'Laptop Work';
  if (labels.has('cell phone')) return 'Phone Usage';
  if (labels.has('book')) return 'Reading';
  if (labels.has('cup') || labels.has('bottle')) return 'Break / Hydration';
  return 'Active';
}

export function useBrowserVision(onFrame: (frame: BrowserFrameData) => void) {
  const [browserRunning, setBrowserRunning] = useState(false);
  const [modelLoading, setModelLoading] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const modelRef = useRef<any>(null);
  const rafRef = useRef<number | null>(null);
  const runningRef = useRef(false);
  const frameIdRef = useRef(0);
  const lastDetectRef = useRef(0);
  const lastIngestRef = useRef(0);
  const fpsTimesRef = useRef<number[]>([]);

  const stop = useCallback(() => {
    runningRef.current = false;
    setBrowserRunning(false);
    setModelLoading(false);

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const start = useCallback(async () => {
    if (runningRef.current) return;
    setCameraError(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Webcam access is not supported in this browser or requires HTTPS.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
      streamRef.current = stream;
      runningRef.current = true;
      setBrowserRunning(true);

      // Attach stream once <video> mounts
      const attachStream = () => {
        if (videoRef.current && videoRef.current.srcObject !== stream) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      };
      attachStream();

      // Lazy-load TensorFlow.js + COCO-SSD only when Cloud Demo Mode is started
      if (!modelRef.current) {
        setModelLoading(true);
        const tf = await import('@tensorflow/tfjs');
        await tf.ready();
        const cocoSsd = await import('@tensorflow-models/coco-ssd');
        modelRef.current = await cocoSsd.load({ base: 'lite_mobilenet_v2' });
        setModelLoading(false);
      }

      const loop = async (ts: number) => {
        if (!runningRef.current) return;
        attachStream();

        const video = videoRef.current;
        if (video && video.readyState >= 2 && video.videoWidth > 0 && ts - lastDetectRef.current >= 90) {
          lastDetectRef.current = ts;
          try {
            const preds = await modelRef.current.detect(video, 10, 0.35);
            if (!runningRef.current) return;

            const now = performance.now();
            fpsTimesRef.current.push(now);
            if (fpsTimesRef.current.length > 20) fpsTimesRef.current.shift();
            const fps =
              fpsTimesRef.current.length >= 2
                ? Math.round(
                    ((fpsTimesRef.current.length - 1) * 1000) /
                      (fpsTimesRef.current[fpsTimesRef.current.length - 1] - fpsTimesRef.current[0]) *
                      10
                  ) / 10
                : 10.0;

            frameIdRef.current += 1;
            const labels = new Set<string>();
            const detections: BrowserDetection[] = preds.map((p: any, idx: number) => {
              const rawLabel = p.class === 'tv' ? 'monitor' : p.class;
              labels.add(rawLabel);
              const [x, y, w, h] = p.bbox as [number, number, number, number];
              return {
                id: idx + 1,
                label: rawLabel,
                confidence: p.score,
                priority: PRIORITY_MAP[rawLabel] ?? 4,
                bbox: [x, y, x + w, y + h],
              };
            });

            const framePayload: BrowserFrameData = {
              frame_id: frameIdRef.current,
              timestamp: new Date().toISOString(),
              frame_width: video.videoWidth,
              frame_height: video.videoHeight,
              fps,
              zone_type: 'desk',
              scene: {
                label: labels.has('laptop') || labels.has('monitor') ? 'workspace' : 'indoor',
                confidence: labels.has('person') ? 0.85 : 0.65,
              },
              interaction: inferInteraction(labels),
              detections,
            };

            onFrame(framePayload);

            // Persist lightweight detection JSON (no images/video) every 5s so Detections/Overview/Analytics update live
            const nowMs = Date.now();
            if (detections.length > 0 && nowMs - lastIngestRef.current >= 5000) {
              lastIngestRef.current = nowMs;
              fetch(`${API_BASE_URL}/api/detections/ingest`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  timestamp: framePayload.timestamp,
                  interaction: framePayload.interaction,
                  scene: framePayload.scene,
                  detections: detections.map(d => ({
                    label: d.label,
                    confidence: d.confidence,
                    bbox: d.bbox,
                  })),
                }),
              }).catch(() => {});
            }
          } catch {
            // Skip transient frame errors
          }
        }

        if (runningRef.current) {
          rafRef.current = requestAnimationFrame(loop);
        }
      };

      rafRef.current = requestAnimationFrame(loop);
    } catch (err: any) {
      stop();
      if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
        setCameraError('Camera permission denied. Allow webcam access in your browser to run the live demo.');
      } else if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError') {
        setCameraError('No webcam detected on this device.');
      } else {
        setCameraError('Could not access webcam. Make sure no other app is using it.');
      }
    }
  }, [onFrame, stop]);

  useEffect(() => stop, [stop]);

  return {
    videoRef,
    browserRunning,
    modelLoading,
    cameraError,
    startBrowserVision: start,
    stopBrowserVision: stop,
  };
}
