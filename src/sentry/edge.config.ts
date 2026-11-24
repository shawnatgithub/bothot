import * as Sentry from '@sentry/nextjs';
import { privacyDataCollection } from './dataCollection';

const dsn = process.env.SENTRY_DSN;

Sentry.init({
  dsn,
  enabled: !!dsn,
  environment: process.env.SENTRY_ENVIRONMENT,
  dataCollection: privacyDataCollection,
  tracesSampleRate: 0.1,
});
