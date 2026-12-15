'use client';

import { useEffect, useRef } from 'react';

export type VerificationWidget = {
  site_key: string;
  nonce: string;
  origin: string;
  action: 'login' | 'hold';
};

export default function VerificationWidgetFrame({
  widget,
  onToken,
  onError,
}: {
  widget: VerificationWidget;
  onToken: (token: string) => void;
  onError: () => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const onTokenRef = useRef(onToken);
  const onErrorRef = useRef(onError);
  onTokenRef.current = onToken;
  onErrorRef.current = onError;
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.origin !== widget.origin) return;
      if (
        event.data?.type === 'ticketflow-widget-token' &&
        typeof event.data.value === 'string' &&
        event.data.value.length > 0 &&
        event.data.value.length <= 2048
      )
        onTokenRef.current(event.data.value);
      if (event.data?.type === 'ticketflow-widget-error') onErrorRef.current();
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [widget.origin]);
  return (
    <iframe
      ref={frame}
      src={`${widget.origin}/verification-widget`}
      title="Cloudflare verification"
      sandbox="allow-scripts allow-same-origin"
      referrerPolicy="no-referrer"
      style={{ width: '100%', height: 105, border: 0 }}
      onLoad={() =>
        frame.current?.contentWindow?.postMessage(
          {
            type: 'ticketflow-widget-init',
            siteKey: widget.site_key,
            action: widget.action,
            id: widget.nonce,
          },
          widget.origin,
        )
      }
    />
  );
}
