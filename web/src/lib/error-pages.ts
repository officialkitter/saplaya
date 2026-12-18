import type { ErrorKind } from '@/components/error-layout';
import { marketHref } from '@/lib/market-brand';

export type StatusPage = {
  kind: ErrorKind;
  title: string;
  description: string;
  /** Browser tab title. */
  tab: string;
  primaryHref?: string;
  primaryLabel?: string;
};

/** What each error page says. Short, plain and with one clear next step. */
export const STATUS_PAGES: Record<number, StatusPage> = {
  400: {
    kind: 'bad-request', tab: 'Request not understood',
    title: 'We couldn’t understand that request',
    description: 'The link or form may be incomplete. Go back and try again, or start from the Market.',
  },
  401: {
    kind: 'unauthorized', tab: 'Please log in',
    title: 'Please log in to continue',
    description: 'You need to be logged in to see this page. Customers log in from the top of the page; farmers and staff use their own sign-in pages.',
    primaryHref: '/login', primaryLabel: 'Log in',
  },
  402: {
    kind: 'payment', tab: 'Payment required',
    title: 'A payment is needed to continue',
    description: 'This feature needs an active plan or a completed payment. Check your orders or your plan, then try again.',
  },
  403: {
    kind: 'forbidden', tab: 'Access denied',
    title: 'This page isn’t available to your account',
    description: 'You’re logged in, but this account can’t open this page. If you think it should, ask your Saplaya administrator.',
  },
  404: {
    kind: 'not-found', tab: 'Page not found',
    title: 'We couldn’t find that page',
    description: 'The link may be out of date, or the page has moved. Search for what you need, or choose a place to start below.',
  },
  408: {
    kind: 'timeout', tab: 'Request timed out',
    title: 'That took too long',
    description: 'The connection was too slow to finish the request. Check your connection and try again.',
  },
  429: {
    kind: 'rate-limit', tab: 'Too many requests',
    title: 'Too many requests at once',
    description: 'Please wait a minute, then try again. Your basket is saved.',
  },
  500: {
    kind: 'server', tab: 'Something went wrong',
    title: 'Something went wrong on our side',
    description: 'We couldn’t complete that request. Please try again in a moment. Your basket is saved.',
  },
  502: {
    kind: 'unavailable', tab: 'Service unavailable',
    title: 'We can’t reach our service right now',
    description: 'A connection between our systems failed. Please try again in a few minutes. Your basket is saved.',
  },
  503: {
    kind: 'unavailable', tab: 'Service unavailable',
    title: 'Saplaya is briefly unavailable',
    description: 'We may be updating the service. Please try again in a few minutes. Your basket is saved.',
  },
  504: {
    kind: 'timeout', tab: 'Service timed out',
    title: 'Our service took too long to respond',
    description: 'Please try again in a moment. If you were paying, check your orders before paying again.',
    primaryHref: marketHref('/orders'), primaryLabel: 'Check your orders',
  },
};
