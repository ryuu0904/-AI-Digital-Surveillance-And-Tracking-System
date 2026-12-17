import type { Metadata } from 'next'
import './globals.css'
import AppLayoutWrapper from '@/components/AppLayoutWrapper'

export const metadata: Metadata = {
  title: 'OmniSight - AI Surveillance & Tracking System',
  description: 'AI-enabled digital surveillance, facial recognition, and anti-spoofing security system',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <body className="bg-slate-950 min-h-screen text-slate-200 antialiased font-sans">
        <AppLayoutWrapper>
          {children}
        </AppLayoutWrapper>
      </body>
    </html>
  )
}