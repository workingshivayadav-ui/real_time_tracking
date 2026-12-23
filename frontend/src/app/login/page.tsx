'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { loginRequest, setAuthSession } from '@/lib/api';

const DEMO_ACCOUNTS = [
  {
    label: 'Dispatcher',
    meta: 'Fleet map & bookings',
    email: 'dispatch@luxdrive.io',
  },
  {
    label: 'DRIVER-001',
    meta: 'Marcus Vance · BOOKING-001',
    email: 'driver1@luxdrive.io',
  },
  {
    label: 'DRIVER-002',
    meta: 'Elena Rostova · BOOKING-002',
    email: 'driver2@luxdrive.io',
  },
  {
    label: 'DRIVER-003',
    meta: 'Tariq Al-Mansoor · BOOKING-003',
    email: 'driver3@luxdrive.io',
  },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('dispatch@luxdrive.io');
  const [password, setPassword] = useState('Chauffeur@2026');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const performLogin = async (targetEmail: string, targetPassword: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await loginRequest(targetEmail, targetPassword);
      setAuthSession(res.accessToken, res.user);
      router.push(res.user.role === 'DRIVER' ? '/driver' : '/dispatch');
    } catch (err) {
      setError((err as Error).message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    performLogin(email, password);
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f8f9fa] px-4 py-12 text-zinc-900">
      <div className="w-full max-w-sm space-y-6">
        <div className="space-y-1">
          <div className="text-xs font-medium uppercase tracking-wider text-zinc-500">
            LuxDrive
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-900">
            Sign in to Dispatch
          </h1>
        </div>

        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-lg border border-zinc-200 bg-white p-5 shadow-sm"
        >
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-zinc-900"
              placeholder="dispatch@luxdrive.io"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">Password</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none focus:border-zinc-900"
            />
          </div>

          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-md bg-zinc-900 py-2 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:opacity-50"
          >
            {loading ? 'Signing in...' : 'Continue'}
          </button>
        </form>

        <div className="rounded-lg border border-zinc-200 bg-white">
          <div className="border-b border-zinc-100 px-3.5 py-2 text-[11px] font-medium text-zinc-500">
            Quick sign-in · password: <span className="font-mono text-zinc-700">Chauffeur@2026</span>
          </div>
          <div className="divide-y divide-zinc-100">
            {DEMO_ACCOUNTS.map((acct) => (
              <button
                key={acct.email}
                type="button"
                disabled={loading}
                onClick={() => {
                  setEmail(acct.email);
                  setPassword('Chauffeur@2026');
                  performLogin(acct.email, 'Chauffeur@2026');
                }}
                className="flex w-full items-center justify-between px-3.5 py-2.5 text-left transition hover:bg-zinc-50 disabled:opacity-50"
              >
                <span className="text-xs font-medium text-zinc-900">{acct.label}</span>
                <span className="text-[11px] text-zinc-500">{acct.meta}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
