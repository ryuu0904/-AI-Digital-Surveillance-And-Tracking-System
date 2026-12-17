"use client";
import { BACKEND_URL, WS_URL } from '@/config';

import { useEffect, useState } from "react";
import { Activity, Users, AlertTriangle, ShieldCheck } from "lucide-react";

interface LogEntry {
  timestamp: string;
  event_type: string;
  identity: string;
  camera: string;
  confidence: number | null;
  image_path: string | null;
}

interface Stats {
  active_cameras: number;
  known_identities: number;
  unknown_alerts: number;
  system_status: string;
}

export default function Dashboard() {
  const [stats, setStats] = useState<Stats>({ active_cameras: 0, known_identities: 0, unknown_alerts: 0, system_status: 'Loading' });
  const [logs, setLogs] = useState<LogEntry[]>([]);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const statsRes = await fetch(`${BACKEND_URL}/stats`);
        const statsData = await statsRes.json();
        setStats(statsData);

        const logsRes = await fetch(`${BACKEND_URL}/logs`);
        const logsData = await logsRes.json();
        setLogs(logsData.filter((l: LogEntry) => l.event_type !== 'ENVIRONMENT').slice(0, 4));
      } catch (e) {
        console.error("Failed to fetch dashboard data from cloud backend");
      }
    };
    fetchData();
    const interval = setInterval(fetchData, 5000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="p-8">
      <header className="mb-8">
        <h2 className="text-3xl font-bold text-white mb-2">System Dashboard</h2>
        <p className="text-slate-400">Overview of your AI tracking and surveillance system.</p>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        <StatCard title="Active Cameras" value={stats.active_cameras.toString()} icon={<Activity className="w-6 h-6 text-emerald-400" />} />
        <StatCard title="Known Identities" value={stats.known_identities.toString()} icon={<Users className="w-6 h-6 text-blue-400" />} />
        <StatCard title="Unknown Alerts" value={stats.unknown_alerts.toString()} icon={<AlertTriangle className="w-6 h-6 text-amber-400" />} />
        <StatCard title="System Status" value={stats.system_status} icon={<ShieldCheck className={`w-6 h-6 ${stats.system_status === 'Secure' ? 'text-emerald-400' : 'text-red-400'}`} />} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Recent Events */}
        <div className="bg-slate-800 rounded-xl p-6 border border-slate-700 h-[450px] overflow-auto">
          <h3 className="text-xl font-semibold mb-4 text-white">Recent Detections</h3>
          <div className="space-y-4">
            {logs.length === 0 && <p className="text-slate-500">No events logged yet.</p>}
            {logs.map((log, i) => {
              const parts = log.identity.split(" | ");
              const name = parts[0] || log.identity;
              const access = parts[1] || log.event_type;
              const imgUrl = log.image_path ? (log.image_path.startsWith('http') ? log.image_path : `${BACKEND_URL}${log.image_path}`) : null;
              
              return (
                <div key={i} className="flex items-center justify-between p-4 bg-slate-900/50 rounded-lg border border-slate-700/50">
                  <div className="flex items-start gap-4">
                    {imgUrl && (
                      <img 
                        src={imgUrl} 
                        alt="Captured Face" 
                        className="w-14 h-14 rounded-lg object-cover border border-slate-600"
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                          const fallback = e.currentTarget.parentElement?.querySelector('.fallback-icon');
                          if (fallback) (fallback as HTMLElement).style.display = 'flex';
                        }}
                      />
                    )}
                    <div 
                      className={`fallback-icon w-14 h-14 rounded-lg flex items-center justify-center border border-slate-700 ${imgUrl ? 'hidden' : ''} ${log.event_type === 'UNKNOWN' ? 'bg-red-500/20' : 'bg-slate-700'}`}
                    >
                      <Users className={`w-6 h-6 ${log.event_type === 'UNKNOWN' ? 'text-red-400' : 'text-slate-400'}`} />
                    </div>
                    <div className="flex flex-col justify-center">
                      <div className="flex items-center gap-3 mb-1">
                        <p className="text-lg font-bold text-white">{name}</p>
                        <span className={`px-2 py-0.5 text-xs font-bold rounded uppercase ${
                          access.includes('DENIED') || access === 'UNKNOWN' ? 'bg-red-500/20 text-red-400' : 'bg-emerald-500/20 text-emerald-400'
                        }`}>
                          {access}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 font-medium">{log.camera} • {log.timestamp}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Movement Details */}
        <div className="bg-slate-800 rounded-xl p-6 border border-slate-700 h-[450px] overflow-auto">
          <h3 className="text-xl font-semibold mb-4 text-white">Movement Details</h3>
          <div className="space-y-4">
            {logs.length === 0 && <p className="text-slate-500">No movement data logged yet.</p>}
            {logs.map((log, i) => {
              const parts = log.identity.split(" | ");
              const name = parts[0] || log.identity;
              const context = parts[2] || "No physical movement detected.";
              
              return (
                <div key={i} className="p-4 bg-slate-900/50 rounded-lg border border-slate-700/50 flex flex-col gap-2">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span className="font-semibold text-blue-400">{name}</span>
                    <span>{log.timestamp}</span>
                  </div>
                  <p className="text-slate-300 italic text-sm leading-relaxed">
                    Detected doing: <span className="font-medium text-white">"{context}"</span>
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function StatCard({ title, value, icon }: { title: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="bg-slate-800 p-6 rounded-xl border border-slate-700 flex items-start justify-between">
      <div>
        <p className="text-sm font-medium text-slate-400 mb-1">{title}</p>
        <p className="text-2xl font-bold text-white">{value}</p>
      </div>
      <div className="p-3 bg-slate-900/50 rounded-lg">
        {icon}
      </div>
    </div>
  );
}
