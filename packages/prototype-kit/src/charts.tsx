import React, { useEffect, useRef } from "react";
import * as echarts from "echarts";

export * from "recharts";
export { echarts };

export function EChartBox({
  option,
  className = "",
  style
}: {
  option: echarts.EChartsOption;
  className?: string;
  style?: React.CSSProperties;
}) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const chart = echarts.init(el, undefined, { renderer: "svg" });
    chart.setOption(option);

    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(el);

    return () => {
      observer.disconnect();
      chart.dispose();
    };
  }, [option]);

  return <div ref={containerRef} className={className} style={{ width: "100%", height: 280, ...style }} />;
}
