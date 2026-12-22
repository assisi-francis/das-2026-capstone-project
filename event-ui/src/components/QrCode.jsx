import { useEffect, useRef } from 'react';
import { renderQrSvg } from '../lib/qr.js';

// Renders the vendored QR encoder's SVG inside a container without innerHTML.
export default function QrCode({ value, sizePx = 148 }) {
  const containerRef = useRef(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    container.replaceChildren();
    if (value) container.appendChild(renderQrSvg(value, { sizePx }));
  }, [value, sizePx]);

  return <div ref={containerRef} />;
}
