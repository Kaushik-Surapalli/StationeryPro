import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Store, ShieldCheck, KeyRound, ArrowLeft } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
import { Button, Input, useToast } from '../components/ui';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();

  const [mode, setMode] = useState<'login' | 'forgot' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(email, password);
      toast('Welcome back to StationeryPro!');
      navigate('/');
    } catch (err: any) {
      setError(err.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const res = await api<{ message: string; devResetToken?: string }>('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setInfo(res.message);
      if (res.devResetToken) {
        setResetToken(res.devResetToken);
        setMode('reset');
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api<{ message: string }>('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token: resetToken, newPassword }),
      });
      toast(res.message);
      setMode('login');
      setPassword('');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex bg-slate-900">
      {/* Left branding panel */}
      <div className="hidden lg:flex lg:w-1/2 flex-col justify-between p-12 bg-gradient-to-br from-indigo-950 via-slate-900 to-slate-950 text-white relative overflow-hidden">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-indigo-600 flex items-center justify-center shadow-xl shadow-indigo-900/50">
            <Store className="w-6 h-6" />
          </div>
          <div>
            <div className="text-xl font-extrabold tracking-tight">StationeryPro</div>
            <div className="text-xs text-indigo-300 font-medium">Smart Retail Management System</div>
          </div>
        </div>

        <div className="max-w-md space-y-6">
          <h1 className="text-4xl font-extrabold leading-tight tracking-tight">
            Never trust payment screenshots again.
          </h1>
          <p className="text-slate-300 text-sm leading-relaxed">
            Built for Indian stationery shops with GST-compliant billing, real-time inventory control,
            customer credit ledgers, and HMAC-verified digital payment confirmation.
          </p>
          <div className="grid grid-cols-2 gap-3 pt-2">
            {[
              { title: 'Signed Webhooks', desc: 'HMAC-SHA256 verified' },
              { title: 'GST Ready', desc: 'CGST / SGST / IGST' },
              { title: 'Safe Stock Ledger', desc: 'Idempotent billing' },
              { title: 'Credit Control', desc: 'Authorized accounts only' },
            ].map((item) => (
              <div key={item.title} className="rounded-xl bg-white/5 border border-white/10 p-3">
                <div className="text-xs font-bold text-indigo-300">{item.title}</div>
                <div className="text-[11px] text-slate-400 mt-0.5">{item.desc}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <span>Role-based access • Audit logging • Sandbox & Razorpay ready</span>
        </div>
      </div>

      {/* Right login card */}
      <div className="flex-1 flex items-center justify-center p-6 bg-slate-50">
        <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-xl p-8">
          <div className="lg:hidden flex items-center gap-2.5 mb-6">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center">
              <Store className="w-5 h-5" />
            </div>
            <span className="text-lg font-extrabold text-slate-900">StationeryPro</span>
          </div>

          {mode === 'login' && (
            <>
              <h2 className="text-2xl font-bold text-slate-900">Sign in to your shop</h2>
              <p className="text-sm text-slate-500 mt-1">Enter your owner or cashier credentials</p>

              <form onSubmit={handleLogin} className="mt-6 space-y-4">
                <Input
                  label="Email Address"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="owner@stationerypro.in"
                  autoFocus
                />
                <Input
                  label="Password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                />

                {error && (
                  <div className="rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs px-3 py-2 font-medium">
                    {error}
                  </div>
                )}

                <Button type="submit" loading={loading} className="w-full" size="lg">
                  Sign In
                </Button>
              </form>

              <div className="mt-4 text-right">
                <button
                  onClick={() => {
                    setError('');
                    setMode('forgot');
                  }}
                  className="text-xs font-medium text-indigo-600 hover:text-indigo-700 cursor-pointer"
                >
                  Forgot password?
                </button>
              </div>

              <div className="mt-6 pt-5 border-t border-slate-100">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                  Quick Fill Demo Accounts
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEmail('owner@stationerypro.in');
                      setPassword('Owner@123');
                    }}
                    className="text-left p-2.5 rounded-lg border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40 transition-colors cursor-pointer"
                  >
                    <div className="text-xs font-bold text-slate-800">Owner (Full)</div>
                    <div className="text-[10px] text-slate-500 truncate">owner@stationerypro.in</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEmail('cashier@stationerypro.in');
                      setPassword('Cashier@123');
                    }}
                    className="text-left p-2.5 rounded-lg border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40 transition-colors cursor-pointer"
                  >
                    <div className="text-xs font-bold text-slate-800">Cashier</div>
                    <div className="text-[10px] text-slate-500 truncate">cashier@stationerypro.in</div>
                  </button>
                </div>
              </div>
            </>
          )}

          {mode === 'forgot' && (
            <>
              <button
                onClick={() => setMode('login')}
                className="flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 mb-4 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to login
              </button>
              <div className="flex items-center gap-2 mb-1">
                <KeyRound className="w-5 h-5 text-indigo-600" />
                <h2 className="text-xl font-bold text-slate-900">Reset Password</h2>
              </div>
              <p className="text-xs text-slate-500">Enter your registered email to generate a reset token.</p>
              <form onSubmit={handleForgot} className="mt-5 space-y-4">
                <Input
                  label="Email Address"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
                {error && <div className="text-xs text-rose-600">{error}</div>}
                {info && <div className="text-xs text-emerald-700 bg-emerald-50 p-2.5 rounded-lg border border-emerald-200">{info}</div>}
                <Button type="submit" loading={loading} className="w-full">
                  Generate Reset Token
                </Button>
              </form>
            </>
          )}

          {mode === 'reset' && (
            <>
              <button
                onClick={() => setMode('login')}
                className="flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 mb-4 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to login
              </button>
              <h2 className="text-xl font-bold text-slate-900">Set New Password</h2>
              <p className="text-xs text-slate-500 mt-1">
                Dev reset token has been pre-filled below (in production, this arrives via email).
              </p>
              <form onSubmit={handleReset} className="mt-5 space-y-4">
                <Input
                  label="Reset Token"
                  required
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                />
                <Input
                  label="New Password (min 8 chars)"
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
                {error && <div className="text-xs text-rose-600">{error}</div>}
                <Button type="submit" loading={loading} className="w-full">
                  Reset Password
                </Button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
