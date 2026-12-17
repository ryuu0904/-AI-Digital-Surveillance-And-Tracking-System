"use client";
import { BACKEND_URL } from '@/config';

import { useEffect, useState } from "react";
import { FileText, AlertTriangle, ShieldCheck } from "lucide-react";

interface LogEntry {
  timestamp: string;
  event_type: string;
  identity: string;
  camera: string;
  confidence: number | null;
  image_path: string | null;
}

export default function Logs() {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchLogs = async () => {
      try {
        const res = await fetch(`${BACKEND_URL}/logs`);
        const data = await res.json();
        setLogs(data);
      } catch (err) {
        console.error("Failed to fetch logs from backend");
      } finally {
        setLoading(false);
      }
    };
    
    fetchLogs();
    const interval = setInterval(fetchLogs, 5000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="p-8">
      <header className="mb-8">
        <h2 className="text-3xl font-bold text-white mb-2">System Logs</h2>
        <p className="text-slate-400">Historic data of all tracking events, unknown faces, and alerts.</p>
      </header>

      <div className="bg-slate-800 rounded-xl border border-slate-700 overflow-hidden">
        <div className="p-4 border-b border-slate-700 bg-slate-800 flex items-center justify-between">
          <h3 className="font-semibold text-white flex items-center gap-2">
            <FileText className="w-5 h-5 text-slate-400" />
            Event History
          </h3>
          <button className="text-sm px-4 py-2 bg-slate-700 hover:bg-slate-600 text-white rounded-lg transition-colors">
            Export CSV
          </button>
        </div>
        
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-900/50 text-slate-400 text-sm">
                <th className="p-4 font-medium">Timestamp</th>
                <th className="p-4 font-medium">Capture</th>
                <th className="p-4 font-medium">Event Type</th>
                <th className="p-4 font-medium">Identity / Description</th>
                <th className="p-4 font-medium">Camera</th>
                <th className="p-4 font-medium">Confidence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700 text-slate-300">
              {loading && <tr><td colSpan={6} className="p-4 text-center">Loading logs from cloud server...</td></tr>}
              {!loading && logs.length === 0 && <tr><td colSpan={6} className="p-4 text-center">No logs found in the database.</td></tr>}
              
              {logs.map((log, idx) => {
                const imgUrl = log.image_path ? (log.image_path.startsWith('http') ? log.image_path : `${BACKEND_URL}${log.image_path}`) : null;
                return (
                  <tr key={idx} className="hover:bg-slate-700/30 transition-colors">
                    <td className="p-4 text-sm text-slate-400">{log.timestamp}</td>
                    <td className="p-4">
                      {imgUrl ? (
                        <img src={imgUrl} alt="Captured" className="w-12 h-12 object-cover rounded border border-slate-600" />
                      ) : (
                        <div className="w-12 h-12 bg-slate-800 rounded flex items-center justify-center text-xs text-slate-500 border border-slate-700">None</div>
                      )}
                    </td>
                    <td className="p-4">
                      <span className={`px-2 py-1 text-xs rounded-full font-medium flex items-center gap-1 w-max ${
                        log.event_type === 'UNKNOWN' ? 'bg-red-500/20 text-red-400' : 'bg-emerald-500/20 text-emerald-400'
                      }`}>
                        {log.event_type === 'UNKNOWN' ? <AlertTriangle className="w-3 h-3" /> : <ShieldCheck className="w-3 h-3" />}
                        {log.event_type}
                      </span>
                    </td>
                    <td className="p-4 font-medium">{log.identity}</td>
                    <td className="p-4">{log.camera}</td>
                    <td className="p-4 text-slate-500">{log.confidence ? log.confidence.toFixed(3) : '-'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
