import React, { useState } from 'react';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { auth } from '../firebase';
import {
  activateInvitedUser,
  bootstrapFirstAdmin
} from '../services/firestoreService';

type AuthMode = 'login' | 'invite' | 'setup';

export const LoginPage: React.FC = () => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [displayName, setDisplayName] = useState('Super Admin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [needsConsoleEnable, setNeedsConsoleEnable] = useState(false);

  const mapAuthError = (err: unknown): string => {
    const code = (err as { code?: string })?.code || '';
    const msg = (err as Error)?.message || '';
    if (
      code === 'auth/operation-not-allowed' ||
      msg.includes('operation-not-allowed')
    ) {
      setNeedsConsoleEnable(true);
      return 'Penyedia login Email/Password belum diaktifkan di Firebase Console.';
    }
    if (
      code === 'permission-denied' ||
      msg.includes('Missing or insufficient permissions')
    ) {
      return 'Super Admin sudah pernah dibuat sebelumnya. Silakan login atau minta Admin mendaftarkan email Anda.';
    }
    switch (code) {
      case 'auth/invalid-email':
        return 'Format alamat email tidak valid.';
      case 'auth/email-already-in-use':
        return 'Email tersebut sudah memiliki kata sandi di sistem. Silakan masuk melalui tab Masuk.';
      case 'auth/weak-password':
        return 'Kata sandi minimal 6 karakter.';
      case 'auth/user-not-found':
      case 'auth/wrong-password':
      case 'auth/invalid-credential':
        return 'Email atau kata sandi salah, atau akun belum diaktifkan. Pastikan email sudah didaftarkan Admin dan kata sandinya benar.';
      case 'auth/user-disabled':
        return 'Akun ini telah dinonaktifkan oleh Admin.';
      case 'auth/too-many-requests':
        return 'Terlalu banyak percobaan gagal. Silakan coba beberapa saat lagi.';
      default:
        return msg || 'Gagal masuk ke sistem.';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setNeedsConsoleEnable(false);
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMsg('Harap isi email dan kata sandi.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMsg('Masukkan alamat email lengkap (mis. rendi@instansi.id).');
      return;
    }
    if ((mode === 'setup' || mode === 'invite') && password.length < 6) {
      setErrorMsg('Kata sandi minimal 6 karakter.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'setup') {
        await bootstrapFirstAdmin(trimmedEmail, password, displayName);
      } else if (mode === 'invite') {
        await activateInvitedUser(trimmedEmail, password);
      } else {
        try {
          await signInWithEmailAndPassword(auth, trimmedEmail, password);
        } catch (signInError) {
          const code = (signInError as { code?: string })?.code || '';
          if (!['auth/user-not-found', 'auth/wrong-password', 'auth/invalid-credential'].includes(code)) {
            throw signInError;
          }
          // If the account was just added as an invitation in Master Data,
          // activate it with this password instead of making the user switch tabs.
          await activateInvitedUser(trimmedEmail, password);
        }
      }
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const subtitle =
    mode === 'setup'
      ? 'Aktivasi Akun Super Admin Pertama'
      : mode === 'invite'
      ? 'Aktivasi Akun Undangan dari Master Data'
      : 'Sistem Monitoring Angkutan LRT Sumatera Selatan';

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#f2f6fc]">
      <div className="w-full max-w-[430px] bg-white border border-[#cfe0f5] rounded-2xl overflow-hidden shadow-[0_12px_36px_rgba(11,42,91,0.1)]">
        <div
          className="px-6 py-5 text-white flex items-center gap-3.5"
          style={{
            background: 'linear-gradient(105deg, #0b2a5b, #1565d8 75%, #4fb3f6)'
          }}
        >
          <span
            className="mi bg-white text-[#1565d8] rounded-xl p-2"
            style={{ fontSize: 28 }}
          >
            train
          </span>
          <div>
            <h1 className="m-0 text-xl font-extrabold leading-tight">
              Dashboard LRT Sumatera Selatan
            </h1>
            <p className="m-0 mt-0.5 text-xs opacity-85">{subtitle}</p>
          </div>
        </div>

        <div className="p-6">
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#f2f6fc] border border-[#dce8f8] rounded-xl mb-4">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMsg('');
                setNeedsConsoleEnable(false);
              }}
              className={`py-2 px-2.5 rounded-lg text-xs font-bold border-0 cursor-pointer transition-colors ${
                mode === 'login'
                  ? 'bg-white text-[#0b2a5b] shadow-sm'
                  : 'bg-transparent text-[#5c6f8c] hover:text-[#0b2a5b]'
              }`}
            >
              Masuk
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('invite');
                setErrorMsg('');
                setNeedsConsoleEnable(false);
              }}
              className={`py-2 px-2.5 rounded-lg text-xs font-bold border-0 cursor-pointer transition-colors ${
                mode === 'invite'
                  ? 'bg-white text-[#0b2a5b] shadow-sm'
                  : 'bg-transparent text-[#5c6f8c] hover:text-[#0b2a5b]'
              }`}
            >
              Aktivasi Akun
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'setup' && (
              <div>
                <label className="block text-[11px] uppercase tracking-wider font-bold text-[#5c6f8c] mb-1">
                  Nama Super Admin
                </label>
                <input
                  type="text"
                  className="nataru-input"
                  placeholder="mis. Super Admin"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                />
              </div>
            )}

            {mode === 'invite' && (
              <div className="rounded-xl bg-[#eaf3fe] border border-[#cfe0f5] px-3 py-2 text-[11.5px] text-[#0b2a5b] leading-relaxed">
                Khusus pengguna yang emailnya sudah didaftarkan Admin di{' '}
                <b>Master Data</b> tanpa kata sandi. Buat kata sandi baru untuk
                langsung masuk.
              </div>
            )}

            <div>
              <label className="block text-[11px] uppercase tracking-wider font-bold text-[#5c6f8c] mb-1">
                Email
              </label>
              <input
                type="email"
                className="nataru-input"
                placeholder="nama@instansi.id"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                required
              />
            </div>

            <div>
              <label className="block text-[11px] uppercase tracking-wider font-bold text-[#5c6f8c] mb-1">
                {mode === 'invite' ? 'Buat Kata Sandi Baru' : 'Kata Sandi'}
              </label>
              <input
                type="password"
                className="nataru-input"
                placeholder={
                  mode === 'login' ? 'Masukkan kata sandi' : 'Minimal 6 karakter'
                }
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                required
              />
            </div>

            {errorMsg && (
              <div className="rounded-xl bg-[#fdecec] border border-[#f5c2c2] px-3 py-2.5 text-xs font-semibold text-[#b91c1c] space-y-1.5">
                <div className="flex items-start gap-2">
                  <span className="mi" style={{ fontSize: 16 }}>
                    error
                  </span>
                  <span>{errorMsg}</span>
                </div>
                {needsConsoleEnable && (
                  <div className="pl-6 font-normal text-[#7f1d1d]">
                    Buka{' '}
                    <a
                      href="https://console.firebase.google.com/project/gen-lang-client-0392641044/authentication/providers"
                      target="_blank"
                      rel="noreferrer"
                      className="underline font-bold"
                    >
                      Firebase Console → Sign-in method
                    </a>
                    , aktifkan <b>Email/Password</b>, lalu klik tombol di bawah
                    lagi.
                  </div>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="btn w-full justify-center"
            >
              <span className="mi">
                {mode === 'setup'
                  ? 'admin_panel_settings'
                  : mode === 'invite'
                  ? 'how_to_reg'
                  : 'login'}
              </span>
              {loading
                ? 'Memproses...'
                : mode === 'setup'
                ? 'Buat & Masuk sebagai Super Admin'
                : mode === 'invite'
                ? 'Aktifkan & Masuk'
                : 'Masuk'}
            </button>
          </form>

          <div className="mt-4 pt-3 border-t border-[#e6eefa] flex items-center justify-between gap-2 text-[11.5px] text-[#5c6f8c]">
            <span>
              {mode === 'setup'
                ? 'Sudah punya akun Super Admin?'
                : 'Instalasi baru belum ada Admin?'}
            </span>
            <button
              type="button"
              onClick={() => {
                setMode((v) => (v === 'setup' ? 'login' : 'setup'));
                setErrorMsg('');
                setNeedsConsoleEnable(false);
              }}
              className="border-0 bg-transparent p-0 font-bold text-[#1565d8] hover:underline cursor-pointer"
            >
              {mode === 'setup' ? 'Kembali ke Login' : 'Aktivasi Super Admin Pertama'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
