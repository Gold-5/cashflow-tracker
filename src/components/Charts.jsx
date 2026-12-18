import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatCompactMoney, formatCompactNumber, formatMoney, formatPercent, formatSmartMoney, monthLabel } from '../format.js';

export function CashflowLegend() {
  return (
    <div className="chart-legend" aria-label="Обозначения на графике">
      <span>
        <i className="legend-dot legend-dot--income" />
        Доходы
      </span>
      <span>
        <i className="legend-dot legend-dot--expense" />
        Расходы
      </span>
    </div>
  );
}

function CashflowTooltip({ active, payload, currency }) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-title">{monthLabel(point.month)}</p>
      <div className="chart-tooltip-row">
        <span>
          <i className="legend-dot legend-dot--income" />
          Доходы
        </span>
        <strong>{formatMoney(point.income, currency)}</strong>
      </div>
      <div className="chart-tooltip-row">
        <span>
          <i className="legend-dot legend-dot--expense" />
          Расходы
        </span>
        <strong>{formatMoney(point.expense, currency)}</strong>
      </div>
      <div className="chart-tooltip-row chart-tooltip-row--total">
        <span>Разница</span>
        <strong className={point.income - point.expense >= 0 ? 'text-income' : 'text-expense'}>
          {point.income - point.expense >= 0 ? '+' : '−'}
          {formatMoney(Math.abs(point.income - point.expense), currency)}
        </strong>
      </div>
    </div>
  );
}

export function CashflowChart({ series, currency, height = 268, fill = false }) {
  const data = series.map((item) => ({
    ...item,
    name: monthLabel(item.month, { short: true, year: false }).replace('.', ''),
  }));
  const compact = data.length > 6;
  return (
    <div className={fill ? 'chart-box chart-box--fill' : 'chart-box'} style={fill ? undefined : { height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 6, left: -2, bottom: 0 }} barGap={compact ? 3 : 5} barCategoryGap={compact ? '22%' : '28%'}>
          <CartesianGrid vertical={false} stroke="#e8ede9" strokeDasharray="4 5" />
          <XAxis
            dataKey="name"
            tickLine={false}
            axisLine={false}
            tick={{ fill: '#78877f', fontSize: 12 }}
            dy={8}
            interval={0}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={68}
            tick={{ fill: '#8b9892', fontSize: 11 }}
            tickFormatter={(value) => formatCompactNumber(value)}
          />
          <Tooltip cursor={{ fill: 'rgba(15, 42, 35, 0.045)', radius: 8 }} content={<CashflowTooltip currency={currency} />} />
          <Bar dataKey="income" name="Доходы" fill="#1d7a5f" radius={[6, 6, 2, 2]} maxBarSize={compact ? 14 : 22} isAnimationActive={false} />
          <Bar dataKey="expense" name="Расходы" fill="#eb9875" radius={[6, 6, 2, 2]} maxBarSize={compact ? 14 : 22} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function DonutTooltip({ active, payload, currency }) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0].payload;
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-title">
        <i className="legend-dot" style={{ backgroundColor: item.color }} />
        {item.label}
      </p>
      <div className="chart-tooltip-row">
        <span>Сумма</span>
        <strong>{formatSmartMoney(item.amount, currency)}</strong>
      </div>
      <div className="chart-tooltip-row">
        <span>Доля</span>
        <strong>{formatPercent(item.share, 1)}</strong>
      </div>
    </div>
  );
}

export function DonutChart({ data, total, currency, height = 224 }) {
  const single = data.length === 1;
  return (
    <div className="donut-wrap" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="amount"
            nameKey="label"
            innerRadius="68%"
            outerRadius="92%"
            paddingAngle={single ? 0 : 2}
            cornerRadius={single ? 0 : 5}
            minAngle={single ? 0 : 3}
            stroke="none"
            isAnimationActive={false}
          >
            {data.map((item) => (
              <Cell key={item.category ?? item.label} fill={item.color} />
            ))}
          </Pie>
          <Tooltip content={<DonutTooltip currency={currency} />} />
        </PieChart>
      </ResponsiveContainer>
      <div className="donut-center" aria-hidden="true">
        <span>Расходы</span>
        <strong>{formatCompactMoney(total, currency)}</strong>
      </div>
    </div>
  );
}
