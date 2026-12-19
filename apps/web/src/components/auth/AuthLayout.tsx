import type { ReactNode } from 'react';
import { AuthBackground } from './AuthBackground';

export function AuthLayout({ children }: { children: ReactNode }) {
  return <main className="auth-page">
    <AuthBackground />
    <div className="auth-layout">
      <div className="auth-hero">
        <div className="auth-brand-block"><div className="auth-logo"><img className="auth-logo-mark" src="/breakdown-buddy.svg" alt=""/><h1 className="brand-name"><span>B</span>reakdown <span>B</span>uddy</h1></div><p className="auth-tagline">Keep every machine running.</p></div>
        <div className="auth-hero-copy"><p>One place to see breakdowns, repairs and downtime across all your factories, in real time.</p></div>
        <div className="auth-features">
          <div><span className="auth-feature-dot"/><p><strong>Live status of every machine</strong><span>Running, broken and under maintenance at a glance</span></p></div>
          <div><span className="auth-feature-dot"/><p><strong>60-second response tracking</strong><span>Instant alerts to owners when a ticket is missed</span></p></div>
          <div><span className="auth-feature-dot"/><p><strong>Built for multi-factory teams</strong><span>One account for all your sites and partners</span></p></div>
        </div>
      </div>
      <div className="auth-form-column">{children}</div>
    </div>
  </main>;
}
