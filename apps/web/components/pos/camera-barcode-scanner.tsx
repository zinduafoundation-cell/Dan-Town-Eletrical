"use client";

import { ScanLine, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

type DetectedBarcode = { rawValue?: string; format?: string };
type BarcodeDetectorLike = { detect: (source: HTMLVideoElement) => Promise<DetectedBarcode[]> };
type BarcodeDetectorConstructor = {
  new(options?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
};

const requestedFormats = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "qr_code"];

function getQrLinkPreview(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return { href: url.href, hostname: url.hostname };
  } catch {
    return null;
  }
}

declare global {
  interface Window { BarcodeDetector?: BarcodeDetectorConstructor }
}

export function CameraBarcodeScanner({ onDetected }: { onDetected: (barcode: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameRef = useRef<number | null>(null);
  const onDetectedRef = useRef(onDetected);
  const [open, setOpen] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [message, setMessage] = useState("");
  const [manualBarcode, setManualBarcode] = useState("");
  const [qrPreview, setQrPreview] = useState<{ value: string; href: string; hostname: string } | null>(null);

  const stopCamera = useCallback(() => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const close = useCallback(() => {
    stopCamera();
    setCameraActive(false);
    setOpen(false);
    setQrPreview(null);
    setManualBarcode("");
  }, [stopCamera]);

  useEffect(() => {
    onDetectedRef.current = onDetected;
  }, [onDetected]);

  useEffect(() => () => stopCamera(), [stopCamera]);

  useEffect(() => {
    const BarcodeDetectorClass = window.BarcodeDetector;
    const stream = streamRef.current;
    if (!open || !stream || !videoRef.current || !BarcodeDetectorClass) return;
    let cancelled = false;
    const video = videoRef.current;
    video.srcObject = stream;
    const startScanning = async () => {
      try {
        await video.play();
        const supportedFormats = await BarcodeDetectorClass.getSupportedFormats?.();
        const formats = supportedFormats
          ? requestedFormats.filter((format) => supportedFormats.includes(format))
          : requestedFormats;
        if (!formats.length) {
          setMessage("This camera does not support product barcode formats. Type the barcode below or use a hardware scanner.");
          stopCamera();
          setCameraActive(false);
          return;
        }
        const detector = new BarcodeDetectorClass({ formats });
        const scan = async () => {
          if (cancelled || !videoRef.current || !streamRef.current) return;
          try {
            const results = await detector.detect(videoRef.current);
            const detected = results.find((result) => result.rawValue);
            const barcode = detected?.rawValue;
            if (barcode && detected.format === "qr_code" && getQrLinkPreview(barcode)) {
              const preview = getQrLinkPreview(barcode);
              if (!preview) return;
              setQrPreview({ value: barcode, ...preview });
              stopCamera();
              setCameraActive(false);
              return;
            }
            if (barcode) {
              onDetectedRef.current(barcode);
              close();
              return;
            }
          } catch {
            setMessage("The camera could not read this image. Hold the barcode steady and try again.");
          }
          frameRef.current = requestAnimationFrame(scan);
        };
        frameRef.current = requestAnimationFrame(scan);
      } catch {
        setMessage("The camera could not start. Check browser permissions and try again.");
        stopCamera();
        setCameraActive(false);
      }
    };
    startScanning();
    return () => { cancelled = true; if (frameRef.current !== null) cancelAnimationFrame(frameRef.current); };
  }, [close, open, stopCamera]);

  async function start() {
    setMessage("");
    setQrPreview(null);
    setManualBarcode("");
    if (!window.BarcodeDetector) {
      setOpen(true);
      setMessage("Camera barcode scanning is not supported in this browser. Use a hardware scanner or type the barcode.");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setOpen(true);
      setMessage("This device does not provide camera access. Use a hardware scanner or type the barcode.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      streamRef.current = stream;
      setCameraActive(true);
      setOpen(true);
    } catch {
      setOpen(true);
      setMessage("Camera access was not granted. Check browser permissions or use a hardware scanner.");
    }
  }

  function submitManualBarcode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const barcode = manualBarcode.trim();
    if (!barcode) return;
    onDetected(barcode);
    close();
  }

  function useQrValue() {
    if (!qrPreview) return;
    onDetected(qrPreview.value);
    close();
  }

  return <>
    <button type="button" className="pos-camera-scan-button" onClick={start} aria-label="Scan barcode with camera"><ScanLine size={16} /> Scan</button>
    {open && <div className="pos-camera-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}><div className="pos-camera-dialog" role="dialog" aria-modal="true" aria-labelledby="camera-scan-title"><div className="pos-camera-heading"><div><p className="eyebrow">POS scanner</p><h2 id="camera-scan-title">Scan a product barcode</h2></div><button type="button" className="pos-camera-close" onClick={close} aria-label="Close camera scanner"><X size={18} /></button></div>{message && <p className="pos-camera-message" role="status">{message}</p>}{cameraActive && !qrPreview && <div className="pos-camera-viewfinder"><video ref={videoRef} muted playsInline /><span aria-hidden="true" /></div>}{qrPreview && <div className="pos-camera-message" role="status"><strong>QR link preview:</strong> {qrPreview.hostname}<br /><a href={qrPreview.href} target="_blank" rel="noopener noreferrer">Open link in a new tab</a><p className="pos-camera-qr-value">{qrPreview.value}</p><button type="button" className="button secondary" onClick={useQrValue}>Use QR contents as product search</button></div>}<p className="pos-camera-hint">Use good light and keep the barcode inside the frame, or type the value below.</p><form className="pos-camera-manual-form" onSubmit={submitManualBarcode}><label htmlFor="pos-manual-barcode">Barcode or product code</label><div><input id="pos-manual-barcode" value={manualBarcode} onChange={(event) => setManualBarcode(event.target.value)} autoComplete="off" /><button className="button primary" type="submit" disabled={!manualBarcode.trim()}>Use code</button></div></form></div></div>}
  </>;
}
