import React, { useEffect, useRef } from 'react';
import Chart, { type ChartConfiguration } from 'chart.js/auto';
import { t } from '../../i18n/index.js';

interface BarChartProps {
  data: {
    date: string;
    income?: number;
    expenses?: number;
  }[];
  datasetsTitle?: string[];
  type: ChartConfiguration['type'];
}

export const BarChart: React.FC<BarChartProps> = ({ data, datasetsTitle, type }) => {
  const chartRef = useRef<HTMLCanvasElement>(null);
  const chartInstanceRef = useRef<Chart | null>(null);

  useEffect(() => {
    if (chartRef.current) {
      const ctx = chartRef.current.getContext('2d');
      if (ctx) {
        if (chartInstanceRef.current) {
          // If a chart instance already exists, destroy it
          chartInstanceRef.current.destroy();
        }

        chartInstanceRef.current = new Chart(ctx, {
          type: type as ChartConfiguration['type'],
          data: {
            labels: data.map(item => item.date),
            datasets: [
              {
                label: datasetsTitle ? datasetsTitle[0] : t('Income'),
                data: data.map(item => item.income ?? null),
              },
              {
                label: datasetsTitle ? datasetsTitle[1] : t('Expense'),
                data: data.map(item => item.expenses ?? null),
              },
            ],
          },
        });
      }
    }
  }, [data, datasetsTitle, type]);

  return <canvas className="p-10" ref={chartRef} />;
};
