import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Language } from '../../data/listings';
import { t } from '../../data/i18n';

interface SceneErrorBoundaryProps {
  lang: Language;
  onError?: () => void;
  children: React.ReactNode;
}

interface SceneErrorBoundaryState {
  hasError: boolean;
}

export class SceneErrorBoundary extends React.Component<
  SceneErrorBoundaryProps,
  SceneErrorBoundaryState
> {
  constructor(props: SceneErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): SceneErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch() {
    this.props.onError?.();
  }

  render() {
    if (this.state.hasError) {
      const copy = t(this.props.lang);
      return (
        <div className="w-full h-full bg-gradient-to-b from-[#111726] via-[#0e121c] to-[#0a0d14] flex flex-col items-center justify-center text-center px-8">
          <div className="max-w-md p-8 rounded-3xl bg-[#121722]/90 border border-[#c8a97e]/30 shadow-2xl space-y-4">
            <div className="w-12 h-12 rounded-full bg-[#c8a97e]/14 border border-[#c8a97e]/35 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-5 h-5 text-[#d8b683]" />
            </div>
            <h2 className="font-serif-editorial text-3xl text-[#f6f2ea]">
              {copy.webglFallbackTitle}
            </h2>
            <p className="text-xs leading-relaxed text-[#f6f2ea]/72">
              {copy.webglFallbackBody}
            </p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#c8a97e] text-[#0e1116] text-xs font-semibold hover:bg-[#dfc296] transition cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{copy.retryScene}</span>
              </button>
              <a
                href="https://catyerhard.com/"
                target="_blank"
                rel="noreferrer"
                className="px-4 py-2.5 rounded-full bg-[#f6f2ea]/10 hover:bg-[#f6f2ea]/18 text-[#f6f2ea] text-xs font-medium transition"
              >
                catyerhard.com
              </a>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
