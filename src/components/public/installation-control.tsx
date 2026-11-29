'use client';

import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { useSession } from 'next-auth/react';
import { useTranslations } from 'next-intl';
import { setBotInstallation } from '@/lib/public-api/client';
import { useLoginDialog } from './login-dialog-provider';
import {
  InstallationController,
  type InstallationActionEvent,
  type InstallationSessionStatus,
} from './installation-controller';

export interface BotInstallationControlProps {
  slug: string;
  botId?: string;
  initialInstalled: boolean;
  stateKnown?: boolean;
  disabled?: boolean;
  personalizationError?: boolean;
  onAction?: (event: InstallationActionEvent) => void;
}

export function BotInstallationControl(props: BotInstallationControlProps) {
  const { data: session, status } = useSession();
  const identity = status === 'authenticated'
    ? `user:${session?.user.id ?? 'unknown'}`
    : status;

  return (
    <BotInstallationControlState
      key={`${identity}:${props.slug}`}
      {...props}
      sessionStatus={status as InstallationSessionStatus}
    />
  );
}

function BotInstallationControlState({
  slug,
  botId,
  initialInstalled,
  stateKnown = true,
  disabled = false,
  personalizationError = false,
  onAction,
  sessionStatus,
}: BotInstallationControlProps & { sessionStatus: InstallationSessionStatus }) {
  const t = useTranslations('installation');
  const { openLogin } = useLoginDialog();
  const id = useId();
  const [controller] = useState(() => new InstallationController({
    slug,
    botId,
    initialInstalled,
    sessionStatus,
    stateKnown,
    disabled,
    write: setBotInstallation,
    login: () => openLogin(),
  }));
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);

  useEffect(() => {
    controller.configureActionHandler(onAction);
    controller.configure(stateKnown, disabled);
  }, [controller, disabled, onAction, stateKnown]);

  useEffect(() => {
    controller.syncInstalled(initialInstalled);
  }, [controller, initialInstalled]);

  useEffect(() => {
    controller.activate();
    return () => controller.dispose();
  }, [controller]);

  const label = !snapshot.stateKnown
    ? t(personalizationError ? 'unavailable' : 'checking')
    : t(snapshot.installed ? 'remove' : 'add');
  const help = sessionStatus === 'loading'
    ? t('sessionLoading')
    : !snapshot.stateKnown
      ? t(personalizationError ? 'unavailableHelp' : 'loadingHelp')
      : snapshot.disabled
        ? t('disabledHelp')
        : null;
  const showError = snapshot.error !== null && !snapshot.authenticationExpired;
  const describedBy = [help ? `${id}-help` : null, showError ? `${id}-error` : null]
    .filter(Boolean)
    .join(' ') || undefined;

  return (
    <div className="min-w-0 max-w-full">
      <button
        type="button"
        onClick={() => { void controller.toggle(); }}
        disabled={snapshot.disabled || !snapshot.stateKnown || snapshot.pending || sessionStatus === 'loading' || snapshot.authenticationExpired}
        aria-pressed={snapshot.stateKnown ? snapshot.installed : undefined}
        aria-busy={snapshot.pending}
        aria-describedby={describedBy}
        className="inline-flex min-h-11 w-full items-center justify-center rounded-app bg-brand-700 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
      >
        {label}
      </button>
      {help && (
        <p id={`${id}-help`} className="mt-1.5 text-xs leading-5 text-app-muted [overflow-wrap:anywhere]">
          {help}
        </p>
      )}
      {showError && (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-xs leading-5 text-red-800 [overflow-wrap:anywhere]">
          {t('error')}
        </p>
      )}
    </div>
  );
}
