import type { PaymentEnvironment } from '../types/models';

declare global {
  interface Window {
    Cashfree?: (options: { mode: PaymentEnvironment }) => {
      checkout: (options: {
        paymentSessionId: string;
        redirectTarget?: '_self' | '_blank' | '_modal';
      }) => Promise<{
        error?: { message?: string };
        redirect?: boolean;
        paymentDetails?: { paymentMessage?: string };
      }>;
    };
  }
}

const CASHFREE_JS_SDK_URL = 'https://sdk.cashfree.com/js/v3/cashfree.js';

let sdkPromise: Promise<void> | null = null;

function loadCashfreeSdk(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Cashfree SDK requires a browser window.'));
  }
  if (window.Cashfree) {
    return Promise.resolve();
  }
  if (sdkPromise) {
    return sdkPromise;
  }

  sdkPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${CASHFREE_JS_SDK_URL}"]`,
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => reject(new Error('Could not load Cashfree hosted checkout SDK.')),
        { once: true },
      );
      return;
    }

    const script = document.createElement('script');
    script.src = CASHFREE_JS_SDK_URL;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      sdkPromise = null;
      reject(new Error('Could not load Cashfree hosted checkout SDK.'));
    };
    document.head.appendChild(script);
  });

  return sdkPromise;
}

/**
 * Opens Cashfree Hosted Checkout using ONLY the server-issued client-safe `paymentSessionId`.
 * No merchant secrets ever exist on the frontend.
 */
export async function launchCashfreeHostedCheckout(params: {
  paymentSessionId: string;
  environment: PaymentEnvironment;
}): Promise<{
  outcome: 'redirected' | 'closed' | 'error';
  message?: string;
}> {
  await loadCashfreeSdk();
  if (!window.Cashfree) {
    throw new Error('Cashfree checkout SDK did not initialize.');
  }

  const cashfree = window.Cashfree({ mode: params.environment });
  const result = await cashfree.checkout({
    paymentSessionId: params.paymentSessionId,
    redirectTarget: '_self',
  });

  if (result?.error) {
    return {
      outcome: 'error',
      message: result.error.message || 'Payment window could not complete.',
    };
  }
  if (result?.redirect) {
    return { outcome: 'redirected' };
  }
  return {
    outcome: 'closed',
    message: result?.paymentDetails?.paymentMessage,
  };
}
