"use client";
import { BACKEND_URL, WS_URL } from '@/config';

import { useState, useRef, useEffect } from "react";
import { UserPlus, Camera, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";

export default function Register() {
  const [name, setName] = useState("");
  const [isCameraReady, setIsCameraReady] = useState(false);
  const [status, setStatus] = useState<{ type: 'idle' | 'capturing' | 'success' | 'error', msg: string, progress: number }>({
    type: 'idle',
    msg: '',
    progress: 0
  });

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Auto-initialize camera on mount
  useEffect(() => {
    let stream: MediaStream | null = null;

    navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 } } })
      .then((s) => {
        stream = s;
        streamRef.current = s;
        if (videoRef.current) {
          videoRef.current.srcObject = s;
        }
        setIsCameraReady(true);
      })
      .catch((err) => {
        console.error("Camera access error:", err);
        setStatus({ type: 'error', msg: "Camera access denied. Please click Enable Camera and allow permissions.", progress: 0 });
      });

    return () => {
      if (stream) {
        stream.getTracks().forEach(t => t.stop());
      }
    };
  }, []);

  const manualInitCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setIsCameraReady(true);
      setStatus({ type: 'idle', msg: '', progress: 0 });
    } catch (err) {
      setStatus({ type: 'error', msg: "Camera access denied or unavailable.", progress: 0 });
    }
  };

  const handleCapture = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setStatus({ type: 'error', msg: "Please enter your full name in the box above first.", progress: 0 });
      return;
    }
    if (!isCameraReady || !videoRef.current || !canvasRef.current) {
      setStatus({ type: 'error', msg: "Camera is starting. Please allow camera permissions.", progress: 0 });
      manualInitCamera();
      return;
    }

    setStatus({ type: 'capturing', msg: 'Connecting to registration server...', progress: 0 });
    
    console.log(`[REGISTER] Connecting to WebSocket: ${WS_URL}/ws/register`);
    const ws = new WebSocket(`${WS_URL}/ws/register`);
    let captureCount = 0;
    const maxCaptures = 20;

    const sendSingleFrame = () => {
      const canvas = canvasRef.current;
      const video = videoRef.current;
      if (canvas && video && video.videoWidth > 0 && ws.readyState === WebSocket.OPEN) {
        canvas.width = 480;
        canvas.height = 360;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(video, 0, 0, 480, 360);
          const base64Image = canvas.toDataURL("image/jpeg", 0.6);
          ws.send(base64Image);
        }
      }
    };

    ws.onopen = () => {
      console.log(`[REGISTER] WebSocket opened. Sending name: ${name.trim()}`);
      ws.send(name.trim());
      setStatus({ type: 'capturing', msg: 'Capturing face angles... Please slowly turn your head.', progress: 5 });
      setTimeout(sendSingleFrame, 250);
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.status === "spoof_warning") {
          setStatus({
            type: 'capturing',
            msg: `⚠️ Anti-Spoof Alert: ${data.message} (${captureCount}/${maxCaptures} live frames)`,
            progress: Math.min(Math.round((captureCount / maxCaptures) * 100), 100)
          });
          setTimeout(sendSingleFrame, 400);
        } else if (data.status === "captured") {
          captureCount++;
          const progressPercent = Math.min(Math.round((captureCount / maxCaptures) * 100), 100);
          setStatus({
            type: 'capturing',
            msg: `Capturing live angles (${captureCount}/${maxCaptures})... Slowly turn your head.`,
            progress: progressPercent
          });

          if (captureCount < maxCaptures) {
            setTimeout(sendSingleFrame, 150);
          } else {
            console.log("[REGISTER] Finished 20 captures. Sending DONE signal.");
            setStatus({
              type: 'capturing',
              msg: 'Computing 3D FaceNet embeddings & verifying database storage...',
              progress: 100
            });
            ws.send("DONE");
          }
        } else if (data.status === "no_face") {
          setTimeout(sendSingleFrame, 200);
        } else if (data.status === "success") {
          setStatus({ type: 'success', msg: data.message, progress: 100 });
          setName("");
        } else if (data.status === "error") {
          setStatus({ type: 'error', msg: data.message, progress: 0 });
        }
      } catch (err) {
        console.error("Error parsing registration response:", err);
      }
    };

    ws.onerror = (err) => {
      console.error("Registration WebSocket error:", err);
      setStatus({ type: 'error', msg: "Connection to cloud registration server failed. Backend is starting up.", progress: 0 });
    };

    ws.onclose = () => {
      console.log("Registration WebSocket closed.");
    };
  };

  const isButtonDisabled = status.type === 'capturing';

  return (
    <div className="p-8 max-w-3xl mx-auto">
      <header className="mb-8">
        <h2 className="text-3xl font-bold text-white mb-2">Live 3D Registration</h2>
        <p className="text-slate-400">Capture multiple facial angles to build a verified cloud identity profile.</p>
      </header>

      <div className="bg-slate-800 rounded-xl p-6 border border-slate-700">
        <form onSubmit={handleCapture} className="space-y-6">
          <div>
            <label className="block text-sm font-medium text-slate-300 mb-2">Full Name</label>
            <input 
              type="text" 
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-4 py-3 text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="e.g. Sipra Samanta"
              required
              disabled={status.type === 'capturing'}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-300 mb-2">Camera Feed</label>
            <div className="border-2 border-slate-600 rounded-xl overflow-hidden bg-black relative aspect-video flex items-center justify-center">
              {!isCameraReady && (
                <button 
                  type="button"
                  onClick={manualInitCamera}
                  className="absolute z-10 bg-blue-600 hover:bg-blue-500 text-white px-6 py-3 rounded-lg flex items-center gap-2 shadow-lg"
                >
                  <Camera className="w-5 h-5" /> Enable Camera
                </button>
              )}
              
              <video 
                ref={videoRef} 
                autoPlay 
                playsInline 
                muted 
                className="w-full h-full object-cover"
              />
              <canvas ref={canvasRef} className="hidden" />
              
              {status.type === 'capturing' && (
                <div className="absolute bottom-4 left-4 right-4 z-20 bg-slate-900/80 p-3 rounded-xl border border-slate-700">
                  <div className="flex justify-between text-xs text-white mb-1.5 font-medium">
                    <span>Capturing Angles...</span>
                    <span>{status.progress}%</span>
                  </div>
                  <div className="h-2.5 bg-slate-800 rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-blue-500 transition-all duration-200"
                      style={{ width: `${status.progress}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {status.msg && (
            <div className={`p-4 rounded-lg text-sm font-medium flex items-start gap-3 ${
              status.type === 'error' ? 'bg-red-500/10 text-red-400 border border-red-500/20' : 
              status.type === 'success' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' :
              'bg-blue-500/10 text-blue-400 border border-blue-500/20 animate-pulse'
            }`}>
              {status.type === 'error' && <AlertCircle className="w-5 h-5 shrink-0" />}
              {status.type === 'success' && <CheckCircle2 className="w-5 h-5 shrink-0" />}
              {status.type === 'capturing' && <Loader2 className="w-5 h-5 shrink-0 animate-spin" />}
              <p>{status.msg}</p>
            </div>
          )}

          <button 
            type="submit"
            disabled={isButtonDisabled}
            className="w-full bg-blue-600 hover:bg-blue-500 text-white font-medium py-3 rounded-lg flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {status.type === 'capturing' ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                Capturing Face Angles ({status.progress}%)...
              </>
            ) : (
              <>
                <UserPlus className="w-5 h-5" />
                Start 3D Capture
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}