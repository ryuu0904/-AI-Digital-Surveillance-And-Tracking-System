"use client";
import { BACKEND_URL } from '@/config';

import { useEffect, useState } from "react";
import { History, Globe, Focus } from "lucide-react";

interface LogEntry {
  timestamp: string;
  event_type: string;
  identity: string;
  camera: string;
  confidence: number | null;
  image_path: string | null;
}

export default function Tracking() {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchLogs = async () => {
      try {
        const res = await fetch(`${BACKEND_URL}/logs?limit=500`);
        const data = await res.json();
        setLogs(data);
      } catch (err) {
        console.error("Failed to fetch tracking logs from backend");
      } finally {
        setLoading(false);
      }
    };
    
    fetchLogs();
    const interval = setInterval(fetchLogs, 5000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="p-8 h-full flex flex-col">
      <header className="mb-8">
        <h2 className="text-3xl font-bold text-white mb-2">Continuous Tracking & Environment</h2>
        <p className="text-slate-400">A complete chronological history of all tracked movements and environment changes.</p>
      </header>

      <div className="flex-1 min-h-0 bg-slate-800 rounded-xl border border-slate-700 overflow-hidden flex flex-col">
        <div className="p-4 border-b border-slate-700 bg-slate-800 flex items-center gap-2">
          <History className="w-5 h-5 text-blue-400" />
          <h3 className="font-semibold text-white">Full Timeline</h3>
        </div>
        
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {loading && <p className="text-slate-500 text-center">Loading timeline from cloud server...</p>}
          {!loading && logs.length === 0 && <p className="text-slate-500 text-center">No tracking data found.</p>}
          
          <div className="relative border-l-2 border-slate-700 ml-4 space-y-8 pb-8">
            {logs.map((log, idx) => {
              const imgUrl = log.image_path ? (log.image_path.startsWith('http') ? log.image_path : `${BACKEND_URL}${log.image_path}`) : null;
              return (
                <div key={idx} className="relative pl-8">
                  {/* Timeline Dot */}
                  <div className={`absolute -left-[9px] top-1 w-4 h-4 rounded-full border-4 border-slate-800 ${
                    log.event_type === 'ENVIRONMENT' ? 'bg-blue-400' :
                    log.event_type === 'UNKNOWN' ? 'bg-red-500' : 'bg-emerald-500'
                  }`} />
                  
                  <div className="bg-slate-900/50 rounded-xl p-5 border border-slate-700/50 hover:bg-slate-700/30 transition-colors">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-sm font-medium text-slate-400 flex items-center gap-2">
                        {log.event_type === 'ENVIRONMENT' ? <Globe className="w-4 h-4" /> : <Focus className="w-4 h-4" />}
                        {log.timestamp}
                      </span>
                      <span className={`px-2 py-1 text-xs rounded-full font-bold ${
                        log.event_type === 'ENVIRONMENT' ? 'bg-blue-500/20 text-blue-400' :
                        log.event_type === 'UNKNOWN' ? 'bg-red-500/20 text-red-400' : 'bg-emerald-500/20 text-emerald-400'
                      }`}>
                        {log.event_type}
                      </span>
                    </div>
                    
                    <div className="flex items-start gap-4">
                      {imgUrl && (
                        <img src={imgUrl} alt="Captured" className="w-16 h-16 rounded-lg object-cover border border-slate-600" />
                      )}
                      <div>
                        {log.event_type === 'ENVIRONMENT' ? (
                          <p className="text-lg text-slate-200 italic font-medium">"{log.identity}"</p>
                        ) : (
                          <div>
                            <p className="text-lg text-white font-medium">{log.identity}</p>
                            <p className="text-sm text-slate-500">Confidence: {log.confidence?.toFixed(3)}</p>
                          </div>
                        )}
                        <p className="text-sm text-slate-500 mt-1">Source: {log.camera}</p>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
