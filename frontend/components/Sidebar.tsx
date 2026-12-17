"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LayoutDashboard, Users, Camera, List, Activity, ShieldAlert, LogOut, User, ShieldCheck } from "lucide-react";
import { getStoredUser, clearAuthSession, UserProfile } from "@/utils/auth";

export default function Sidebar() {
  const pathname = usePathname() || "";
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);

  useEffect(() => {
    const stored = getStoredUser();
    setUser(stored);
  }, [pathname]);

  const handleLogout = () => {
    clearAuthSession();
    setUser(null);
    router.push("/login");
  };

  const links = [
    { name: "Dashboard", href: "/", icon: LayoutDashboard },
    { name: "Live Surveillance", href: "/surveillance", icon: Camera },
    { name: "Register Faces", href: "/register", icon: Users },
    { name: "Continuous Tracking", href: "/tracking", icon: Activity },
    { name: "System Logs", href: "/logs", icon: List },
  ];

  return (
    <aside className="w-64 bg-slate-900 border-r border-slate-800 fixed h-full flex flex-col z-30">
      {/* Brand Header */}
      <div className="p-6 border-b border-slate-800 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-black text-white tracking-tight flex items-center gap-2">
            <Camera className="w-6 h-6 text-emerald-500" />
            OmniSight
          </h1>
          <p className="text-[10px] text-slate-500 uppercase font-bold tracking-wider mt-0.5">Surveillance Core v2.1</p>
        </div>
        <div className="flex items-center gap-1.5" title="Subsystem Live">
          <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
        </div>
      </div>

      {/* User Status Card */}
      {user && (
        <div className="px-4 py-3 mx-3 my-3 bg-slate-950/70 border border-slate-800 rounded-xl">
          <div className="flex items-center gap-2.5">
            <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs uppercase ${
              user.role === "admin" ? "bg-blue-600/20 text-blue-400 border border-blue-500/30" : "bg-emerald-600/20 text-emerald-400 border border-emerald-500/30"
            }`}>
              {user.full_name?.charAt(0) || "U"}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold text-white truncate">{user.full_name}</p>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className={`px-1.5 py-0.2 rounded text-[9px] font-black uppercase tracking-wider ${
                  user.role === "admin" ? "bg-blue-500/30 text-blue-300" : "bg-slate-800 text-slate-400"
                }`}>
                  {user.role}
                </span>
                <span className="text-[10px] text-slate-500 truncate font-mono">@{user.username}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Navigation */}
      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
        {links.map((link) => {
          const isActive = pathname === link.href || (link.href !== "/" && pathname.startsWith(link.href));
          const Icon = link.icon;
          return (
            <Link
              key={link.href}
              href={link.href}
              className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl transition-all duration-150 text-sm ${
                isActive
                  ? "bg-emerald-500/10 text-emerald-400 font-bold border border-emerald-500/20"
                  : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/60"
              }`}
            >
              <Icon className={`w-4 h-4 ${isActive ? "text-emerald-400" : "text-slate-500"}`} />
              <span>{link.name}</span>
            </Link>
          );
        })}

        {/* Administrator Dedicated Section */}
        {user?.role === "admin" && (
          <div className="pt-3 mt-3 border-t border-slate-800/80">
            <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-blue-400">Administration</p>
            <Link
              href="/admin"
              className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl transition-all duration-150 text-sm ${
                pathname.startsWith("/admin")
                  ? "bg-blue-500/15 text-blue-400 font-bold border border-blue-500/30"
                  : "text-blue-300/80 hover:text-blue-200 hover:bg-blue-950/40"
              }`}
            >
              <ShieldCheck className="w-4 h-4 text-blue-400" />
              <span>Admin Console</span>
            </Link>
          </div>
        )}
      </nav>

      {/* Footer / Account Actions */}
      <div className="p-3 border-t border-slate-800">
        {user ? (
          <button
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-slate-800/50 hover:bg-red-500/15 text-slate-400 hover:text-red-400 border border-slate-800 hover:border-red-500/30 text-xs font-semibold transition-all"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </button>
        ) : (
          <div className="flex flex-col gap-2">
            <Link
              href="/login"
              className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-all shadow-md"
            >
              <User className="w-3.5 h-3.5" />
              <span>User Sign In</span>
            </Link>
            <Link
              href="/admin/login"
              className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl text-slate-400 hover:text-blue-400 hover:bg-slate-800/50 text-[11px] font-medium transition-all text-center"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-blue-400" />
              <span>Admin Console</span>
            </Link>
          </div>
        )}
      </div>
    </aside>
  );
}
