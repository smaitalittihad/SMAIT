import { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';

interface BarcodeViewProps {
  value: string;
  height?: number;
  barWidth?: number;
  lineColor?: string;
  background?: string;
  displayValue?: boolean;
  className?: string;
}

export function BarcodeView({
  value,
  height = 30,
  barWidth = 1.4,
  lineColor = '#064e3b',
  background = '#ffffff',
  displayValue = false,
  className = '',
}: BarcodeViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const cleanValue = value.trim();
    if (!canvasRef.current || !cleanValue) return;
    try {
      JsBarcode(canvasRef.current, cleanValue, {
        format: 'CODE128',
        width: barWidth,
        height,
        displayValue,
        margin: 4,
        lineColor,
        background,
      });
    } catch (err) {
      console.error('Error generating barcode:', err);
    }
  }, [value, height, barWidth, lineColor, background, displayValue]);

  return (
    <div className={`inline-flex items-center justify-center max-w-full overflow-hidden ${className}`}>
      <canvas ref={canvasRef} className="max-w-full h-auto rounded" />
    </div>
  );
}
