import webpush from 'web-push';

export interface PushSubscriptionData {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export interface PushPayload {
  recipientId: string;
  subscription?: PushSubscriptionData;
  title: string;
  rawBody: string;
  projectCode: string;
  inAppNotificationId?: string;
  attempt: number;
}

export interface PushProcessorOptions {
  sendNotification?: (
    subscription: PushSubscriptionData,
    payload: string
  ) => Promise<unknown>;
  onExpiredSubscription?: (
    recipientId: string,
    endpoint: string
  ) => Promise<void> | void;
  throwOnTransientError?: boolean;
}

export const MAX_PUSH_RETRIES = 3;

export function configureVapid(): boolean {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@pronex-archai.local';

  if (!publicKey || !privateKey) {
    return false;
  }

  webpush.setVapidDetails(subject, publicKey, privateKey);
  return true;
}

/**
 * Calculates exponential backoff delays for 1+3 retries:
 * Attempt 1: +1 minute (60,000 ms)
 * Attempt 2: +5 minutes (300,000 ms)
 * Attempt 3: +15 minutes (900,000 ms)
 * Attempt 4+: null (exhausted)
 */
export function calculateNextRetryDelay(attemptCount: number): number | null {
  switch (attemptCount) {
    case 1:
      return 60 * 1000; // +1 min
    case 2:
      return 5 * 60 * 1000; // +5 min
    case 3:
      return 15 * 60 * 1000; // +15 min
    default:
      return null;
  }
}

/**
 * Privacy Sanitizer:
 * Never include sensitive monetary amounts, bank accounts, transaction numbers,
 * or OTP credentials in plain Web Push notification banners.
 */
export function sanitizePushPayload(rawText: string, projectCode: string): string {
  const isPaymentSensitive =
    /(?:Rs\.?|₹|INR|\bpayment\b|\bneft\b|\brtgs\b|\bcheque\b|\butr\b|\bbank\b)/i.test(rawText) &&
    /[\d,]+/.test(rawText);

  if (isPaymentSensitive) {
    return `A payment update has been recorded for Project ${projectCode}. Log in to view details.`;
  }

  const isOtpSensitive = /(?:otp|password|credential|code)/i.test(rawText) && /\d{4,8}/.test(rawText);
  if (isOtpSensitive) {
    return `A security verification request has occurred for Project ${projectCode}. Log in to view details.`;
  }

  return rawText;
}

/**
 * Push Processor execution handler:
 * Dispatches web push via `web-push` with VAPID, handles 410/404 expired
 * subscription cleanup, and supports BullMQ retry/backoff for transient errors.
 * Ensures in-app notifications are never duplicated.
 */
export async function processPushJob(
  payload: PushPayload,
  options?: PushProcessorOptions
): Promise<{
  success: boolean;
  expired: boolean;
  attempt: number;
  nextRetryDelayMs: number | null;
  deliveredText: string;
}> {
  const deliveredText = sanitizePushPayload(payload.rawBody, payload.projectCode);

  if (!payload.subscription?.endpoint) {
    const nextRetryDelayMs = calculateNextRetryDelay(payload.attempt + 1);
    return {
      success: false,
      expired: false,
      attempt: payload.attempt,
      nextRetryDelayMs,
      deliveredText,
    };
  }

  const sendFn =
    options?.sendNotification ??
    ((sub: PushSubscriptionData, body: string) => webpush.sendNotification(sub, body));

  try {
    await sendFn(
      payload.subscription,
      JSON.stringify({
        title: payload.title,
        body: deliveredText,
        projectCode: payload.projectCode,
        inAppNotificationId: payload.inAppNotificationId,
      })
    );

    return {
      success: true,
      expired: false,
      attempt: payload.attempt,
      nextRetryDelayMs: null,
      deliveredText,
    };
  } catch (err: any) {
    const statusCode = err?.statusCode ?? err?.status;
    if (statusCode === 410 || statusCode === 404) {
      await options?.onExpiredSubscription?.(payload.recipientId, payload.subscription.endpoint);
      return {
        success: false,
        expired: true,
        attempt: payload.attempt,
        nextRetryDelayMs: null,
        deliveredText,
      };
    }

    if (options?.throwOnTransientError) {
      throw err;
    }

    const nextAttempt = payload.attempt + 1;
    const nextRetryDelayMs = calculateNextRetryDelay(nextAttempt);

    return {
      success: false,
      expired: false,
      attempt: payload.attempt,
      nextRetryDelayMs,
      deliveredText,
    };
  }
}
