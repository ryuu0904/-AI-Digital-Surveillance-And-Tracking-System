"use client";

import React from "react";
import { BACKEND_URL } from "@/config";
import {
  ShieldAlert,
  AlertTriangle,
  AlertOctagon,
  RefreshCw,
  Filter,
  Eye,
  Clock,
  Calendar,
  Camera,
  X,
  Activity,
} from "lucide-react";

export interface RelatedSurveillanceEvent {
  id: number;
  timestamp: string;
  event_type: string;
  identity: string;
  camera: string;
  confidence: number | null;
  image_path: string | null;
}

export interface SuspiciousActivityAlert {
  id: number;
  alert_type: string;
  severity: "Critical" | "High" | "Medium" | string;
  description: string;
  attempt_count: number;
  first_event_id: number | null;
  last_event_id: number | null;
  created_at: string;
  review_status: "New" | "Reviewed" | "Resolved";
  snapshot_path: string | null;
  camera?: string;
  related_events?: RelatedSurveillanceEvent[];
}

export interface SuspiciousActivityStats {
  total_alerts: number;
  new_alerts: number;
  reviewed_alerts: number;
  resolved_alerts: number;
  today_alerts: number;
  max_alert_id: number;
  by_category: Record<string, number>;
  latest_alert: SuspiciousActivityAlert | null;
}

export interface SuspiciousActivityConfig {
  spoof_threshold: number;
  unknown_threshold: number;
  failed_access_threshold: number;
  time_window_seconds: number;
  time_window_minutes: number;
}

interface Props {
  alerts: SuspiciousActivityAlert[];
  stats: SuspiciousActivityStats | null;
  config: SuspiciousActivityConfig | null;
  isLoading: boolean;
  categoryFilter: string;
  statusFilter: string;
  startDate: string;
  endDate: string;
  selectedAlert: SuspiciousActivityAlert | null;
  autoRefreshEnabled: boolean;
  onToggleAutoRefresh: () => void;
  onCategoryChange: (cat: string) => void;
  onStatusChange: (status: string) => void;
  onDateRangeChange: (start: string, end: string) => void;
  onRefresh: () => void;
  onSelectAlert: (alert: SuspiciousActivityAlert | null) => void;
  onUpdateStatus: (alertId: number, status: "New" | "Reviewed" | "Resolved") => void;
}

const CATEGORIES = [
  "all",
  "Repeated Spoof Attempts",
  "Repeated Unknown Person Detection",
  "Multiple Failed Access Attempts",
];

function getSeverityBadge(severity: string) {
  if (severity === "Critical") {
    return "bg-red-500/20 text-red-400 border-red-500/40";
  }
  if (severity === "High") {
    return "bg-orange-500/20 text-orange-400 border-orange-500/40";
  }
  return "bg-amber-500/20 text-amber-400 border-amber-500/30";
}

function getCategoryBadge(alertType: string) {
  if (alertType === "Repeated Spoof Attempts") {
    return "bg-red-500/15 text-red-300 border-red-500/30";
  }
  if (alertType === "Repeated Unknown Person Detection") {
    return "bg-rose-500/15 text-rose-300 border-rose-500/30";
  }
  return "bg-amber-500/15 text-amber-300 border-amber-500/30";
}

function getReviewStatusBadge(status: string) {
  if (status === "Resolved") {
    return "bg-emerald-500/20 text-emerald-400 border-emerald-500/30";
  }
  if (status === "Reviewed") {
    return "bg-blue-500/20 text-blue-400 border-blue-500/30";
  }
  return "bg-amber-500/20 text-amber-400 border-amber-500/30";
}

function formatReadableTimestamp(ts: string) {
  if (!ts) return "—";
  const parsed = new Date(ts.replace(" ", "T"));
  if (isNaN(parsed.getTime())) return ts;
  return parsed.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function resolveSnapshotUrl(path: string | null) {
  if (!path) return null;
  return path.startsWith("http") ? path : `${BACKEND_URL}${path}`;
}

export default function SuspiciousActivityCenter({
  alerts,
  stats,
  config,
  isLoading,
  categoryFilter,
  statusFilter,
  startDate,
  endDate,
  selectedAlert,
  autoRefreshEnabled,
  onToggleAutoRefresh,
  onCategoryChange,
  onStatusChange,
  onDateRangeChange,
  onRefresh,
  onSelectAlert,
  onUpdateStatus,
}: Props) {
  const latest = stats?.latest_alert;

  return (
    <div className="p-6 space-y-6">
      {/* Summary KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="p-4 bg-slate-950/60 rounded-xl border border-slate-800">
          <span className="text-xs text-slate-400 uppercase font-bold tracking-wider">
            Total Suspicious Alerts
          </span>
          <p className="text-2xl font-black text-white mt-1">
            {stats?.total_alerts ?? 0}
          </p>
          <span className="text-[11px] text-slate-500">Rule-triggered incidents</span>
        </div>

        <div className="p-4 bg-amber-500/5 rounded-xl border border-amber-500/30">
          <span className="text-xs text-amber-400 uppercase font-bold tracking-wider flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
            New Alerts
          </span>
          <p className="text-2xl font-black text-amber-400 mt-1">
            {stats?.new_alerts ?? 0}
          </p>
          <span className="text-[11px] text-slate-500">Requires triage</span>
        </div>

        <div className="p-4 bg-blue-500/5 rounded-xl border border-blue-500/30">
          <span className="text-xs text-blue-400 uppercase font-bold tracking-wider">
            Reviewed Alerts
          </span>
          <p className="text-2xl font-black text-blue-400 mt-1">
            {stats?.reviewed_alerts ?? 0}
          </p>
          <span className="text-[11px] text-slate-500">Under investigation</span>
        </div>

        <div className="p-4 bg-emerald-500/5 rounded-xl border border-emerald-500/30">
          <span className="text-xs text-emerald-400 uppercase font-bold tracking-wider">
            Resolved Alerts
          </span>
          <p className="text-2xl font-black text-emerald-400 mt-1">
            {stats?.resolved_alerts ?? 0}
          </p>
          <span className="text-[11px] text-slate-500">Closed incidents</span>
        </div>
      </div>

      {/* Latest Suspicious Activity & Active Rules Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 p-4 bg-slate-950/70 rounded-xl border border-orange-500/30 flex items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-orange-500/15 text-orange-400 border border-orange-500/30 shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <span className="text-[11px] font-black uppercase tracking-wider text-orange-400">
                Latest Suspicious Activity
              </span>
              {latest ? (
                <>
                  <h4 className="text-sm font-bold text-white truncate mt-0.5">
                    {latest.alert_type} ({latest.attempt_count} attempts)
                  </h4>
                  <p className="text-xs text-slate-400 truncate mt-0.5">{latest.description}</p>
                  <p className="text-[11px] font-mono text-slate-500 mt-1">
                    {formatReadableTimestamp(latest.created_at)} • Status:{" "}
                    <span className="text-slate-300 font-semibold">{latest.review_status}</span>
                  </p>
                </>
              ) : (
                <p className="text-xs text-slate-400 mt-1">
                  No suspicious activity patterns triggered yet. Monitoring active surveillance streams.
                </p>
              )}
            </div>
          </div>

          {latest && (
            <button
              onClick={() => {
                const fullMatch = alerts.find((a) => a.id === latest.id) || latest;
                onSelectAlert(fullMatch);
              }}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-semibold border border-slate-700 shrink-0 flex items-center gap-1.5 transition-all"
            >
              <Eye className="w-3.5 h-3.5" /> Inspect
            </button>
          )}
        </div>

        <div className="p-4 bg-slate-950/60 rounded-xl border border-slate-800 text-xs space-y-1.5">
          <div className="font-bold text-slate-300 uppercase tracking-wider text-[11px] flex items-center gap-1.5 mb-2">
            <Activity className="w-3.5 h-3.5 text-blue-400" />
            Active Rule Thresholds ({config?.time_window_minutes ?? 5} min window)
          </div>
          <div className="flex justify-between text-slate-400">
            <span>Consecutive Spoofs:</span>
            <strong className="text-red-400 font-mono">{config?.spoof_threshold ?? 3} attempts</strong>
          </div>
          <div className="flex justify-between text-slate-400">
            <span>Unknown Detections:</span>
            <strong className="text-rose-400 font-mono">{config?.unknown_threshold ?? 5} events</strong>
          </div>
          <div className="flex justify-between text-slate-400">
            <span>Consecutive Failed Access:</span>
            <strong className="text-amber-400 font-mono">{config?.failed_access_threshold ?? 5} attempts</strong>
          </div>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="flex flex-col xl:flex-row items-start xl:items-center justify-between gap-4 pt-2 border-t border-slate-800">
        <div className="flex flex-wrap items-center gap-3">
          {/* Category Filter */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1">
              <Filter className="w-3.5 h-3.5 text-orange-400" /> Category:
            </span>
            <select
              value={categoryFilter}
              onChange={(e) => onCategoryChange(e.target.value)}
              className="bg-slate-950 border border-slate-800 text-slate-200 text-xs font-semibold rounded-xl px-3 py-1.5 focus:outline-none focus:border-blue-500"
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === "all" ? "All Categories" : cat}
                </option>
              ))}
            </select>
          </div>

          {/* Status Filter */}
          <div className="flex bg-slate-950/80 rounded-xl p-1 border border-slate-800">
            {["all", "New", "Reviewed", "Resolved"].map((st) => (
              <button
                key={st}
                onClick={() => onStatusChange(st)}
                className={`px-3 py-1 text-xs font-bold rounded-lg transition-all capitalize ${
                  statusFilter.toLowerCase() === st.toLowerCase()
                    ? "bg-blue-600 text-white shadow-md"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          {/* Date Range Filter */}
          <div className="flex items-center gap-2 bg-slate-950/80 rounded-xl px-3 py-1 border border-slate-800">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <input
              type="date"
              value={startDate}
              onChange={(e) => onDateRangeChange(e.target.value, endDate)}
              className="bg-transparent text-xs text-slate-300 focus:outline-none"
              title="Start Date"
            />
            <span className="text-xs text-slate-600">to</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => onDateRangeChange(startDate, e.target.value)}
              className="bg-transparent text-xs text-slate-300 focus:outline-none"
              title="End Date"
            />
            {(startDate || endDate) && (
              <button
                onClick={() => onDateRangeChange("", "")}
                className="text-slate-500 hover:text-white text-xs px-1"
                title="Clear Dates"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={onToggleAutoRefresh}
            className={`px-3 py-1.5 text-xs font-semibold rounded-xl border transition-all flex items-center gap-1.5 ${
              autoRefreshEnabled
                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
                : "bg-slate-800 border-slate-700 text-slate-400"
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                autoRefreshEnabled ? "bg-emerald-400 animate-pulse" : "bg-slate-500"
              }`}
            />
            Polling: {autoRefreshEnabled ? "ON" : "PAUSED"}
          </button>

          <button
            onClick={onRefresh}
            disabled={isLoading}
            className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl border border-slate-700 text-xs font-semibold transition-all flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Suspicious Activity History Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm text-slate-300">
          <thead className="bg-slate-950/60 text-slate-400 text-xs uppercase font-bold tracking-wider">
            <tr>
              <th className="py-3 px-4 rounded-l-xl">Alert ID</th>
              <th className="py-3 px-4">Snapshot</th>
              <th className="py-3 px-4">Alert Category & Severity</th>
              <th className="py-3 px-4">Attempts</th>
              <th className="py-3 px-4">Timestamp</th>
              <th className="py-3 px-4">Related Events</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right rounded-r-xl">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {alerts.length === 0 && (
              <tr>
                <td colSpan={8} className="py-10 text-center text-slate-500 italic">
                  {isLoading
                    ? "Loading suspicious activity alerts..."
                    : "No suspicious activity alerts matching the selected filters."}
                </td>
              </tr>
            )}
            {alerts.map((item) => {
              const snapUrl = resolveSnapshotUrl(item.snapshot_path);
              return (
                <tr
                  key={item.id}
                  onClick={() => onSelectAlert(item)}
                  className="hover:bg-slate-800/35 transition-colors cursor-pointer"
                >
                  <td className="py-4 px-4 font-mono font-bold text-slate-200">#{item.id}</td>
                  <td className="py-4 px-4" onClick={(e) => e.stopPropagation()}>
                    {snapUrl ? (
                      <img
                        src={snapUrl}
                        alt={`Suspicious #${item.id}`}
                        onClick={() => onSelectAlert(item)}
                        className="w-12 h-12 rounded-lg object-cover border border-orange-500/40 hover:scale-110 transition-transform cursor-pointer"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-600">
                        <ShieldAlert className="w-5 h-5" />
                      </div>
                    )}
                  </td>
                  <td className="py-4 px-4">
                    <div className="flex flex-col gap-1 items-start">
                      <span
                        className={`px-2.5 py-0.5 rounded-lg text-xs font-bold border ${getCategoryBadge(
                          item.alert_type
                        )}`}
                      >
                        {item.alert_type}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider border ${getSeverityBadge(
                          item.severity
                        )}`}
                      >
                        {item.severity} Severity
                      </span>
                    </div>
                  </td>
                  <td className="py-4 px-4">
                    <span className="font-mono font-black text-white bg-slate-800 px-2.5 py-1 rounded-lg border border-slate-700 text-xs">
                      {item.attempt_count}x
                    </span>
                  </td>
                  <td className="py-4 px-4 text-xs font-mono text-slate-300">
                    <div className="flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-slate-500" />
                      <span>{formatReadableTimestamp(item.created_at)}</span>
                    </div>
                  </td>
                  <td className="py-4 px-4 text-xs text-slate-400">
                    <div className="font-mono text-slate-300">
                      Events #{item.first_event_id ?? "—"} – #{item.last_event_id ?? "—"}
                    </div>
                    <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                      <Camera className="w-3 h-3" /> {item.camera || "Main Camera"}
                    </div>
                  </td>
                  <td className="py-4 px-4">
                    <span
                      className={`px-2.5 py-1 rounded-full text-xs font-black uppercase tracking-wider border ${getReviewStatusBadge(
                        item.review_status
                      )}`}
                    >
                      {item.review_status}
                    </span>
                  </td>
                  <td className="py-4 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                    <div className="inline-flex rounded-lg bg-slate-950 p-1 border border-slate-800 gap-1">
                      {(["New", "Reviewed", "Resolved"] as const).map((st) => (
                        <button
                          key={st}
                          onClick={() => onUpdateStatus(item.id, st)}
                          className={`px-2.5 py-1 rounded text-xs font-bold transition-all ${
                            item.review_status === st
                              ? st === "New"
                                ? "bg-amber-600 text-white"
                                : st === "Reviewed"
                                ? "bg-blue-600 text-white"
                                : "bg-emerald-600 text-white"
                              : "text-slate-400 hover:text-white"
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Detailed Alert Inspection Modal */}
      {selectedAlert && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="p-5 border-b border-slate-800 flex items-center justify-between sticky top-0 bg-slate-900 z-10">
              <div className="flex items-center gap-2.5">
                <AlertOctagon className="w-5 h-5 text-orange-400" />
                <div>
                  <h3 className="font-bold text-white text-base">
                    Suspicious Activity #{selectedAlert.id}
                  </h3>
                  <p className="text-xs text-slate-400">{selectedAlert.alert_type}</p>
                </div>
              </div>
              <button
                onClick={() => onSelectAlert(null)}
                className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              {resolveSnapshotUrl(selectedAlert.snapshot_path) && (
                <div className="w-full h-56 bg-black rounded-xl overflow-hidden border border-slate-800 flex items-center justify-center">
                  <img
                    src={resolveSnapshotUrl(selectedAlert.snapshot_path)!}
                    alt={`Suspicious Activity #${selectedAlert.id}`}
                    className="w-full h-full object-contain"
                  />
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 bg-slate-950 rounded-xl border border-slate-800">
                  <span className="text-slate-500 block">Severity</span>
                  <span
                    className={`mt-1 inline-block px-2 py-0.5 rounded font-black uppercase border ${getSeverityBadge(
                      selectedAlert.severity
                    )}`}
                  >
                    {selectedAlert.severity}
                  </span>
                </div>
                <div className="p-3 bg-slate-950 rounded-xl border border-slate-800">
                  <span className="text-slate-500 block">Trigger Attempts</span>
                  <strong className="text-white text-sm font-mono mt-1 block">
                    {selectedAlert.attempt_count} attempts
                  </strong>
                </div>
                <div className="p-3 bg-slate-950 rounded-xl border border-slate-800">
                  <span className="text-slate-500 block">Review Status</span>
                  <strong className="text-amber-400 text-sm uppercase mt-1 block">
                    {selectedAlert.review_status}
                  </strong>
                </div>
                <div className="p-3 bg-slate-950 rounded-xl border border-slate-800">
                  <span className="text-slate-500 block">Timestamp</span>
                  <strong className="text-slate-200 font-mono mt-1 block">
                    {formatReadableTimestamp(selectedAlert.created_at)}
                  </strong>
                </div>
              </div>

              <div className="p-4 bg-slate-950 rounded-xl border border-slate-800">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-1">
                  Rule Summary
                </span>
                <p className="text-sm text-slate-200">{selectedAlert.description}</p>
              </div>

              {/* Related Surveillance Events */}
              <div>
                <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">
                  Related Surveillance Events ({selectedAlert.related_events?.length ?? 0})
                </h4>
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {(selectedAlert.related_events || []).length === 0 ? (
                    <p className="text-xs text-slate-500 italic">
                      Event IDs #{selectedAlert.first_event_id} – #{selectedAlert.last_event_id}
                    </p>
                  ) : (
                    selectedAlert.related_events!.map((ev) => (
                      <div
                        key={ev.id}
                        className="p-3 bg-slate-950/80 border border-slate-800 rounded-xl flex items-start justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-slate-300">#{ev.id}</span>
                            <span
                              className={`px-2 py-0.5 rounded font-black text-[10px] uppercase ${
                                ev.event_type === "SPOOF"
                                  ? "bg-red-500/20 text-red-400"
                                  : "bg-rose-500/20 text-rose-400"
                              }`}
                            >
                              {ev.event_type}
                            </span>
                            <span className="text-slate-500">{ev.camera}</span>
                          </div>
                          <p className="text-slate-400 font-mono mt-1 break-words">{ev.identity}</p>
                        </div>
                        <span className="text-[11px] font-mono text-slate-500 shrink-0">
                          {ev.timestamp}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Status Actions */}
              <div className="pt-2 border-t border-slate-800">
                <span className="text-xs font-bold text-slate-400 block mb-2">
                  Update Review Status:
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(["New", "Reviewed", "Resolved"] as const).map((st) => (
                    <button
                      key={st}
                      onClick={() => onUpdateStatus(selectedAlert.id, st)}
                      className={`py-2 rounded-xl text-xs font-bold transition-all border ${
                        selectedAlert.review_status === st
                          ? st === "New"
                            ? "bg-amber-600 text-white border-amber-500"
                            : st === "Reviewed"
                            ? "bg-blue-600 text-white border-blue-500"
                            : "bg-emerald-600 text-white border-emerald-500"
                          : "bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700"
                      }`}
                    >
                      Mark {st}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
