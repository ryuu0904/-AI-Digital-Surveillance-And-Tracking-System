"use client";

import { usePathname } from "next/navigation";
import Sidebar from "@/components/Sidebar";

export default function AppLayoutWrapper({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "";
  
  // Cleanly identify auth pages without trailing slash fragility
  const isAuthPage = 
    pathname.startsWith("/login") || 
    pathname.startsWith("/register-account") || 
    pathname.startsWith("/admin/login");

  if (isAuthPage) {
    return <main className="min-h-screen w-full bg-slate-950 text-slate-200">{children}</main>;
  }

  return (
    <div className="flex min-h-screen w-full bg-slate-950 text-slate-200">
      <Sidebar />
      <main className="flex-1 ml-64 p-8 min-h-screen">
        {children}
      </main>
    </div>
  );
}
