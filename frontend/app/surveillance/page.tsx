"use client";
import { BACKEND_URL, WS_URL } from '@/config';

import { useEffect, useRef, useState } from "react";
import { Camera, AlertCircle, ShieldCheck, ShieldAlert, Wifi, WifiOff, Loader2, CheckCircle2 } from "lucide-react";

interface FaceResult {
  box: [number, number, number, number];
  name: string;
  score: number;
  access: "GRANTED" | "DENIED";
  gender?: string;
  liveness?: "REAL" | "SPOOF" | "UNCERTAIN";
  liveness_score?: number;
  details?: Record<string, any>;
  timestamp?: string;
}

export default function Surveillance() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const [environment, setEnvironment] = useState<string>("Connecting to surveillance core...");
  const [faces, setFaces] = useState<FaceResult[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<"connecting" | "active" | "loading_models" | "error">("connecting");
  const [errorMessage, setErrorMessage] = useState<string>("");

  // Lock to guarantee that a new frame is ONLY dispatched AFTER the backend has answered the previous frame.
  // This completely eliminates buffer queueing and prevents Cloudflare/Render connection drops.
  const isAwaitingResponse = useRef<boolean>(false);
  const streamActiveRef = useRef<boolean>(false);

  useEffect(() => {
    streamActiveRef.current = isStreaming;
  }, [isStreaming]);

  useEffect(() => {
    let reconnectTimer: NodeJS.Timeout | null = null;
    let heartbeatTimer: NodeJS.Timeout | null = null;
    let isComponentMounted = true;

    // 1. Request Webcam Access
    navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 } } })
      .then((stream) => {
        if (videoRef.current && isComponentMounted) {
          videoRef.current.srcObject = stream;
          setIsStreaming(true);
        }
      })
      .catch((err) => {
        console.error("Camera access error:", err);
        setErrorMessage("Webcam access denied or unavailable. Please enable camera permissions.");
      });

    // Function to safely dispatch one frame at a time
    const dispatchNextFrame = () => {
      if (!isComponentMounted || isAwaitingResponse.current) return;
      const ws = wsRef.current;
      const video = videoRef.current;
      const canvas = canvasRef.current;

      if (ws && ws.readyState === WebSocket.OPEN && video && canvas && video.videoWidth > 0) {
        // Stream at 480x360 for high-speed, lightweight cloud processing (<30KB per frame)
        canvas.width = 480;
        canvas.height = 360;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(video, 0, 0, 480, 360);
          const base64Image = canvas.toDataURL("image/jpeg", 0.5);
          isAwaitingResponse.current = true;
          ws.send(base64Image);
        }
      }
    };

    // 2. Connect to WebSocket
    const connectWebSocket = () => {
      if (!isComponentMounted) return;
      console.log(`[SURVEILLANCE] Connecting to ${WS_URL}/ws/surveillance`);
      setConnectionStatus("connecting");
      
      const ws = new WebSocket(`${WS_URL}/ws/surveillance`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!isComponentMounted) return;
        console.log("[SURVEILLANCE] WebSocket connected!");
        setConnectionStatus("active");
        setErrorMessage("");
        isAwaitingResponse.current = false;
        // Dispatch the initial frame
        setTimeout(dispatchNextFrame, 300);
      };

      ws.onmessage = (event) => {
        if (!isComponentMounted) return;
        // Release lock as soon as response arrives from the cloud
        isAwaitingResponse.current = false;

        try {
          const data = JSON.parse(event.data);
          if (data.status === "loading") {
            setConnectionStatus("loading_models");
            if (data.environment) setEnvironment(data.environment);
            // Re-check after 1 second
            setTimeout(dispatchNextFrame, 1000);
          } else {
            setConnectionStatus("active");
            if (data.environment) setEnvironment(data.environment);
            if (data.faces) setFaces(data.faces);
            // Adaptive rate: Dispatch next frame in 100ms (smooth, responsive, zero backlog)
            setTimeout(dispatchNextFrame, 100);
          }
        } catch (e) {
          console.error("Error parsing WebSocket message:", e);
        }
      };

      ws.onerror = (err) => {
        console.error("WebSocket error:", err);
      };

      ws.onclose = (event) => {
        if (!isComponentMounted) return;
        console.warn(`WebSocket closed (code: ${event.code}). Auto-reconnecting in 2.5s...`);
        setConnectionStatus("error");
        setErrorMessage("Connection to cloud backend lost. Reconnecting...");
        isAwaitingResponse.current = false;
        reconnectTimer = setTimeout(connectWebSocket, 2500);
      };
    };

    connectWebSocket();

    // Safety watchdog: If a frame times out for >3 seconds, release lock to resume stream
    heartbeatTimer = setInterval(() => {
      if (isAwaitingResponse.current && wsRef.current?.readyState === WebSocket.OPEN) {
        console.warn("[WATCHDOG] Frame timeout detected. Resetting pipeline lock.");
        isAwaitingResponse.current = false;
        dispatchNextFrame();
      }
    }, 3000);

    return () => {
      isComponentMounted = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      if (wsRef.current) wsRef.current.close();
    };
  }, []);

  const hasSpoof = faces.some(f => f.liveness === "SPOOF");
  const hasUncertain = faces.some(f => f.liveness === "UNCERTAIN");
  const hasDenied = faces.some(f => f.access === "DENIED");
  const hasGranted = faces.some(f => f.access === "GRANTED");

  return (
    <div className="p-8 h-full flex flex-col">
      <header className="mb-6 flex items-center justify-between">
        <div>
          <h2 className="text-3xl font-bold text-white mb-2">Live Surveillance</h2>
          <p className="text-slate-400">AI Anti-Spoofing Liveness Guard, FaceNet biometric tracking, and access verification.</p>
        </div>

        {/* Dynamic Status Indicator */}
        <div className="flex items-center gap-2">
          {connectionStatus === 'active' && (
            <div className="flex items-center gap-2 px-4 py-2 bg-emerald-500/20 text-emerald-400 rounded-full font-medium">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
              Cloud Live • Liveness Guard Active
            </div>
          )}
          {connectionStatus === 'loading_models' && (
            <div className="flex items-center gap-2 px-4 py-2 bg-amber-500/20 text-amber-400 rounded-full font-medium">
              <Loader2 className="w-4 h-4 animate-spin" />
              AI Models Loading in Cloud...
            </div>
          )}
          {connectionStatus === 'connecting' && (
            <div className="flex items-center gap-2 px-4 py-2 bg-blue-500/20 text-blue-400 rounded-full font-medium">
              <Wifi className="w-4 h-4 animate-pulse" />
              Connecting to Cloud Server...
            </div>
          )}
          {connectionStatus === 'error' && (
            <div className="flex items-center gap-2 px-4 py-2 bg-red-500/20 text-red-400 rounded-full font-medium">
              <WifiOff className="w-4 h-4" />
              Backend Disconnected (Retrying...)
            </div>
          )}
        </div>
      </header>

      {/* Access Verdict Banner */}
      {faces.length > 0 && (
        <div className={`mb-6 p-4 rounded-xl border flex items-center justify-center gap-3 animate-in fade-in slide-in-from-top-4 ${
          hasSpoof 
            ? 'bg-red-500/30 border-red-500 text-red-400 shadow-[0_0_25px_rgba(239,68,68,0.4)]' 
            : hasUncertain
            ? 'bg-amber-500/20 border-amber-500 text-amber-400'
            : hasDenied 
            ? 'bg-red-500/20 border-red-500 text-red-400' 
            : 'bg-emerald-500/20 border-emerald-500 text-emerald-400'
        }`}>
          {hasSpoof ? (
            <ShieldAlert className="w-8 h-8 animate-bounce text-red-400" />
          ) : hasUncertain ? (
            <AlertCircle className="w-8 h-8 text-amber-400" />
          ) : hasDenied ? (
            <AlertCircle className="w-8 h-8" />
          ) : (
            <ShieldCheck className="w-8 h-8" />
          )}
          <h1 className="text-2xl font-black uppercase tracking-widest text-center">
            {hasSpoof 
              ? "SPOOF DETECTED - ACCESS DENIED (PRESENTATION ATTACK BLOCKED)" 
              : hasUncertain
              ? "LIVENESS CHECK FAILED - ACCESS DENIED (VERIFICATION REQUIRED)"
              : hasDenied 
              ? "ACCESS DENIED - UNVERIFIED ENTITY DETECTED" 
              : "ACCESS GRANTED - LIVE IDENTITY VERIFIED"}
          </h1>
        </div>
      )}

      {errorMessage && (
        <div className="mb-4 p-3 bg-red-500/10 border border-red-500/20 rounded-lg text-red-400 text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {errorMessage}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 flex-1 min-h-0">
        {/* Video Stream Container */}
        <div className="lg:col-span-2 bg-slate-800 rounded-xl border border-slate-700 overflow-hidden relative flex flex-col">
          <div className="p-4 border-b border-slate-700 bg-slate-900/50 flex items-center justify-between z-10">
            <div className="flex items-center gap-2 text-slate-300 font-medium">
              <Camera className="w-5 h-5 text-emerald-400" /> Main Surveillance Camera
            </div>
            <div className="text-xs text-slate-400 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" /> MiniFASNet Anti-Spoof Protection
            </div>
          </div>
          
          <div className="flex-1 bg-black relative flex items-center justify-center overflow-hidden">
            <video 
              ref={videoRef} 
              autoPlay 
              playsInline 
              muted 
              className="absolute inset-0 w-full h-full object-contain"
            />
            <canvas ref={canvasRef} className="hidden" />
            
            {/* Real-time Bounding Box Overlays */}
            {faces.map((f, idx) => {
              const isSpoof = f.liveness === 'SPOOF';
              const isUncertain = f.liveness === 'UNCERTAIN';
              const livenessConf = f.liveness_score ? (f.liveness_score * 100).toFixed(1) : '100.0';

              let borderColor = 'border-emerald-500 shadow-[0_0_15px_rgba(16,185,129,0.5)]';
              let topBadgeColor = 'bg-emerald-600';
              let topBadgeText = 'LIVE / REAL FACE';

              if (isSpoof) {
                borderColor = 'border-red-600 shadow-[0_0_20px_rgba(220,38,38,0.8)] animate-pulse';
                topBadgeColor = 'bg-red-600';
                topBadgeText = 'SPOOF DETECTED';
              } else if (isUncertain) {
                borderColor = 'border-amber-500 shadow-[0_0_15px_rgba(245,158,11,0.6)]';
                topBadgeColor = 'bg-amber-600';
                topBadgeText = 'LIVENESS CHECK FAILED';
              } else if (f.access === 'DENIED') {
                borderColor = 'border-rose-500 shadow-[0_0_15px_rgba(244,63,94,0.5)]';
                topBadgeColor = 'bg-rose-600';
                topBadgeText = 'LIVE / REAL FACE (UNKNOWN)';
              }

              return (
                <div 
                  key={idx}
                  className={`absolute border-4 transition-all duration-75 ${borderColor} bg-black/10`}
                  style={{
                    left: `${(f.box[0] / 480) * 100}%`,
                    top: `${(f.box[1] / 360) * 100}%`,
                    width: `${(f.box[2] / 480) * 100}%`,
                    height: `${(f.box[3] / 360) * 100}%`
                  }}
                >
                  {/* Top Badge: Liveness Verdict and Confidence */}
                  <div className={`absolute -top-11 left-[-4px] px-2.5 py-1 text-xs font-black text-white whitespace-nowrap rounded-t flex items-center gap-1.5 shadow-md ${topBadgeColor}`}>
                    <span>{topBadgeText}</span>
                    <span className="opacity-90 font-mono text-[10px] bg-black/30 px-1.5 py-0.5 rounded">
                      {livenessConf}%
                    </span>
                  </div>

                  {/* Bottom Badge: Face Recognition Result and Access */}
                  <div className={`absolute -bottom-8 left-[-4px] px-2 py-0.5 text-[11px] font-bold text-white whitespace-nowrap rounded-b shadow-md flex items-center gap-2 ${
                    f.access === 'GRANTED' ? 'bg-emerald-900 border border-emerald-600' : 'bg-slate-900 border border-slate-700'
                  }`}>
                    <span>{f.name} ({f.score.toFixed(2)})</span>
                    <span className={`px-1.5 py-0.2 rounded text-[10px] uppercase font-black ${
                      f.access === 'GRANTED' ? 'bg-emerald-500 text-black' : 'bg-red-500 text-white'
                    }`}>
                      ACCESS {f.access}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Info Column */}
        <div className="flex flex-col gap-6">
          <div className="bg-slate-800 rounded-xl p-6 border border-slate-700">
            <h3 className="text-lg font-semibold text-white mb-3">Environment Context</h3>
            <div className="p-4 bg-slate-900/50 rounded-lg border border-slate-700/50 italic text-slate-300">
              "{environment}"
            </div>
          </div>

          <div className="bg-slate-800 rounded-xl p-6 border border-slate-700 flex-1 flex flex-col">
            <h3 className="text-lg font-semibold text-white mb-3">Live Biometric Log</h3>
            <div className="flex-1 bg-slate-900/50 rounded-lg border border-slate-700/50 p-4 overflow-auto space-y-3">
              {faces.length === 0 && (
                <p className="text-slate-500 text-sm italic">No faces detected in current frame.</p>
              )}
              {faces.map((f, i) => {
                const isSpoof = f.liveness === 'SPOOF';
                const isUncertain = f.liveness === 'UNCERTAIN';
                const livenessConf = f.liveness_score ? (f.liveness_score * 100).toFixed(1) : '100.0';
                const timeStr = f.timestamp || new Date().toLocaleTimeString();

                return (
                  <div key={i} className={`text-sm p-3 rounded-lg border font-medium flex flex-col gap-2 transition-all ${
                    isSpoof 
                      ? 'bg-red-500/10 text-red-400 border-red-500/30' 
                      : isUncertain 
                      ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                      : f.access === 'GRANTED' 
                      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' 
                      : 'bg-slate-800 text-slate-300 border-slate-700'
                  }`}>
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 font-bold">
                        {isSpoof ? (
                          <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
                        ) : f.access === 'GRANTED' ? (
                          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                        ) : (
                          <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                        )}
                        <span>{f.name}</span>
                      </span>
                      <span className="text-[11px] font-mono text-slate-500">{timeStr}</span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-slate-700/50">
                      <div>
                        <span className="text-slate-400">Liveness: </span>
                        <strong className={isSpoof ? 'text-red-400' : isUncertain ? 'text-amber-400' : 'text-emerald-400'}>
                          {isSpoof ? 'SPOOF DETECTED' : isUncertain ? 'LIVENESS CHECK FAILED' : 'LIVE / REAL FACE'} ({livenessConf}%)
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-400">Verdict: </span>
                        <strong className={f.access === 'GRANTED' ? 'text-emerald-400' : 'text-red-400'}>
                          ACCESS {f.access}
                        </strong>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}