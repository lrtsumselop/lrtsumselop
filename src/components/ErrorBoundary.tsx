import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message };
  }

  render() {
    if (this.state.hasError) {
      let friendly = 'Terjadi kesalahan saat mengakses data Posko Nataru.';
      try {
        const parsed = JSON.parse(this.state.message);
        if (parsed?.error) {
          friendly = `Akses database ditolak atau bermasalah (${parsed.operationType} pada ${parsed.path || '-'}). Pastikan peran akun Anda sesuai.`;
        }
      } catch {
        if (this.state.message) friendly = this.state.message;
      }

      return (
        <div className="min-h-screen flex items-center justify-center p-4 bg-[#f2f6fc]">
          <div className="bg-white border border-[#cfe0f5] rounded-2xl max-w-md w-full p-6 shadow-sm">
            <div className="flex items-center gap-3 mb-3 text-[#e5383b]">
              <span className="mi" style={{ fontSize: 28 }}>error</span>
              <h2 className="text-lg font-extrabold text-[#0b2a5b] m-0">
                Gangguan Sistem
              </h2>
            </div>
            <p className="text-sm text-[#5c6f8c] mb-4">{friendly}</p>
            <button
              type="button"
              className="btn"
              onClick={() => window.location.reload()}
            >
              <span className="mi">refresh</span>Muat Ulang
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
