import { useRef, useState, type PointerEvent } from 'react';

export interface SignatureValue { image: string; method: 'drawn' | 'uploaded'; }

export default function SignaturePad({ onChange, disabled }: { onChange: (signature: SignatureValue | null) => void; disabled?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [error, setError] = useState('');
  const position = (event: PointerEvent<HTMLCanvasElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: (event.clientX - bounds.left) * 600 / bounds.width, y: (event.clientY - bounds.top) * 200 / bounds.height };
  };
  const clear = () => { canvas.current?.getContext('2d')?.clearRect(0, 0, 600, 200); onChange(null); setError(''); };
  const finish = () => {
    if (!drawing.current) return;
    drawing.current = false;
    onChange({ image: canvas.current!.toDataURL('image/png'), method: 'drawn' });
  };
  const upload = (file?: File) => {
    if (!file || disabled) return;
    setError('');
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || !file.size || file.size > 2 * 1024 * 1024) { setError('Choose a PNG, JPEG or WebP signature image up to 2 MB.'); return; }
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      const ctx = canvas.current?.getContext('2d');
      if (!ctx) return;
      const ratio = Math.min(600 / image.width, 200 / image.height, 1);
      ctx.clearRect(0, 0, 600, 200);
      ctx.drawImage(image, (600 - image.width * ratio) / 2, (200 - image.height * ratio) / 2, image.width * ratio, image.height * ratio);
      const result = canvas.current!.toDataURL('image/png');
      if (result.length > 262144) { clear(); setError('The signature is too detailed. Use a simpler signature image.'); return; }
      onChange({ image: result, method: 'uploaded' });
    };
    image.onerror = () => { URL.revokeObjectURL(url); setError('This image could not be read. Choose another signature image.'); };
    image.src = url;
  };
  return <fieldset disabled={disabled} className="space-y-2 min-w-0"><legend className="label">Draw your signature or upload a signature image</legend>
    <canvas ref={canvas} width={600} height={200} role="img" aria-label="Signature drawing area; alternatively upload a signature image below" className="block w-full max-w-xl aspect-[3/1] bg-white border border-slate-300 rounded-lg touch-none" onPointerDown={event => { if (disabled) return; event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); const ctx = event.currentTarget.getContext('2d'); if (!ctx) return; const point = position(event); ctx.beginPath(); ctx.moveTo(point.x, point.y); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 2.5; ctx.strokeStyle = '#17222d'; ctx.lineTo(point.x + 0.1, point.y + 0.1); ctx.stroke(); drawing.current = true; }} onPointerMove={event => { if (!drawing.current || disabled) return; event.preventDefault(); const point = position(event); const ctx = event.currentTarget.getContext('2d')!; ctx.lineTo(point.x, point.y); ctx.stroke(); }} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish} />
    <div className="flex flex-wrap items-center gap-2"><button type="button" className="btn-secondary" onClick={clear}>Clear signature</button><label className="btn-secondary cursor-pointer">Upload signature<input type="file" className="sr-only" accept="image/png,image/jpeg,image/webp" onChange={event => { upload(event.target.files?.[0]); event.target.value = ''; }} /></label></div>
    <p className="text-xs text-slate-500">PNG, JPEG or WebP · maximum 2 MB. Your account identity and signing time will be recorded automatically.</p>
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
  </fieldset>;
}
