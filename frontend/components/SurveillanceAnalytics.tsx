"use client";

import React, { useEffect, useState, useCallback } from "react";
import { BACKEND_URL } from "@/config";
import { authFetch } from "@/utils/auth";
import {
  BarChart3,
  Calendar,
  CheckCircle2,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserX,
  XCircle,
  RefreshCw,
  X,
} from "lucide-react";

interface AnalyticsSummary {
  total_recognitions: number;
  total_unknown: number;
  total_spoofs: number;
  access_granted: number;
  access_denied: number;
  total_events: number;
  grant_rate: number;
  deny_rate: number;
}

interface DailyBucket {
  date: string;
  recognitions: number;
  unknown: number;
  spoofs: number;
  total: number;
}

interface WeeklyBucket {
  week: string;
  week_start: string;
  week_end: string;
  recognitions: number;
  unknown: number;
  spoofs: number;
  total: number;
}

interface AccessStats {
  access_granted: number;
  access_denied: number;
  total: number;
  granted_percentage: number;
  denied_percentage: number;
  breakdown: {
    known_granted: number;
    unknown_denied: number;
    spoof_denied: number;
  };
}

type DatePreset = "7d" | "30d" | "all" | "custom";

export default function SurveillanceAnalytics() {
  const [rangePreset, setRangePreset] = useState<DatePreset>("all");
  const [startDate, setStartDate] = useState<string>("");
  const [endDate, setEndDate] = useState<string>("");
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [daily, setDaily] = useState<DailyBucket[]>([]);
  const [weekly, setWeekly] = useState<WeeklyBucket[]>([]);
  const [access, setAccess] = useState<AccessStats | null>(null);

  const [hoveredDay, setHoveredDay] = useState<DailyBucket | null>(null);
  const [hoveredWeek, setHoveredWeek] = useState<WeeklyBucket | null>(null);

  const fetchAnalytics = useCallback(
    async (presetOverride?: DatePreset, startOverride?: string, endOverride?: string) => {
      const preset = presetOverride ?? rangePreset;
      const sDate = startOverride !== undefined ? startOverride : startDate;
      const eDate = endOverride !== undefined ? endOverride : endDate;

      setIsLoading(true);
      setErrorMsg(null);

      try {
        const params = new URLSearchParams({ range: preset });
        if (preset === "custom") {
          if (sDate) params.set("start_date", sDate);
          if (eDate) params.set("end_date", eDate);
        }
        const qs = params.toString();

        const [sumRes, dayRes, weekRes, accRes] = await Promise.all([
          authFetch(`${BACKEND_URL}/api/admin/analytics/summary?${qs}`),
          authFetch(`${BACKEND_URL}/api/admin/analytics/daily?${qs}`),
          authFetch(`${BACKEND_URL}/api/admin/analytics/weekly?${qs}`),
          authFetch(`${BACKEND_URL}/api/admin/analytics/access?${qs}`),
        ]);

        if (!sumRes.ok || !dayRes.ok || !weekRes.ok || !accRes.ok) {
          setErrorMsg("Unable to load analytics metrics from backend.");
          return;
        }

        const [sumJson, dayJson, weekJson, accJson] = await Promise.all([
          sumRes.json(),
          dayRes.json(),
          weekRes.json(),
          accRes.json(),
        ]);

        setSummary(sumJson.summary || null);
        setDaily(dayJson.daily || []);
        setWeekly(weekJson.weekly || []);
        setAccess(accJson.access || null);
      } catch (err) {
        console.error("Analytics fetch error:", err);
        setErrorMsg("Network error loading surveillance analytics.");
      } finally {
        setIsLoading(false);
      }
    },
    [rangePreset, startDate, endDate]
  );

  useEffect(() => {
    fetchAnalytics();
  }, []);

  const handlePresetChange = (preset: DatePreset) => {
    setRangePreset(preset);
    if (preset !== "custom") {
      fetchAnalytics(preset, "", "");
    } else {
      fetchAnalytics("custom", startDate, endDate);
    }
  };

  const handleCustomDateChange = (nextStart: string, nextEnd: string) => {
    setStartDate(nextStart);
    setEndDate(nextEnd);
    setRangePreset("custom");
    fetchAnalytics("custom", nextStart, nextEnd);
  };

  const maxDailyVal = Math.max(
    1,
    ...daily.map((d) => Math.max(d.recognitions, d.unknown, d.spoofs))
  );
  const maxWeeklyVal = Math.max(
    1,
    ...weekly.map((w) => Math.max(w.recognitions, w.unknown, w.spoofs))
  );

  // Donut geometry
  const donutRadius = 62;
  const donutCirc = 2 * Math.PI * donutRadius;
  const grantedPct = access?.granted_percentage ?? 0;
  const deniedPct = access?.denied_percentage ?? 0;
  const grantedArc = (grantedPct / 100) * donutCirc;
  const deniedArc = (deniedPct / 100) * donutCirc;

  return (
    <div className="p-6 space-y-8">
      {/* Header & Date Range Filters */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 pb-4 border-b border-slate-800">
        <div>
          <h3 className="text-lg font-bold text-white flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-blue-400" />
            <span>Surveillance Analytics & Activity Trends</span>
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Live metrics computed directly from SQLite surveillance audit logs
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Preset Date Filters */}
          <div className="flex bg-slate-950/80 rounded-xl p-1 border border-slate-800">
            {(
              [
                { id: "7d", label: "Last 7 Days" },
                { id: "30d", label: "Last 30 Days" },
                { id: "all", label: "All Time" },
                { id: "custom", label: "Custom" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                onClick={() => handlePresetChange(opt.id)}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${
                  rangePreset === opt.id
                    ? "bg-blue-600 text-white shadow-md"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Custom Date Range Pickers */}
          <div className="flex items-center gap-2 bg-slate-950/80 rounded-xl px-3 py-1.5 border border-slate-800">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <input
              type="date"
              value={startDate}
              onChange={(e) => handleCustomDateChange(e.target.value, endDate)}
              className="bg-transparent text-xs text-slate-300 focus:outline-none"
              title="Start Date"
            />
            <span className="text-xs text-slate-600">to</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => handleCustomDateChange(startDate, e.target.value)}
              className="bg-transparent text-xs text-slate-300 focus:outline-none"
              title="End Date"
            />
            {(startDate || endDate) && (
              <button
                onClick={() => {
                  setStartDate("");
                  setEndDate("");
                  handlePresetChange("all");
                }}
                className="text-slate-500 hover:text-white"
                title="Clear Custom Dates"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            onClick={() => fetchAnalytics()}
            disabled={isLoading}
            className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl border border-slate-700 text-xs font-semibold transition-all flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-sm">
          {errorMsg}
        </div>
      )}

      {/* 5 Summary Statistics Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="p-4 bg-slate-950/60 rounded-xl border border-emerald-500/30">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] text-emerald-400 uppercase font-bold tracking-wider">
              Successful Recognitions
            </span>
            <UserCheck className="w-4 h-4 text-emerald-400" />
          </div>
          <p className="text-2xl font-black text-white">
            {summary?.total_recognitions?.toLocaleString() ?? "0"}
          </p>
          <span className="text-[11px] text-slate-500">Verified registered identities</span>
        </div>

        <div className="p-4 bg-slate-950/60 rounded-xl border border-rose-500/30">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] text-rose-400 uppercase font-bold tracking-wider">
              Unknown Detections
            </span>
            <UserX className="w-4 h-4 text-rose-400" />
          </div>
          <p className="text-2xl font-black text-white">
            {summary?.total_unknown?.toLocaleString() ?? "0"}
          </p>
          <span className="text-[11px] text-slate-500">Unrecognized or liveness-gated</span>
        </div>

        <div className="p-4 bg-slate-950/60 rounded-xl border border-indigo-500/30">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] text-indigo-400 uppercase font-bold tracking-wider">
              Spoof Attempts
            </span>
            <ShieldAlert className="w-4 h-4 text-indigo-400" />
          </div>
          <p className="text-2xl font-black text-white">
            {summary?.total_spoofs?.toLocaleString() ?? "0"}
          </p>
          <span className="text-[11px] text-slate-500">MiniFASNet blocked attacks</span>
        </div>

        <div className="p-4 bg-emerald-500/5 rounded-xl border border-emerald-500/30">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] text-emerald-300 uppercase font-bold tracking-wider">
              Access Granted
            </span>
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          </div>
          <p className="text-2xl font-black text-emerald-400">
            {summary?.access_granted?.toLocaleString() ?? "0"}
          </p>
          <span className="text-[11px] text-slate-400">
            {summary ? `${summary.grant_rate}% of access events` : "0%"}
          </span>
        </div>

        <div className="p-4 bg-orange-500/5 rounded-xl border border-orange-500/30">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] text-orange-400 uppercase font-bold tracking-wider">
              Access Denied
            </span>
            <XCircle className="w-4 h-4 text-orange-400" />
          </div>
          <p className="text-2xl font-black text-orange-400">
            {summary?.access_denied?.toLocaleString() ?? "0"}
          </p>
          <span className="text-[11px] text-slate-400">
            {summary ? `${summary.deny_rate}% of access events` : "0%"}
          </span>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Chart 1: Daily Surveillance Activity */}
        <div className="xl:col-span-2 bg-slate-950/60 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <h4 className="text-sm font-bold text-white">Daily Surveillance Activity</h4>
              <p className="text-xs text-slate-400">
                Daily breakdown of recognitions, unknown detections, and spoof attempts
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-semibold">
              <span className="flex items-center gap-1.5 text-emerald-400">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> Recognitions
              </span>
              <span className="flex items-center gap-1.5 text-rose-400">
                <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" /> Unknown
              </span>
              <span className="flex items-center gap-1.5 text-indigo-400">
                <span className="w-2.5 h-2.5 rounded-sm bg-indigo-500" /> Spoof
              </span>
            </div>
          </div>

          {daily.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-slate-500 text-xs italic border border-dashed border-slate-800 rounded-xl">
              No surveillance activity recorded in the selected date range.
            </div>
          ) : (
            <>
              <div className="overflow-x-auto pb-2">
                <div
                  className="h-56 flex items-end gap-3 px-2 pt-6 border-b border-slate-800 min-w-full"
                  style={{ minWidth: `${Math.max(460, daily.length * 76)}px` }}
                >
                  {daily.map((d) => {
                    const hRec = d.recognitions > 0 ? Math.max(6, (d.recognitions / maxDailyVal) * 165) : 0;
                    const hUnk = d.unknown > 0 ? Math.max(6, (d.unknown / maxDailyVal) * 165) : 0;
                    const hSpf = d.spoofs > 0 ? Math.max(6, (d.spoofs / maxDailyVal) * 165) : 0;

                    return (
                      <div
                        key={d.date}
                        onMouseEnter={() => setHoveredDay(d)}
                        onMouseLeave={() => setHoveredDay(null)}
                        className="flex-1 flex flex-col items-center group cursor-pointer"
                      >
                        <div className="flex items-end gap-1.5 h-[170px]">
                          <div
                            style={{ height: `${hRec}px` }}
                            className="w-4 bg-emerald-500/85 group-hover:bg-emerald-400 rounded-t transition-all"
                            title={`${d.date} Recognitions: ${d.recognitions}`}
                          />
                          <div
                            style={{ height: `${hUnk}px` }}
                            className="w-4 bg-rose-500/85 group-hover:bg-rose-400 rounded-t transition-all"
                            title={`${d.date} Unknown: ${d.unknown}`}
                          />
                          <div
                            style={{ height: `${hSpf}px` }}
                            className="w-4 bg-indigo-500/85 group-hover:bg-indigo-400 rounded-t transition-all"
                            title={`${d.date} Spoofs: ${d.spoofs}`}
                          />
                        </div>
                        <span className="text-[10px] font-mono text-slate-400 mt-2 whitespace-nowrap">
                          {d.date}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Hover / Active Day Inspector Strip */}
              <div className="mt-3 px-3 py-2 bg-slate-900/90 rounded-xl border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                {hoveredDay ? (
                  <>
                    <span className="font-mono font-bold text-white">{hoveredDay.date}</span>
                    <div className="flex items-center gap-4 font-mono">
                      <span className="text-emerald-400">Recognitions: {hoveredDay.recognitions}</span>
                      <span className="text-rose-400">Unknown: {hoveredDay.unknown}</span>
                      <span className="text-indigo-400">Spoofs: {hoveredDay.spoofs}</span>
                    </div>
                  </>
                ) : (
                  <span className="text-slate-500">
                    Hover over any day bar group ({daily.length} active day(s)) to inspect exact counts.
                  </span>
                )}
              </div>
            </>
          )}
        </div>

        {/* Chart 3: Access Statistics (Granted vs Denied) */}
        <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between">
          <div>
            <h4 className="text-sm font-bold text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              Access Statistics
            </h4>
            <p className="text-xs text-slate-400 mt-0.5">
              Access Granted vs Access Denied ratio
            </p>
          </div>

          <div className="flex flex-col items-center justify-center my-4">
            <div className="relative w-44 h-44 flex items-center justify-center">
              <svg className="w-44 h-44 -rotate-90" viewBox="0 0 160 160">
                <circle
                  cx="80"
                  cy="80"
                  r={donutRadius}
                  fill="none"
                  stroke="#1e293b"
                  strokeWidth="18"
                />
                {(access?.total ?? 0) > 0 && (
                  <>
                    <circle
                      cx="80"
                      cy="80"
                      r={donutRadius}
                      fill="none"
                      stroke="#10b981"
                      strokeWidth="18"
                      strokeDasharray={`${grantedArc} ${donutCirc}`}
                      strokeLinecap="butt"
                    />
                    <circle
                      cx="80"
                      cy="80"
                      r={donutRadius}
                      fill="none"
                      stroke="#f97316"
                      strokeWidth="18"
                      strokeDasharray={`${deniedArc} ${donutCirc}`}
                      strokeDashoffset={-grantedArc}
                      strokeLinecap="butt"
                    />
                  </>
                )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-2xl font-black text-white">
                  {access?.total?.toLocaleString() ?? "0"}
                </span>
                <span className="text-[10px] uppercase tracking-wider font-bold text-slate-400">
                  Total Checks
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-between">
              <span className="text-emerald-300 font-semibold">Access Granted (Known)</span>
              <span className="font-mono font-bold text-emerald-400">
                {access?.access_granted?.toLocaleString() ?? 0} ({grantedPct}%)
              </span>
            </div>
            <div className="p-2.5 rounded-xl bg-orange-500/10 border border-orange-500/20 flex items-center justify-between">
              <span className="text-orange-300 font-semibold">Access Denied (Unknown + Spoof)</span>
              <span className="font-mono font-bold text-orange-400">
                {access?.access_denied?.toLocaleString() ?? 0} ({deniedPct}%)
              </span>
            </div>
            <div className="flex justify-between text-[11px] text-slate-500 px-1 pt-1">
              <span>Unknown Denied: {access?.breakdown?.unknown_denied ?? 0}</span>
              <span>Spoof Denied: {access?.breakdown?.spoof_denied ?? 0}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Chart 2: Weekly Surveillance Activity Comparison */}
      <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div>
            <h4 className="text-sm font-bold text-white">Weekly Surveillance Activity</h4>
            <p className="text-xs text-slate-400">
              Weekly comparative breakdown across recognitions, unknown detections, and spoofs
            </p>
          </div>
          {hoveredWeek && (
            <div className="text-xs font-mono bg-slate-900 border border-slate-700 px-3 py-1 rounded-lg text-slate-200">
              {hoveredWeek.week}: {hoveredWeek.recognitions} Known • {hoveredWeek.unknown} Unknown • {hoveredWeek.spoofs} Spoof
            </div>
          )}
        </div>

        {weekly.length === 0 ? (
          <div className="py-10 text-center text-slate-500 text-xs italic border border-dashed border-slate-800 rounded-xl">
            No weekly surveillance records available for this period.
          </div>
        ) : (
          <div className="space-y-4">
            {weekly.map((w) => {
              const pRec = w.recognitions > 0 ? Math.max(2, (w.recognitions / maxWeeklyVal) * 100) : 0;
              const pUnk = w.unknown > 0 ? Math.max(2, (w.unknown / maxWeeklyVal) * 100) : 0;
              const pSpf = w.spoofs > 0 ? Math.max(2, (w.spoofs / maxWeeklyVal) * 100) : 0;

              return (
                <div
                  key={w.week}
                  onMouseEnter={() => setHoveredWeek(w)}
                  onMouseLeave={() => setHoveredWeek(null)}
                  className="p-3.5 bg-slate-900/70 hover:bg-slate-900 rounded-xl border border-slate-800/80 transition-colors"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-xs text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded border border-blue-500/20">
                        {w.week}
                      </span>
                      <span className="text-xs text-slate-400 font-mono">
                        {w.week_start} &rarr; {w.week_end}
                      </span>
                    </div>
                    <span className="text-xs font-mono text-slate-300 font-bold">
                      Total: {w.total.toLocaleString()}
                    </span>
                  </div>

                  <div className="space-y-1.5 text-[11px] font-mono">
                    <div className="flex items-center gap-3">
                      <span className="w-24 text-emerald-400 shrink-0">Recognitions</span>
                      <div className="flex-1 bg-slate-950 rounded-full h-2.5 overflow-hidden border border-slate-800">
                        <div
                          className="bg-emerald-500 h-full rounded-full transition-all"
                          style={{ width: `${pRec}%` }}
                        />
                      </div>
                      <span className="w-12 text-right text-slate-200">{w.recognitions}</span>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="w-24 text-rose-400 shrink-0">Unknown</span>
                      <div className="flex-1 bg-slate-950 rounded-full h-2.5 overflow-hidden border border-slate-800">
                        <div
                          className="bg-rose-500 h-full rounded-full transition-all"
                          style={{ width: `${pUnk}%` }}
                        />
                      </div>
                      <span className="w-12 text-right text-slate-200">{w.unknown}</span>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="w-24 text-indigo-400 shrink-0">Spoofs</span>
                      <div className="flex-1 bg-slate-950 rounded-full h-2.5 overflow-hidden border border-slate-800">
                        <div
                          className="bg-indigo-500 h-full rounded-full transition-all"
                          style={{ width: `${pSpf}%` }}
                        />
                      </div>
                      <span className="w-12 text-right text-slate-200">{w.spoofs}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
