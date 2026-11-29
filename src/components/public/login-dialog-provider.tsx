'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { useLocale } from 'next-intl';
import { LoginDialog } from './login-dialog';

interface LoginDialogContextValue {
  openLogin: (callbackPath?: string) => void;
}

interface OpenDialogState {
  requestId: number;
  callbackPath: string;
}

const LoginDialogContext = createContext<LoginDialogContextValue | null>(null);

export function LoginDialogProvider({ children }: { children: ReactNode }) {
  const locale = useLocale();
  const [dialog, setDialog] = useState<OpenDialogState | null>(null);
  const nextRequestId = useRef(0);

  const openLogin = useCallback((callbackPath?: string) => {
    const pathname =
      window.location.pathname === `/${locale}`
        ? `/${locale}/`
        : window.location.pathname;

    nextRequestId.current += 1;
    setDialog({
      requestId: nextRequestId.current,
      callbackPath:
        callbackPath ?? `${pathname}${window.location.search}${window.location.hash}`,
    });
  }, [locale]);

  const closeLogin = useCallback(() => setDialog(null), []);
  const value = useMemo(() => ({ openLogin }), [openLogin]);

  return (
    <LoginDialogContext.Provider value={value}>
      {children}
      {dialog ? (
        <LoginDialog
          key={dialog.requestId}
          callbackPath={dialog.callbackPath}
          onClose={closeLogin}
        />
      ) : null}
    </LoginDialogContext.Provider>
  );
}

export function useLoginDialog(): LoginDialogContextValue {
  const context = useContext(LoginDialogContext);
  if (!context) {
    throw new Error('useLoginDialog must be used within LoginDialogProvider');
  }
  return context;
}
