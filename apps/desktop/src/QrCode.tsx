// A QR code drawn in the window. Always dark on white: many scanners can't read light on dark.
import {useMemo} from 'react';
import {qrPath} from './qr';

export function QrCode({text, label}: {text: string; label: string}) {
  const {size, path} = useMemo(() => qrPath(text), [text]);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges" style={{width: 'calc(var(--spacing-10) * 5)', maxWidth: '100%', borderRadius: 'var(--radius-container)'}}>
      <rect width={size} height={size} fill="white" />
      <path d={path} fill="black" />
    </svg>
  );
}
