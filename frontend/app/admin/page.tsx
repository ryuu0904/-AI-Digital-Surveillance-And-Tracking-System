"use client";

import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BACKEND_URL } from "@/config";
import { getStoredUser, clearAuthSession, authFetch, UserProfile } from "@/utils/auth";
import SuspiciousActivityCenter, {
  SuspiciousActivityAlert,
  SuspiciousActivityStats,
  SuspiciousActivityConfig,
} from "@/components/SuspiciousActivityCenter";
import {
  ShieldAlert,
  ShieldCheck,
  Users,
  Camera,
  Activity,
  List,
  LogOut,
  Trash2,
  Lock,
  Cpu,
  RefreshCw,
  AlertTriangle,
  UserCheck,
  CheckCircle2,
  UserX,
  Eye,
  Clock,
  Filter,
  Check,
  X,
  Bell,
  BellRing,
  AlertOctagon,
  ExternalLink,
  BarChart3
} from "lucide-react";
import SurveillanceAnalytics from "@/components/SurveillanceAnalytics";

interface AdminUserRecord {
  id: string;
  full_name: string;
  email: string;
  username: string;
  role: string;
  created_at: string;
  last_login: string | null;
}

interface AdminSystemStats {
  users_count: number;
  faces_count: number;
  logs_count: number;
  spoof_alerts: number;
  unknown_alerts?: number;
  today_unknown?: number;
  new_unknown_alerts?: number;
  suspicious_alerts?: number;
  new_suspicious_alerts?: number;
  system_status: Record<string, any>;
  similarity_threshold: number;
}

interface UnknownAlert {
  id: number;
  timestamp: string;
  event_type: string;
  identity: string;
  camera: string;
  confidence: number | null;
  image_path: string | null;
  review_status: "New" | "Reviewed" | "Resolved";
  access: string;
}

interface UnknownAlertStats {
  total_unknown: number;
  today_unknown: number;
  new_alerts: number;
  reviewed_alerts: number;
  resolved_alerts: number;
  max_alert_id: number;
}

export default function AdminDashboardPage() {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [isAuthorized, setIsAuthorized] = useState<boolean | null>(null);
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [stats, setStats] = useState<AdminSystemStats | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [actionMsg, setActionMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [activeTab, setActiveTab] = useState<"users" | "alerts" | "suspicious" | "analytics" | "security">("users");

  // Unknown Alert Center State
  const [alerts, setAlerts] = useState<UnknownAlert[]>([]);
  const [alertStats, setAlertStats] = useState<UnknownAlertStats | null>(null);
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string>("all");
  const [isAlertsLoading, setIsAlertsLoading] = useState(false);
  const [selectedAlertForModal, setSelectedAlertForModal] = useState<UnknownAlert | null>(null);
  const [liveNewAlertToast, setLiveNewAlertToast] = useState<UnknownAlert | null>(null);
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(true);

  // Tracking last seen alert ID for real-time de-duplication
  const lastSeenAlertIdRef = useRef<number>(0);
  const isFirstLoadRef = useRef<boolean>(true);

  // Suspicious Activity Alert Center State
  const [suspiciousAlerts, setSuspiciousAlerts] = useState<SuspiciousActivityAlert[]>([]);
  const [suspiciousStats, setSuspiciousStats] = useState<SuspiciousActivityStats | null>(null);
  const [suspiciousConfig, setSuspiciousConfig] = useState<SuspiciousActivityConfig | null>(null);
  const [suspiciousCategoryFilter, setSuspiciousCategoryFilter] = useState<string>("all");
  const [suspiciousStatusFilter, setSuspiciousStatusFilter] = useState<string>("all");
  const [suspiciousStartDate, setSuspiciousStartDate] = useState<string>("");
  const [suspiciousEndDate, setSuspiciousEndDate] = useState<string>("");
  const [isSuspiciousLoading, setIsSuspiciousLoading] = useState(false);
  const [selectedSuspiciousModal, setSelectedSuspiciousModal] = useState<SuspiciousActivityAlert | null>(null);
  const [liveSuspiciousToast, setLiveSuspiciousToast] = useState<SuspiciousActivityAlert | null>(null);
  const lastSeenSuspiciousIdRef = useRef<number>(0);
  const isFirstSuspiciousLoadRef = useRef<boolean>(true);

  useEffect(() => {
    const user = getStoredUser();
    setCurrentUser(user);

    if (!user || user.role !== "admin") {
      setIsAuthorized(false);
      setIsLoading(false);
      return;
    }

    setIsAuthorized(true);
    fetchAdminData();
    fetchAlertsData();
    fetchSuspiciousData();
  }, []);

  // Real-Time Background Polling for Live Unknown Person & Suspicious Activity Alerts (every 3.5s)
  useEffect(() => {
    if (!isAuthorized || !autoRefreshEnabled) return;

    const interval = setInterval(async () => {
      try {
        const [statsRes, suspStatsRes] = await Promise.all([
          authFetch(`${BACKEND_URL}/api/admin/unknown-alerts/stats`),
          authFetch(`${BACKEND_URL}/api/admin/suspicious-activities/stats`),
        ]);

        if (statsRes.ok) {
          const data = await statsRes.json();
          const currentStats: UnknownAlertStats = data.stats;
          setAlertStats(currentStats);

          if (
            !isFirstLoadRef.current &&
            currentStats.max_alert_id > 0 &&
            currentStats.max_alert_id > lastSeenAlertIdRef.current
          ) {
            const newAlertsRes = await authFetch(
              `${BACKEND_URL}/api/admin/unknown-alerts?since_id=${lastSeenAlertIdRef.current}&limit=5`
            );
            if (newAlertsRes.ok) {
              const newAlertsData = await newAlertsRes.json();
              const incoming: UnknownAlert[] = newAlertsData.alerts || [];
              if (incoming.length > 0) {
                const newest = incoming[0];
                setLiveNewAlertToast(newest);
                setAlerts((prev) => {
                  const existingIds = new Set(prev.map((a) => a.id));
                  const uniqueIncoming = incoming.filter((a) => !existingIds.has(a.id));
                  return [...uniqueIncoming, ...prev];
                });
              }
            }
            lastSeenAlertIdRef.current = currentStats.max_alert_id;
          } else if (isFirstLoadRef.current) {
            if (currentStats.max_alert_id > 0) {
              lastSeenAlertIdRef.current = currentStats.max_alert_id;
            }
            isFirstLoadRef.current = false;
          }
        }

        if (suspStatsRes.ok) {
          const sData = await suspStatsRes.json();
          const currentSuspStats: SuspiciousActivityStats = sData.stats;
          setSuspiciousStats(currentSuspStats);
          if (sData.config) {
            setSuspiciousConfig(sData.config);
          }

          if (
            !isFirstSuspiciousLoadRef.current &&
            currentSuspStats.max_alert_id > 0 &&
            currentSuspStats.max_alert_id > lastSeenSuspiciousIdRef.current
          ) {
            const newSuspRes = await authFetch(
              `${BACKEND_URL}/api/admin/suspicious-activities?since_id=${lastSeenSuspiciousIdRef.current}&limit=5`
            );
            if (newSuspRes.ok) {
              const newSuspData = await newSuspRes.json();
              const incomingSusp: SuspiciousActivityAlert[] = newSuspData.alerts || [];
              if (incomingSusp.length > 0) {
                setLiveSuspiciousToast(incomingSusp[0]);
                setSuspiciousAlerts((prev) => {
                  const existingIds = new Set(prev.map((a) => a.id));
                  const uniqueIncoming = incomingSusp.filter((a) => !existingIds.has(a.id));
                  return [...uniqueIncoming, ...prev];
                });
              }
            }
            lastSeenSuspiciousIdRef.current = currentSuspStats.max_alert_id;
          } else if (isFirstSuspiciousLoadRef.current) {
            if (currentSuspStats.max_alert_id > 0) {
              lastSeenSuspiciousIdRef.current = currentSuspStats.max_alert_id;
            }
            isFirstSuspiciousLoadRef.current = false;
          }
        }
      } catch (err) {
        console.error("Live alert polling error:", err);
      }
    }, 3500);

    return () => clearInterval(interval);
  }, [isAuthorized, autoRefreshEnabled]);

  const fetchAdminData = async () => {
    setIsLoading(true);
    try {
      const [usersRes, statsRes] = await Promise.all([
        authFetch(`${BACKEND_URL}/api/admin/users`),
        authFetch(`${BACKEND_URL}/api/admin/system-stats`),
      ]);

      if (usersRes.status === 403 || statsRes.status === 403) {
        setIsAuthorized(false);
        setIsLoading(false);
        return;
      }

      if (usersRes.ok) {
        const usersData = await usersRes.json();
        setUsers(usersData.users || []);
      }

      if (statsRes.ok) {
        const statsData = await statsRes.json();
        setStats(statsData);
      }
    } catch (err) {
      console.error("Admin data fetch error:", err);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchAlertsData = async (filter?: string) => {
    setIsAlertsLoading(true);
    const filterToUse = filter !== undefined ? filter : selectedStatusFilter;
    try {
      const [alertsRes, statsRes] = await Promise.all([
        authFetch(
          `${BACKEND_URL}/api/admin/unknown-alerts?limit=150${
            filterToUse !== "all" ? `&status=${filterToUse}` : ""
          }`
        ),
        authFetch(`${BACKEND_URL}/api/admin/unknown-alerts/stats`),
      ]);

      if (alertsRes.ok) {
        const alertsData = await alertsRes.json();
        setAlerts(alertsData.alerts || []);
      }

      if (statsRes.ok) {
        const statsData = await statsRes.json();
        const incomingStats: UnknownAlertStats = statsData.stats;
        setAlertStats(incomingStats);
        if (incomingStats.max_alert_id > lastSeenAlertIdRef.current) {
          lastSeenAlertIdRef.current = incomingStats.max_alert_id;
        }
      }
    } catch (err) {
      console.error("Error fetching unknown alerts:", err);
    } finally {
      setIsAlertsLoading(false);
    }
  };

  const handleUpdateAlertStatus = async (alertId: number, newStatus: "New" | "Reviewed" | "Resolved") => {
    try {
      const res = await authFetch(`${BACKEND_URL}/api/admin/unknown-alerts/${alertId}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });
      const data = await res.json();
      if (!res.ok || data.status === "error") {
        setActionMsg({ type: "error", text: data.message || "Failed to update alert status." });
        return;
      }

      // Update state locally
      setAlerts((prev) =>
        prev.map((a) => (a.id === alertId ? { ...a, review_status: newStatus } : a))
      );
      if (selectedAlertForModal && selectedAlertForModal.id === alertId) {
        setSelectedAlertForModal({ ...selectedAlertForModal, review_status: newStatus });
      }
      setActionMsg({ type: "success", text: `Alert #${alertId} marked as ${newStatus}.` });

      // Refresh aggregate counts
      const statsRes = await authFetch(`${BACKEND_URL}/api/admin/unknown-alerts/stats`);
      if (statsRes.ok) {
        const statsData = await statsRes.json();
        setAlertStats(statsData.stats);
      }
    } catch {
      setActionMsg({ type: "error", text: "Server error occurred while updating alert." });
    }
  };

  const fetchSuspiciousData = async (
    catOverride?: string,
    statusOverride?: string,
    startOverride?: string,
    endOverride?: string
  ) => {
    setIsSuspiciousLoading(true);
    const cat = catOverride !== undefined ? catOverride : suspiciousCategoryFilter;
    const st = statusOverride !== undefined ? statusOverride : suspiciousStatusFilter;
    const sDate = startOverride !== undefined ? startOverride : suspiciousStartDate;
    const eDate = endOverride !== undefined ? endOverride : suspiciousEndDate;

    try {
      const params = new URLSearchParams({ limit: "150" });
      if (cat && cat !== "all") params.set("category", cat);
      if (st && st !== "all") params.set("status", st);
      if (sDate) params.set("start_date", sDate);
      if (eDate) params.set("end_date", eDate);

      const [listRes, statsRes] = await Promise.all([
        authFetch(`${BACKEND_URL}/api/admin/suspicious-activities?${params.toString()}`),
        authFetch(`${BACKEND_URL}/api/admin/suspicious-activities/stats`),
      ]);

      if (listRes.ok) {
        const listData = await listRes.json();
        setSuspiciousAlerts(listData.alerts || []);
      }

      if (statsRes.ok) {
        const statsData = await statsRes.json();
        const incomingStats: SuspiciousActivityStats = statsData.stats;
        setSuspiciousStats(incomingStats);
        if (statsData.config) {
          setSuspiciousConfig(statsData.config);
        }
        if (incomingStats.max_alert_id > lastSeenSuspiciousIdRef.current) {
          lastSeenSuspiciousIdRef.current = incomingStats.max_alert_id;
        }
      }
    } catch (err) {
      console.error("Error fetching suspicious activities:", err);
    } finally {
      setIsSuspiciousLoading(false);
    }
  };

  const handleUpdateSuspiciousStatus = async (
    alertId: number,
    newStatus: "New" | "Reviewed" | "Resolved"
  ) => {
    try {
      const res = await authFetch(
        `${BACKEND_URL}/api/admin/suspicious-activities/${alertId}/status`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: newStatus }),
        }
      );
      const data = await res.json();
      if (!res.ok || data.status === "error") {
        setActionMsg({
          type: "error",
          text: data.message || "Failed to update suspicious activity status.",
        });
        return;
      }

      setSuspiciousAlerts((prev) =>
        prev.map((a) => (a.id === alertId ? { ...a, review_status: newStatus } : a))
      );
      if (selectedSuspiciousModal && selectedSuspiciousModal.id === alertId) {
        setSelectedSuspiciousModal({ ...selectedSuspiciousModal, review_status: newStatus });
      }
      setActionMsg({
        type: "success",
        text: `Suspicious Activity #${alertId} marked as ${newStatus}.`,
      });

      const statsRes = await authFetch(`${BACKEND_URL}/api/admin/suspicious-activities/stats`);
      if (statsRes.ok) {
        const sData = await statsRes.json();
        setSuspiciousStats(sData.stats);
      }
    } catch {
      setActionMsg({
        type: "error",
        text: "Server error occurred while updating suspicious activity status.",
      });
    }
  };

  const handleDeleteUser = async (userId: string, username: string) => {
    if (!confirm(`Are you sure you want to permanently delete user account '${username}'?`)) {
      return;
    }

    try {
      const res = await authFetch(`${BACKEND_URL}/api/admin/users/${userId}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok || data.status === "error") {
        setActionMsg({ type: "error", text: data.message || "Failed to delete user." });
        return;
      }
      setActionMsg({ type: "success", text: `User '${username}' successfully deleted.` });
      setUsers(users.filter((u) => u.id !== userId));
    } catch {
      setActionMsg({ type: "error", text: "Server error occurred while deleting user." });
    }
  };

  const handleLogout = () => {
    clearAuthSession();
    router.push("/admin/login");
  };

  // 403 Access Forbidden State
  if (isAuthorized === false) {
    return (
      <div className="py-20 flex flex-col justify-center items-center px-4">
        <div className="max-w-md w-full bg-slate-900 border border-red-500/30 rounded-2xl p-8 text-center shadow-2xl">
          <div className="w-16 h-16 rounded-full bg-red-500/10 border border-red-500/30 flex items-center justify-center mx-auto mb-4 text-red-400">
            <ShieldAlert className="w-8 h-8" />
          </div>
          <h2 className="text-2xl font-black text-white mb-2">Access Denied (403)</h2>
          <p className="text-sm text-slate-400 mb-6 leading-relaxed">
            You do not possess Administrator privileges to view this console. This security event has been logged on the server.
          </p>
          <div className="flex flex-col gap-3">
            <Link
              href="/"
              className="py-3 px-4 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-sm font-semibold transition-all"
            >
              Return to Operator Dashboard
            </Link>
            <Link
              href="/admin/login"
              className="py-3 px-4 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-sm font-semibold transition-all"
            >
              Sign In as Administrator
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Filter alerts for the history table
  const filteredAlerts =
    selectedStatusFilter === "all"
      ? alerts
      : alerts.filter(
          (a) => a.review_status.toLowerCase() === selectedStatusFilter.toLowerCase()
        );

  const recentSnapshots = alerts.slice(0, 6);

  return (
    <div className="max-w-7xl mx-auto space-y-8">
      {/* Real-Time Live Notification Toast */}
      {liveNewAlertToast && (
        <div className="fixed top-6 right-6 z-50 max-w-md w-full bg-slate-900 border-2 border-red-500 rounded-2xl p-5 shadow-[0_0_35px_rgba(239,68,68,0.4)] animate-in slide-in-from-top-6 duration-300">
          <div className="flex items-start gap-4">
            <div className="p-3 bg-red-500/20 rounded-xl text-red-400 border border-red-500/30 shrink-0">
              <BellRing className="w-6 h-6 animate-bounce" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-black uppercase tracking-wider text-red-400 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-red-400 animate-ping" />
                  Instant Security Alert
                </span>
                <span className="text-[11px] font-mono text-slate-400">
                  {liveNewAlertToast.timestamp.split(" ")[1] || liveNewAlertToast.timestamp}
                </span>
              </div>
              <h4 className="text-sm font-bold text-white truncate">
                Unknown Individual Detected
              </h4>
              <p className="text-xs text-slate-400 mt-0.5">
                Camera: <span className="text-slate-200">{liveNewAlertToast.camera}</span> • Access{" "}
                <span className="text-red-400 font-bold">DENIED</span>
              </p>

              {liveNewAlertToast.image_path && (
                <div className="mt-3 flex items-center gap-3">
                  <img
                    src={
                      liveNewAlertToast.image_path.startsWith("http")
                        ? liveNewAlertToast.image_path
                        : `${BACKEND_URL}${liveNewAlertToast.image_path}`
                    }
                    alt="Intruder Snapshot"
                    className="w-12 h-12 rounded-lg object-cover border border-red-500/40 cursor-pointer hover:scale-105 transition-transform"
                    onClick={() => setSelectedAlertForModal(liveNewAlertToast)}
                  />
                  <div className="flex gap-2">
                    <button
                      onClick={() => {
                        handleUpdateAlertStatus(liveNewAlertToast.id, "Reviewed");
                        setLiveNewAlertToast(null);
                      }}
                      className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold transition-all"
                    >
                      Acknowledge
                    </button>
                    <button
                      onClick={() => {
                        setSelectedAlertForModal(liveNewAlertToast);
                        setActiveTab("alerts");
                        setLiveNewAlertToast(null);
                      }}
                      className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-semibold transition-all"
                    >
                      View Details
                    </button>
                  </div>
                </div>
              )}
            </div>
            <button
              onClick={() => setLiveNewAlertToast(null)}
              className="text-slate-500 hover:text-white p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Real-Time Suspicious Activity Notification Toast */}
      {liveSuspiciousToast && (
        <div className="fixed bottom-6 right-6 z-50 max-w-md w-full bg-slate-900 border-2 border-orange-500 rounded-2xl p-5 shadow-[0_0_35px_rgba(249,115,22,0.4)] animate-in slide-in-from-bottom-6 duration-300">
          <div className="flex items-start gap-4">
            <div className="p-3 bg-orange-500/20 rounded-xl text-orange-400 border border-orange-500/30 shrink-0">
              <AlertOctagon className="w-6 h-6 animate-pulse" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-black uppercase tracking-wider text-orange-400">
                  Suspicious Activity Triggered
                </span>
                <span className="text-[11px] font-mono text-slate-400">
                  #{liveSuspiciousToast.id}
                </span>
              </div>
              <h4 className="text-sm font-bold text-white truncate">
                {liveSuspiciousToast.alert_type}
              </h4>
              <p className="text-xs text-slate-400 mt-0.5 line-clamp-2">
                {liveSuspiciousToast.description}
              </p>
              <div className="mt-3 flex gap-2">
                <button
                  onClick={() => {
                    handleUpdateSuspiciousStatus(liveSuspiciousToast.id, "Reviewed");
                    setLiveSuspiciousToast(null);
                  }}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold transition-all"
                >
                  Acknowledge
                </button>
                <button
                  onClick={() => {
                    setSelectedSuspiciousModal(liveSuspiciousToast);
                    setActiveTab("suspicious");
                    setLiveSuspiciousToast(null);
                  }}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-semibold transition-all"
                >
                  Inspect Activity
                </button>
              </div>
            </div>
            <button
              onClick={() => setLiveSuspiciousToast(null)}
              className="text-slate-500 hover:text-white p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Admin Top Header */}
      <header className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-6 border-b border-slate-800">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div className="p-2 rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-400">
              <Lock className="w-5 h-5" />
            </div>
            <h1 className="text-3xl font-black text-white tracking-tight">Admin Console</h1>
            <span className="px-3 py-1 bg-blue-500/20 text-blue-400 rounded-full text-xs font-black uppercase tracking-wider border border-blue-500/30">
              ADMINISTRATOR
            </span>
          </div>
          <p className="text-sm text-slate-400">
            Signed in as <strong className="text-white">{currentUser?.full_name}</strong> (
            <span className="text-slate-300 font-mono">{currentUser?.email}</span>)
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              fetchAdminData();
              fetchAlertsData();
              fetchSuspiciousData();
            }}
            disabled={isLoading || isAlertsLoading || isSuspiciousLoading}
            className="p-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl border border-slate-700 transition-all"
            title="Refresh Telemetry & Alerts"
          >
            <RefreshCw
              className={`w-4 h-4 ${
                isLoading || isAlertsLoading || isSuspiciousLoading ? "animate-spin" : ""
              }`}
            />
          </button>
          <button
            onClick={handleLogout}
            className="flex items-center gap-2 py-2.5 px-4 bg-red-600/20 hover:bg-red-600/30 text-red-400 rounded-xl border border-red-500/30 font-semibold text-sm transition-all"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      {/* Action Notification */}
      {actionMsg && (
        <div
          className={`p-4 rounded-xl border flex items-center justify-between ${
            actionMsg.type === "success"
              ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
              : "bg-red-500/10 border-red-500/30 text-red-400"
          }`}
        >
          <div className="flex items-center gap-2 text-sm font-medium">
            {actionMsg.type === "success" ? (
              <CheckCircle2 className="w-5 h-5" />
            ) : (
              <AlertTriangle className="w-5 h-5" />
            )}
            <span>{actionMsg.text}</span>
          </div>
          <button onClick={() => setActionMsg(null)} className="text-xs opacity-70 hover:opacity-100">
            Dismiss
          </button>
        </div>
      )}

      {/* Overview Stat Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-5">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
              Registered Accounts
            </span>
            <div className="p-2.5 rounded-xl bg-blue-500/10 text-blue-400">
              <Users className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-black text-white">{stats?.users_count ?? users.length}</p>
          <p className="text-xs text-slate-500 mt-1">Application users & operators</p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
              Face Biometric Profiles
            </span>
            <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-400">
              <UserCheck className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-black text-white">{stats?.faces_count ?? "..."}</p>
          <p className="text-xs text-slate-500 mt-1">Enrolled 512-D facial vectors</p>
        </div>

        {/* Unknown Alert Metric Card */}
        <div
          onClick={() => setActiveTab("alerts")}
          className="bg-slate-900 border border-rose-500/30 hover:border-rose-500/60 rounded-2xl p-6 shadow-xl cursor-pointer transition-all hover:bg-slate-900/80 group"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-rose-400 uppercase tracking-wider flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-rose-400 animate-pulse" />
              Unknown Person Alerts
            </span>
            <div className="p-2.5 rounded-xl bg-rose-500/10 text-rose-400 group-hover:scale-110 transition-transform">
              <UserX className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-black text-white">
            {alertStats?.total_unknown ?? stats?.unknown_alerts ?? "..."}
          </p>
          <p className="text-xs text-slate-400 mt-1 flex items-center justify-between">
            <span>
              Today:{" "}
              <strong className="text-rose-400">
                {alertStats?.today_unknown ?? stats?.today_unknown ?? 0}
              </strong>
            </span>
            <span className="text-amber-400 font-semibold">
              New: {alertStats?.new_alerts ?? stats?.new_unknown_alerts ?? 0}
            </span>
          </p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
              Spoof Attacks Blocked
            </span>
            <div className="p-2.5 rounded-xl bg-indigo-500/10 text-indigo-400">
              <ShieldAlert className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-black text-white">{stats?.spoof_alerts ?? 0}</p>
          <p className="text-xs text-slate-500 mt-1">Presentation attacks denied</p>
        </div>

        {/* Suspicious Activity KPI Card */}
        <div
          onClick={() => setActiveTab("suspicious")}
          className="bg-slate-900 border border-orange-500/30 hover:border-orange-500/60 rounded-2xl p-6 shadow-xl cursor-pointer transition-all hover:bg-slate-900/80 group"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-orange-400 uppercase tracking-wider flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-orange-400 animate-pulse" />
              Suspicious Activity
            </span>
            <div className="p-2.5 rounded-xl bg-orange-500/10 text-orange-400 group-hover:scale-110 transition-transform">
              <AlertOctagon className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-black text-white">
            {suspiciousStats?.total_alerts ?? stats?.suspicious_alerts ?? 0}
          </p>
          <p className="text-xs text-slate-400 mt-1 flex items-center justify-between">
            <span>
              Today:{" "}
              <strong className="text-orange-400">
                {suspiciousStats?.today_alerts ?? 0}
              </strong>
            </span>
            <span className="text-amber-400 font-semibold">
              New: {suspiciousStats?.new_alerts ?? stats?.new_suspicious_alerts ?? 0}
            </span>
          </p>
        </div>
      </div>

      {/* Admin Navigation Tabs */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl">
        <div className="flex items-center border-b border-slate-800 px-6 pt-4 gap-6 overflow-x-auto">
          <button
            onClick={() => setActiveTab("users")}
            className={`pb-4 text-sm font-bold border-b-2 transition-all flex items-center gap-2 whitespace-nowrap ${
              activeTab === "users"
                ? "border-blue-500 text-blue-400"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <Users className="w-4 h-4" />
            <span>User Accounts ({users.length})</span>
          </button>

          <button
            onClick={() => setActiveTab("alerts")}
            className={`pb-4 text-sm font-bold border-b-2 transition-all flex items-center gap-2 whitespace-nowrap ${
              activeTab === "alerts"
                ? "border-rose-500 text-rose-400"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <UserX className="w-4 h-4" />
            <span>Unknown Person Alert Center</span>
            {(alertStats?.new_alerts ?? 0) > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-400 text-xs font-black border border-rose-500/30 animate-pulse">
                {alertStats?.new_alerts} NEW
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab("suspicious")}
            className={`pb-4 text-sm font-bold border-b-2 transition-all flex items-center gap-2 whitespace-nowrap ${
              activeTab === "suspicious"
                ? "border-orange-500 text-orange-400"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <AlertOctagon className="w-4 h-4" />
            <span>Suspicious Activity Alert Center</span>
            {(suspiciousStats?.new_alerts ?? 0) > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-orange-500/20 text-orange-400 text-xs font-black border border-orange-500/30 animate-pulse">
                {suspiciousStats?.new_alerts} NEW
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab("analytics")}
            className={`pb-4 text-sm font-bold border-b-2 transition-all flex items-center gap-2 whitespace-nowrap ${
              activeTab === "analytics"
                ? "border-emerald-500 text-emerald-400"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <BarChart3 className="w-4 h-4" />
            <span>Surveillance Analytics</span>
          </button>

          <button
            onClick={() => setActiveTab("security")}
            className={`pb-4 text-sm font-bold border-b-2 transition-all flex items-center gap-2 whitespace-nowrap ${
              activeTab === "security"
                ? "border-blue-500 text-blue-400"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <Cpu className="w-4 h-4" />
            <span>AI Security & Architecture</span>
          </button>
        </div>

        {/* Tab 1: User Management */}
        {activeTab === "users" && (
          <div className="p-6">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-slate-300">
                <thead className="bg-slate-950/60 text-slate-400 text-xs uppercase font-bold tracking-wider">
                  <tr>
                    <th className="py-3 px-4 rounded-l-xl">User Profile</th>
                    <th className="py-3 px-4">Username</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Created At</th>
                    <th className="py-3 px-4">Last Login</th>
                    <th className="py-3 px-4 text-right rounded-r-xl">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {users.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500 italic">
                        No registered users found.
                      </td>
                    </tr>
                  )}
                  {users.map((u) => {
                    const isSelf = u.id === currentUser?.id;
                    const isAdmin = u.role === "admin";
                    return (
                      <tr key={u.id} className="hover:bg-slate-800/30 transition-colors">
                        <td className="py-4 px-4">
                          <div className="font-bold text-white">{u.full_name}</div>
                          <div className="text-xs text-slate-500">{u.email}</div>
                        </td>
                        <td className="py-4 px-4 font-mono text-xs text-slate-300">{u.username}</td>
                        <td className="py-4 px-4">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider ${
                              isAdmin
                                ? "bg-blue-500/20 text-blue-400 border border-blue-500/30"
                                : "bg-slate-800 text-slate-300 border border-slate-700"
                            }`}
                          >
                            {u.role}
                          </span>
                        </td>
                        <td className="py-4 px-4 text-xs text-slate-400">{u.created_at}</td>
                        <td className="py-4 px-4 text-xs text-slate-400">{u.last_login || "Never"}</td>
                        <td className="py-4 px-4 text-right">
                          {isSelf ? (
                            <span className="text-xs text-slate-500 italic">Current Admin</span>
                          ) : (
                            <button
                              onClick={() => handleDeleteUser(u.id, u.username)}
                              className="p-2 bg-red-500/10 hover:bg-red-500/20 text-red-400 rounded-lg transition-colors"
                              title="Delete Account"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 2: Unknown Person Alert Center */}
        {activeTab === "alerts" && (
          <div className="p-6 space-y-8">
            {/* Top Alert Center Sub-Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="p-4 bg-slate-950/60 rounded-xl border border-slate-800">
                <span className="text-xs text-slate-400 uppercase font-bold tracking-wider">
                  Total Unknown
                </span>
                <p className="text-2xl font-black text-white mt-1">
                  {alertStats?.total_unknown ?? "..."}
                </p>
                <span className="text-[11px] text-slate-500">Historical intruder logs</span>
              </div>

              <div className="p-4 bg-slate-950/60 rounded-xl border border-slate-800">
                <span className="text-xs text-rose-400 uppercase font-bold tracking-wider">
                  Today's Detections
                </span>
                <p className="text-2xl font-black text-rose-400 mt-1">
                  {alertStats?.today_unknown ?? 0}
                </p>
                <span className="text-[11px] text-slate-500">Past 24 hours</span>
              </div>

              <div className="p-4 bg-slate-950/60 rounded-xl border border-amber-500/30 bg-amber-500/5">
                <span className="text-xs text-amber-400 uppercase font-bold tracking-wider flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                  Unreviewed Alerts
                </span>
                <p className="text-2xl font-black text-amber-400 mt-1">
                  {alertStats?.new_alerts ?? 0}
                </p>
                <span className="text-[11px] text-slate-500">Awaiting review</span>
              </div>

              <div className="p-4 bg-slate-950/60 rounded-xl border border-emerald-500/30 bg-emerald-500/5">
                <span className="text-xs text-emerald-400 uppercase font-bold tracking-wider">
                  Resolved Incidents
                </span>
                <p className="text-2xl font-black text-emerald-400 mt-1">
                  {alertStats?.resolved_alerts ?? 0}
                </p>
                <span className="text-[11px] text-slate-500">Confirmed & resolved</span>
              </div>
            </div>

            {/* Recent Unknown-Person Snapshots Gallery */}
            <div>
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Camera className="w-4 h-4 text-rose-400" />
                  <span>Recent Unknown Person Captures</span>
                </h3>
                <span className="text-xs text-slate-400">Latest 6 detections</span>
              </div>

              {recentSnapshots.length === 0 ? (
                <div className="p-8 text-center text-slate-500 italic bg-slate-950/40 rounded-xl border border-slate-800">
                  No unknown person captures recorded yet.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-4">
                  {recentSnapshots.map((item) => {
                    const imgUrl = item.image_path
                      ? item.image_path.startsWith("http")
                        ? item.image_path
                        : `${BACKEND_URL}${item.image_path}`
                      : null;

                    const statusBadgeColors = {
                      New: "bg-amber-500/20 text-amber-400 border-amber-500/30",
                      Reviewed: "bg-blue-500/20 text-blue-400 border-blue-500/30",
                      Resolved: "bg-emerald-500/20 text-emerald-400 border-emerald-500/30",
                    };

                    return (
                      <div
                        key={item.id}
                        className="bg-slate-950/70 border border-slate-800 hover:border-slate-700 rounded-xl p-3 flex flex-col justify-between group transition-all"
                      >
                        <div className="relative aspect-square rounded-lg overflow-hidden mb-2 bg-slate-900 border border-slate-800 flex items-center justify-center">
                          {imgUrl ? (
                            <img
                              src={imgUrl}
                              alt={`Capture #${item.id}`}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform cursor-pointer"
                              onClick={() => setSelectedAlertForModal(item)}
                            />
                          ) : (
                            <UserX className="w-8 h-8 text-slate-600" />
                          )}
                          <span
                            className={`absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded text-[10px] font-black uppercase border ${
                              statusBadgeColors[item.review_status] || statusBadgeColors.New
                            }`}
                          >
                            {item.review_status}
                          </span>
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                            <span>#{item.id}</span>
                            <span className="text-red-400 font-bold">DENIED</span>
                          </div>
                          <p className="text-[11px] text-slate-300 truncate" title={item.timestamp}>
                            {item.timestamp.split(" ")[1] || item.timestamp}
                          </p>
                          <button
                            onClick={() => setSelectedAlertForModal(item)}
                            className="w-full mt-1 py-1 text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-300 rounded font-semibold transition-colors flex items-center justify-center gap-1"
                          >
                            <Eye className="w-3 h-3" /> Inspect
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Alert History Controls & Filter */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pt-4 border-t border-slate-800">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Filter className="w-3.5 h-3.5 text-blue-400" /> Status Filter:
                </span>
                <div className="flex bg-slate-950/80 rounded-xl p-1 border border-slate-800">
                  {["all", "New", "Reviewed", "Resolved"].map((statusOption) => (
                    <button
                      key={statusOption}
                      onClick={() => {
                        setSelectedStatusFilter(statusOption);
                        fetchAlertsData(statusOption);
                      }}
                      className={`px-3 py-1 text-xs font-bold rounded-lg transition-all capitalize ${
                        selectedStatusFilter.toLowerCase() === statusOption.toLowerCase()
                          ? "bg-blue-600 text-white shadow-md"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {statusOption}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button
                  onClick={() => setAutoRefreshEnabled(!autoRefreshEnabled)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-xl border transition-all flex items-center gap-1.5 ${
                    autoRefreshEnabled
                      ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
                      : "bg-slate-800 border-slate-700 text-slate-400"
                  }`}
                  title="Toggle 3.5s real-time live detection auto-refresh"
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      autoRefreshEnabled ? "bg-emerald-400 animate-pulse" : "bg-slate-500"
                    }`}
                  />
                  Live Feed: {autoRefreshEnabled ? "ON" : "PAUSED"}
                </button>

                <button
                  onClick={() => fetchAlertsData()}
                  disabled={isAlertsLoading}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl border border-slate-700 text-xs font-semibold transition-all flex items-center gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isAlertsLoading ? "animate-spin" : ""}`} />
                  Refresh
                </button>
              </div>
            </div>

            {/* Alert History Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-slate-300">
                <thead className="bg-slate-950/60 text-slate-400 text-xs uppercase font-bold tracking-wider">
                  <tr>
                    <th className="py-3 px-4 rounded-l-xl">Event ID</th>
                    <th className="py-3 px-4">Snapshot</th>
                    <th className="py-3 px-4">Date & Time</th>
                    <th className="py-3 px-4">Camera Source</th>
                    <th className="py-3 px-4">Access Verdict</th>
                    <th className="py-3 px-4">Review Status</th>
                    <th className="py-3 px-4 text-right rounded-r-xl">Status Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {filteredAlerts.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500 italic">
                        {isAlertsLoading
                          ? "Loading alert records..."
                          : "No unknown person alerts matching this filter."}
                      </td>
                    </tr>
                  )}
                  {filteredAlerts.map((item) => {
                    const imgUrl = item.image_path
                      ? item.image_path.startsWith("http")
                        ? item.image_path
                        : `${BACKEND_URL}${item.image_path}`
                      : null;

                    const statusColors = {
                      New: "bg-amber-500/20 text-amber-400 border-amber-500/30",
                      Reviewed: "bg-blue-500/20 text-blue-400 border-blue-500/30",
                      Resolved: "bg-emerald-500/20 text-emerald-400 border-emerald-500/30",
                    };

                    return (
                      <tr key={item.id} className="hover:bg-slate-800/30 transition-colors">
                        <td className="py-4 px-4 font-mono font-bold text-slate-300">
                          #{item.id}
                        </td>
                        <td className="py-4 px-4">
                          {imgUrl ? (
                            <img
                              src={imgUrl}
                              alt={`Alert #${item.id}`}
                              className="w-12 h-12 rounded-lg object-cover border border-slate-700 hover:scale-110 transition-transform cursor-pointer"
                              onClick={() => setSelectedAlertForModal(item)}
                              title="Click to view full snapshot"
                            />
                          ) : (
                            <div className="w-12 h-12 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-600">
                              <UserX className="w-5 h-5" />
                            </div>
                          )}
                        </td>
                        <td className="py-4 px-4 text-xs font-mono text-slate-300">
                          {item.timestamp}
                        </td>
                        <td className="py-4 px-4 font-medium text-white">{item.camera}</td>
                        <td className="py-4 px-4">
                          <span className="px-2.5 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-rose-500/20 text-rose-400 border border-rose-500/30">
                            {item.access}
                          </span>
                        </td>
                        <td className="py-4 px-4">
                          <span
                            className={`px-2.5 py-1 rounded-full text-xs font-black uppercase tracking-wider border ${
                              statusColors[item.review_status] || statusColors.New
                            }`}
                          >
                            {item.review_status}
                          </span>
                        </td>
                        <td className="py-4 px-4 text-right">
                          <div className="inline-flex rounded-lg bg-slate-950 p-1 border border-slate-800 gap-1">
                            <button
                              onClick={() => handleUpdateAlertStatus(item.id, "New")}
                              className={`px-2.5 py-1 rounded text-xs font-bold transition-all ${
                                item.review_status === "New"
                                  ? "bg-amber-600 text-white"
                                  : "text-slate-400 hover:text-white"
                              }`}
                              title="Mark as New"
                            >
                              New
                            </button>
                            <button
                              onClick={() => handleUpdateAlertStatus(item.id, "Reviewed")}
                              className={`px-2.5 py-1 rounded text-xs font-bold transition-all ${
                                item.review_status === "Reviewed"
                                  ? "bg-blue-600 text-white"
                                  : "text-slate-400 hover:text-white"
                              }`}
                              title="Mark as Reviewed"
                            >
                              Reviewed
                            </button>
                            <button
                              onClick={() => handleUpdateAlertStatus(item.id, "Resolved")}
                              className={`px-2.5 py-1 rounded text-xs font-bold transition-all ${
                                item.review_status === "Resolved"
                                  ? "bg-emerald-600 text-white"
                                  : "text-slate-400 hover:text-white"
                              }`}
                              title="Mark as Resolved"
                            >
                              Resolved
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Tab 3: Suspicious Activity Alert Center */}
        {activeTab === "suspicious" && (
          <SuspiciousActivityCenter
            alerts={suspiciousAlerts}
            stats={suspiciousStats}
            config={suspiciousConfig}
            isLoading={isSuspiciousLoading}
            categoryFilter={suspiciousCategoryFilter}
            statusFilter={suspiciousStatusFilter}
            startDate={suspiciousStartDate}
            endDate={suspiciousEndDate}
            selectedAlert={selectedSuspiciousModal}
            autoRefreshEnabled={autoRefreshEnabled}
            onToggleAutoRefresh={() => setAutoRefreshEnabled(!autoRefreshEnabled)}
            onCategoryChange={(cat) => {
              setSuspiciousCategoryFilter(cat);
              fetchSuspiciousData(cat, suspiciousStatusFilter, suspiciousStartDate, suspiciousEndDate);
            }}
            onStatusChange={(st) => {
              setSuspiciousStatusFilter(st);
              fetchSuspiciousData(suspiciousCategoryFilter, st, suspiciousStartDate, suspiciousEndDate);
            }}
            onDateRangeChange={(start, end) => {
              setSuspiciousStartDate(start);
              setSuspiciousEndDate(end);
              fetchSuspiciousData(suspiciousCategoryFilter, suspiciousStatusFilter, start, end);
            }}
            onRefresh={() => fetchSuspiciousData()}
            onSelectAlert={setSelectedSuspiciousModal}
            onUpdateStatus={handleUpdateSuspiciousStatus}
          />
        )}

        {/* Tab 4: Surveillance Analytics */}
        {activeTab === "analytics" && <SurveillanceAnalytics />}

        {/* Tab 5: Security & Architecture Telemetry */}
        {activeTab === "security" && (
          <div className="p-8 space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="p-6 bg-slate-950/60 rounded-xl border border-slate-800">
                <h4 className="text-base font-bold text-white mb-4 flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-emerald-400" />
                  Anti-Spoofing & Liveness Pipeline
                </h4>
                <div className="space-y-3 text-sm">
                  <div className="flex justify-between py-2 border-b border-slate-800/80">
                    <span className="text-slate-400">Liveness Engine:</span>
                    <strong className="text-emerald-400 font-mono">
                      {stats?.system_status?.anti_spoofing_model || "MiniFASNetV2 + Optical-Spectral"}
                    </strong>
                  </div>
                  <div className="flex justify-between py-2 border-b border-slate-800/80">
                    <span className="text-slate-400">Context Crop Scale:</span>
                    <strong className="text-white font-mono">2.7x (Bezel & Reflection Guard)</strong>
                  </div>
                  <div className="flex justify-between py-2 border-b border-slate-800/80">
                    <span className="text-slate-400">Verification Algorithms:</span>
                    <span className="text-slate-300 text-xs">2D FFT Moire, 3D Curvature, Texture Variance</span>
                  </div>
                  <div className="flex justify-between py-2">
                    <span className="text-slate-400">Status:</span>
                    <span className="inline-flex items-center gap-1.5 text-xs text-emerald-400 font-bold">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" /> Subsystem Active
                    </span>
                  </div>
                </div>
              </div>

              <div className="p-6 bg-slate-950/60 rounded-xl border border-slate-800">
                <h4 className="text-base font-bold text-white mb-4 flex items-center gap-2">
                  <Cpu className="w-5 h-5 text-blue-400" />
                  Biometric Recognition & Vector DB
                </h4>
                <div className="space-y-3 text-sm">
                  <div className="flex justify-between py-2 border-b border-slate-800/80">
                    <span className="text-slate-400">Recognition Model:</span>
                    <strong className="text-blue-400 font-mono">FaceNet InceptionResnetV1 (VGGFace2)</strong>
                  </div>
                  <div className="flex justify-between py-2 border-b border-slate-800/80">
                    <span className="text-slate-400">Embedding Dimensions:</span>
                    <strong className="text-white font-mono">512-dim (L2 Normalized)</strong>
                  </div>
                  <div className="flex justify-between py-2 border-b border-slate-800/80">
                    <span className="text-slate-400">Similarity Threshold:</span>
                    <strong className="text-white font-mono">
                      {stats?.similarity_threshold ?? 0.5} (Cosine Distance)
                    </strong>
                  </div>
                  <div className="flex justify-between py-2">
                    <span className="text-slate-400">Vector Store:</span>
                    <span className="text-emerald-400 font-semibold font-mono">
                      SQLite + NumPy Vector Engine
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Quick Links */}
            <div className="p-6 bg-slate-950/40 rounded-xl border border-slate-800 flex flex-wrap gap-4 items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-white">Live Operations Shortcuts</h4>
                <p className="text-xs text-slate-400">Jump directly to operator surveillance streams</p>
              </div>
              <div className="flex gap-3">
                <Link
                  href="/surveillance"
                  className="py-2.5 px-4 bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 border border-emerald-500/30 rounded-xl text-xs font-bold transition-all flex items-center gap-2"
                >
                  <Camera className="w-4 h-4" /> Live Surveillance Feed
                </Link>
                <Link
                  href="/register"
                  className="py-2.5 px-4 bg-blue-600/20 hover:bg-blue-600/30 text-blue-400 border border-blue-500/30 rounded-xl text-xs font-bold transition-all flex items-center gap-2"
                >
                  <UserCheck className="w-4 h-4" /> Register Faces
                </Link>
                <Link
                  href="/logs"
                  className="py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 rounded-xl text-xs font-bold transition-all flex items-center gap-2"
                >
                  <List className="w-4 h-4" /> System Audit Logs
                </Link>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Snapshot Inspection Modal */}
      {selectedAlertForModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl">
            <div className="p-4 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertOctagon className="w-5 h-5 text-rose-400" />
                <h3 className="font-bold text-white">
                  Unknown Person Capture #{selectedAlertForModal.id}
                </h3>
              </div>
              <button
                onClick={() => setSelectedAlertForModal(null)}
                className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="w-full h-64 bg-black rounded-xl overflow-hidden border border-slate-800 flex items-center justify-center">
                {selectedAlertForModal.image_path ? (
                  <img
                    src={
                      selectedAlertForModal.image_path.startsWith("http")
                        ? selectedAlertForModal.image_path
                        : `${BACKEND_URL}${selectedAlertForModal.image_path}`
                    }
                    alt={`Alert #${selectedAlertForModal.id}`}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="text-slate-600 flex flex-col items-center gap-2">
                    <UserX className="w-12 h-12" />
                    <span className="text-xs">No image available</span>
                  </div>
                )}
              </div>

              <div className="space-y-2 text-sm">
                <div className="flex justify-between py-1.5 border-b border-slate-800">
                  <span className="text-slate-400">Timestamp:</span>
                  <span className="font-mono text-white">{selectedAlertForModal.timestamp}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-800">
                  <span className="text-slate-400">Camera Source:</span>
                  <span className="text-white">{selectedAlertForModal.camera}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-800">
                  <span className="text-slate-400">Access Verdict:</span>
                  <span className="text-rose-400 font-bold uppercase">{selectedAlertForModal.access}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-800">
                  <span className="text-slate-400">Review Status:</span>
                  <span className="text-amber-400 font-bold uppercase">
                    {selectedAlertForModal.review_status}
                  </span>
                </div>
                <div className="py-1.5">
                  <span className="text-slate-400 block mb-1">Details:</span>
                  <span className="text-xs text-slate-300 font-mono bg-slate-950 p-2 rounded block break-words border border-slate-800">
                    {selectedAlertForModal.identity}
                  </span>
                </div>
              </div>

              {/* Status Update Quick Bar */}
              <div className="pt-2">
                <span className="text-xs font-bold text-slate-400 block mb-2">Change Review Status:</span>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    onClick={() => handleUpdateAlertStatus(selectedAlertForModal.id, "New")}
                    className={`py-2 rounded-xl text-xs font-bold transition-all border ${
                      selectedAlertForModal.review_status === "New"
                        ? "bg-amber-600 text-white border-amber-500"
                        : "bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700"
                    }`}
                  >
                    Mark as New
                  </button>
                  <button
                    onClick={() => handleUpdateAlertStatus(selectedAlertForModal.id, "Reviewed")}
                    className={`py-2 rounded-xl text-xs font-bold transition-all border ${
                      selectedAlertForModal.review_status === "Reviewed"
                        ? "bg-blue-600 text-white border-blue-500"
                        : "bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700"
                    }`}
                  >
                    Mark Reviewed
                  </button>
                  <button
                    onClick={() => handleUpdateAlertStatus(selectedAlertForModal.id, "Resolved")}
                    className={`py-2 rounded-xl text-xs font-bold transition-all border ${
                      selectedAlertForModal.review_status === "Resolved"
                        ? "bg-emerald-600 text-white border-emerald-500"
                        : "bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700"
                    }`}
                  >
                    Mark Resolved
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}