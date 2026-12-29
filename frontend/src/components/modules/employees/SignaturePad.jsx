import React, { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';

const WIDTH = 700;
const HEIGHT = 220;

/** A box to sign in with a finger or the mouse. `onChange` gets a PNG, or '' while it is empty. */
export default function SignaturePad({ onChange }) {
  const canvas = useRef(null);
  const last = useRef(null);
  const length = useRef(0);

  const clear = () => {
    canvas.current.getContext('2d').clearRect(0, 0, WIDTH, HEIGHT);
    length.current = 0;
    onChange('');
  };
  useEffect(() => {
    const pen = canvas.current.getContext('2d');
    Object.assign(pen, { lineWidth: 4, lineCap: 'round', lineJoin: 'round', strokeStyle: '#111827' });
  }, []);

  const pointOf = (event) => {
    const box = canvas.current.getBoundingClientRect();
    return { x: ((event.clientX - box.left) / box.width) * WIDTH, y: ((event.clientY - box.top) / box.height) * HEIGHT };
  };
  const start = (event) => {
    canvas.current.setPointerCapture(event.pointerId);
    last.current = pointOf(event);
  };
  const move = (event) => {
    if (!last.current) return;
    const to = pointOf(event);
    const pen = canvas.current.getContext('2d');
    pen.beginPath();
    pen.moveTo(last.current.x, last.current.y);
    pen.lineTo(to.x, to.y);
    pen.stroke();
    length.current += Math.hypot(to.x - last.current.x, to.y - last.current.y);
    last.current = to;
  };
  const end = () => {
    if (!last.current) return;
    last.current = null;
    // A single touch is not a signature.
    if (length.current > 60) onChange(canvas.current.toDataURL('image/png'));
  };

  return (
    <div>
      <canvas
        ref={canvas}
        width={WIDTH}
        height={HEIGHT}
        className="w-full touch-none rounded-xl border-2 border-dashed border-gray-400 bg-white"
        role="img"
        aria-label="Box for your signature"
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        data-testid="signature-pad"
      />
      <Button type="button" variant="ghost" size="sm" className="mt-1" onClick={clear}>Clear and sign again</Button>
    </div>
  );
}
