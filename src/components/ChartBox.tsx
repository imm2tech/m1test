import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { ResponsiveContainer } from 'recharts';

/**
 * กรอบกราฟที่รอให้กล่องมีขนาดจริงก่อนค่อย render กราฟ
 * กัน warning ของ Recharts "width(0) and height(0) of chart should be greater than 0"
 * ซึ่งเกิดตอนกราฟถูก render ในจังหวะที่กล่องครอบยังวัดขนาดไม่ได้ (เช่น เพิ่งสลับหน้า/แท็บ)
 */
export function ChartBox({
  className,
  children,
}: {
  className?: string;
  children: ReactElement;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) setReady(true);
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className={`min-w-0 ${className ?? ''}`}>
      {ready ? (
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      ) : null}
    </div>
  );
}
