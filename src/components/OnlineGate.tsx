import { useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { WifiOff } from 'lucide-react';
import { getPhase, subscribe, validate } from '../lib/online';
import { BootScreen } from './BootScreen';

/**
 * Mounts the app only after the server has authorized this tab, and covers it
 * whenever that authorization lapses. The app stays mounted underneath so work
 * in progress (an open sale, a half-filled form) is still there afterwards.
 *
 * This is presentation only. Operations are refused in openDB().
 */
export function OnlineGate({ children }: { children: ReactNode }) {
  const phase = useSyncExternalStore(subscribe, getPhase);
  const mounted = useRef(false);
  const focused = useRef<HTMLElement | null>(null);
  if (phase === 'authorized') mounted.current = true;

  useLayoutEffect(() => {
    const root = document.documentElement;
    if (phase === 'authorized') {
      delete root.dataset.online;
      focused.current?.focus({ preventScroll: true });
      focused.current = null;
      return;
    }
    if (!focused.current && document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
      focused.current = document.activeElement;
    }
    root.dataset.online = phase;
  }, [phase]);

  return (
    <>
      {mounted.current && children}
      {phase !== 'authorized' && createPortal(
        phase === 'locked' ? (
          <div className="online-gate" role="alertdialog" aria-modal="true" aria-labelledby="online-title" aria-describedby="online-text">
            <div className="online-card">
              <WifiOff size={26} aria-hidden="true" />
              <h1 id="online-title">Access unavailable</h1>
              <p id="online-text">
                An active online connection and server authorization are required to use this application.
                Access resumes automatically once both are confirmed. Your saved records have not been changed.
              </p>
              <button type="button" className="btn btn-primary" onClick={() => void validate()}>Check again</button>
            </div>
          </div>
        ) : (
          <div className={`online-gate${mounted.current ? ' is-brief' : ''}`}>
            <BootScreen label={mounted.current ? 'Confirming access…' : 'Loading your workshop…'} />
          </div>
        ),
        document.body
      )}
    </>
  );
}
