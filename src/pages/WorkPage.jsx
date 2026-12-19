import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  CalendarDays,
  ChartColumn,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock,
  Coins,
  Info,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Wallet,
} from 'lucide-react';
import { api, apiDelete } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import {
  addMonthsToMonth,
  currentMonthLocal,
  formatDateLong,
  formatDuration,
  formatMoney,
  formatSmartMoney,
  monthLabel,
  parseDate,
  pluralize,
} from '../format.js';
import { ConfirmDialog } from '../components/ConfirmDialog.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { Skeleton } from '../components/Loaders.jsx';
import { RateModal } from '../components/RateModal.jsx';
import { WorkEntryModal } from '../components/WorkEntryModal.jsx';

const WEEKDAYS_SHORT = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

function workDaysWord(count) {
  return pluralize(count, 'рабочий день', 'рабочих дня', 'рабочих дней');
}

function dayBadge(dateStr) {
  const date = parseDate(dateStr);
  const month = new Intl.DateTimeFormat('ru-RU', { month: 'short' }).format(date).replace('.', '');
  return {
    day: date.getDate(),
    caption: `${month}, ${WEEKDAYS_SHORT[date.getDay()]}`,
  };
}

function WorkTooltip({ active, payload, currency }) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-title">{formatDateLong(point.date, { year: false })}</p>
      <div className="chart-tooltip-row">
        <span>Отработано</span>
        <strong>{formatDuration(point.minutes)}</strong>
      </div>
      {point.earnings !== null ? (
        <div className="chart-tooltip-row">
          <span>Заработок</span>
          <strong>{formatSmartMoney(point.earnings, currency)}</strong>
        </div>
      ) : null}
    </div>
  );
}

function WorkSkeleton() {
  return (
    <div className="dashboard-skeleton" role="status" aria-label="Загрузка данных о работе">
      <div className="summary-grid work-summary-grid">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="card skeleton-summary-card">
            <Skeleton width="48%" height={14} />
            <Skeleton width="72%" height={32} style={{ marginTop: 20 }} />
            <Skeleton width="88%" height={12} style={{ marginTop: 22 }} />
          </div>
        ))}
      </div>
      <div className="work-columns">
        <div className="card skeleton-panel">
          <Skeleton width="38%" height={18} />
          <Skeleton width="100%" height={260} radius={16} style={{ marginTop: 24 }} />
        </div>
        <div className="card skeleton-panel">
          <Skeleton width="46%" height={18} />
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} width="100%" height={58} radius={14} style={{ marginTop: 14 }} />
          ))}
        </div>
      </div>
    </div>
  );
}

export function WorkPage() {
  const { user } = useAuth();
  const toast = useToast();
  const currency = user.currency;
  const currentMonth = currentMonthLocal();

  const [month, setMonth] = useState(currentMonth);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [entryModal, setEntryModal] = useState({ open: false, entry: null });
  const [rateModalOpen, setRateModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!data) setLoading(true);
    api(`/work?month=${month}`)
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setError('');
      })
      .catch((requestError) => {
        if (cancelled) return;
        setError(requestError.message || 'Не удалось загрузить данные о работе. Попробуйте ещё раз.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, reloadKey]);

  const refresh = useCallback(() => setReloadKey((value) => value + 1), []);

  const changeMonth = (delta) => {
    const next = addMonthsToMonth(month, delta);
    if (next > currentMonth) return;
    setData(null);
    setLoading(true);
    setError('');
    setMonth(next);
  };

  const openCreate = () => setEntryModal({ open: true, entry: null });
  const openEdit = (entry) => setEntryModal({ open: true, entry });
  const closeEntryModal = () => setEntryModal({ open: false, entry: null });

  const handleEntrySaved = (entry, mode) => {
    closeEntryModal();
    toast.success(mode === 'created' ? 'Рабочий день добавлен' : 'Запись обновлена');
    const targetMonth = entry.date.slice(0, 7);
    if (targetMonth !== month) {
      setData(null);
      setLoading(true);
      setError('');
      setMonth(targetMonth);
    } else {
      refresh();
    }
  };

  const handleRateSaved = () => {
    setRateModalOpen(false);
    toast.success('Ставка сохранена. Заработок пересчитан.');
    refresh();
  };

  const handleDeleteEntry = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await apiDelete(`/work/entries/${deleteTarget.id}`);
      setDeleteTarget(null);
      toast.success('Запись удалена. Итоги месяца пересчитаны.');
      refresh();
    } catch (requestError) {
      toast.error(requestError.message || 'Не удалось удалить запись.');
    } finally {
      setDeleting(false);
    }
  };

  const entries = data?.entries ?? [];
  const summary = data?.summary ?? null;
  const hourlyRate = data?.hourlyRate ?? null;

  const chartData = useMemo(
    () =>
      [...(data?.entries ?? [])]
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((entry) => ({
          day: String(parseDate(entry.date).getDate()),
          date: entry.date,
          minutes: entry.minutes,
          hours: Math.round((entry.minutes / 60) * 100) / 100,
          earnings: entry.earnings,
        })),
    [data?.entries],
  );

  const hasEntries = entries.length > 0;
  const monthName = monthLabel(month).replace(/\s*г\.$/, '');

  return (
    <div className="page work-page">
      <header className="page-head">
        <div className="page-head-text">
          <h1 className="page-title">Работа</h1>
          <p className="page-subtitle">
            Отмечайте отработанные часы за каждый день — заработок посчитается автоматически по вашей ставке за час.
          </p>
        </div>
        <div className="page-head-actions">
          <div className="month-switcher" role="group" aria-label="Выбор месяца">
            <button type="button" className="icon-btn" onClick={() => changeMonth(-1)} aria-label="Предыдущий месяц">
              <ChevronLeft size={18} />
            </button>
            <span className="month-switcher-label" aria-live="polite">
              {monthName}
            </span>
            <button
              type="button"
              className="icon-btn"
              onClick={() => changeMonth(1)}
              disabled={month >= currentMonth}
              aria-label="Следующий месяц"
            >
              <ChevronRight size={18} />
            </button>
          </div>
          <button type="button" className="btn btn--primary" onClick={openCreate}>
            <Plus size={18} aria-hidden="true" />
            Добавить день
          </button>
        </div>
      </header>

      {error && data ? (
        <div className="form-alert form-alert--error inline-alert" role="alert">
          <CircleAlert size={18} aria-hidden="true" />
          <span>{error}</span>
          <button type="button" className="btn btn--secondary btn--sm" onClick={refresh}>
            <RefreshCw size={15} aria-hidden="true" />
            Повторить
          </button>
        </div>
      ) : null}

      {!data && loading ? <WorkSkeleton /> : null}

      {!data && !loading && error ? (
        <div className="card state-card">
          <span className="state-card-icon state-card-icon--error" aria-hidden="true">
            <CircleAlert size={28} />
          </span>
          <h2>Не удалось загрузить данные о работе</h2>
          <p>{error}</p>
          <button type="button" className="btn btn--primary" onClick={refresh}>
            <RefreshCw size={17} aria-hidden="true" />
            Попробовать снова
          </button>
        </div>
      ) : null}

      {data && summary ? (
        <div className="dashboard-content work-content">
          {hourlyRate === null ? (
            <div className="card work-rate-banner">
              <span className="work-rate-banner-icon" aria-hidden="true">
                <Coins size={21} />
              </span>
              <div className="work-rate-banner-text">
                <strong>Укажите ставку за час</strong>
                <p>Часы уже можно записывать. Как только сохраните ставку, заработок посчитается за весь месяц автоматически.</p>
              </div>
              <button type="button" className="btn btn--primary btn--sm" onClick={() => setRateModalOpen(true)}>
                <Pencil size={15} aria-hidden="true" />
                Указать ставку
              </button>
            </div>
          ) : null}

          <section className="summary-grid work-summary-grid" aria-label="Итоги работы за месяц">
            <article className="card balance-card work-earnings-card">
              <div className="balance-card-head">
                <div>
                  <span className="balance-label">Заработок за месяц</span>
                  <span className="balance-caption">{monthName}</span>
                </div>
                <span className="balance-icon" aria-hidden="true">
                  <Wallet size={20} />
                </span>
              </div>
              <div className="balance-value">
                {hourlyRate !== null && summary.earnings !== null ? formatMoney(summary.earnings, currency) : '—'}
              </div>
              <p className="work-earnings-note">
                {hourlyRate !== null
                  ? `Ставка ${formatSmartMoney(hourlyRate, currency)} в час`
                  : 'Укажите ставку за час, чтобы увидеть заработок'}
              </p>
              <div className="work-earnings-foot">
                <span className="balance-account-chip">
                  <Clock size={12} aria-hidden="true" />
                  {formatDuration(summary.totalMinutes)}
                </span>
                <span className="balance-account-chip">
                  <CalendarDays size={12} aria-hidden="true" />
                  {summary.workDays} {workDaysWord(summary.workDays)}
                </span>
              </div>
            </article>

            <article className="card metric-card">
              <div className="metric-top">
                <span className="metric-label">Отработано часов</span>
                <span className="metric-icon metric-icon--income" aria-hidden="true">
                  <Clock size={19} />
                </span>
              </div>
              <div className="metric-value">{formatDuration(summary.totalMinutes)}</div>
              <div className="metric-footer">
                <span className="metric-footnote">
                  {summary.workDays > 0
                    ? `${summary.workDays} ${workDaysWord(summary.workDays)} за месяц`
                    : 'Пока нет записей за этот месяц'}
                </span>
              </div>
            </article>

            <article className="card metric-card">
              <div className="metric-top">
                <span className="metric-label">В среднем за рабочий день</span>
                <span className="metric-icon metric-icon--expense" aria-hidden="true">
                  <ChartColumn size={19} />
                </span>
              </div>
              <div className="metric-value">{summary.workDays > 0 ? formatDuration(summary.avgMinutesPerDay) : '—'}</div>
              <div className="metric-footer">
                <span className="metric-footnote">
                  {summary.workDays > 0 && summary.avgEarningsPerDay !== null
                    ? `≈ ${formatSmartMoney(summary.avgEarningsPerDay, currency)} в день`
                    : summary.workDays > 0
                      ? 'Заработок появится после указания ставки'
                      : 'Добавьте рабочие дни, чтобы увидеть среднее'}
                </span>
              </div>
            </article>

            <article className="card metric-card work-rate-card">
              <div className="metric-top">
                <span className="metric-label">Ставка за час</span>
                <span className="metric-icon metric-icon--rate" aria-hidden="true">
                  <Coins size={19} />
                </span>
              </div>
              <div className={`metric-value ${hourlyRate === null ? 'metric-value--muted' : ''}`}>
                {hourlyRate !== null ? formatSmartMoney(hourlyRate, currency) : 'Не задана'}
              </div>
              <div className="metric-footer work-rate-footer">
                <span className="metric-footnote">{hourlyRate !== null ? 'Общая для всех рабочих дней' : 'Нужна для расчёта заработка'}</span>
                <button type="button" className="btn btn--secondary btn--sm" onClick={() => setRateModalOpen(true)}>
                  <Pencil size={14} aria-hidden="true" />
                  {hourlyRate !== null ? 'Изменить' : 'Указать ставку'}
                </button>
              </div>
            </article>
          </section>

          <div className="work-columns">
            <section className="card panel-card work-chart-card">
              <div className="panel-head">
                <div>
                  <h2 className="panel-title">Отработанные часы по дням</h2>
                  <p className="panel-subtitle">Сколько часов вышло в каждый рабочий день месяца</p>
                </div>
                {hasEntries ? (
                  <span className="percent-pill">
                    {summary.workDays} {workDaysWord(summary.workDays)}
                  </span>
                ) : null}
              </div>
              {hasEntries ? (
                <div className="chart-box" style={{ height: 286 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 10, right: 6, left: -14, bottom: 0 }} barCategoryGap="26%">
                      <CartesianGrid vertical={false} stroke="#e8ede9" strokeDasharray="4 5" />
                      <XAxis
                        dataKey="day"
                        tickLine={false}
                        axisLine={false}
                        tick={{ fill: '#78877f', fontSize: 12 }}
                        dy={8}
                        interval="preserveStartEnd"
                        minTickGap={4}
                      />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        width={50}
                        tick={{ fill: '#8b9892', fontSize: 11 }}
                        tickFormatter={(value) => `${String(value).replace('.', ',')} ч`}
                        tickCount={5}
                      />
                      <Tooltip cursor={{ fill: 'rgba(15, 42, 35, 0.045)', radius: 8 }} content={<WorkTooltip currency={currency} />} />
                      <Bar dataKey="hours" name="Часы" fill="#1d7a5f" radius={[7, 7, 3, 3]} maxBarSize={26} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyState
                  compact
                  icon={ChartColumn}
                  title="Пока нет отработанных дней"
                  text="Добавьте первый рабочий день — здесь появится график по часам за месяц."
                  action={
                    <button type="button" className="btn btn--primary btn--sm" onClick={openCreate}>
                      <Plus size={16} aria-hidden="true" />
                      Добавить день
                    </button>
                  }
                />
              )}
            </section>

            <section className="card panel-card work-entries-card">
              <div className="panel-head">
                <div>
                  <h2 className="panel-title">Рабочие дни</h2>
                  <p className="panel-subtitle">
                    {hasEntries
                      ? `${summary.workDays} ${workDaysWord(summary.workDays)} · ${formatDuration(summary.totalMinutes)}`
                      : 'Здесь появится список отработанных дней'}
                  </p>
                </div>
              </div>
              {hasEntries ? (
                <div className="work-entry-list">
                  {entries.map((entry) => {
                    const badge = dayBadge(entry.date);
                    return (
                      <div key={entry.id} className="work-entry">
                        <div className="work-date-badge" aria-hidden="true">
                          <strong>{badge.day}</strong>
                          <span>{badge.caption}</span>
                        </div>
                        <div className="work-entry-main">
                          <strong>{formatDuration(entry.minutes)}</strong>
                          <span title={entry.note || 'Рабочий день'}>{entry.note || 'Рабочий день'}</span>
                        </div>
                        <div className="work-entry-pay">
                          <strong>{entry.earnings !== null ? formatSmartMoney(entry.earnings, currency) : '—'}</strong>
                          <span>{entry.earnings !== null ? 'за день' : 'нет ставки'}</span>
                        </div>
                        <div className="row-actions">
                          <button
                            type="button"
                            className="icon-btn icon-btn--sm"
                            onClick={() => openEdit(entry)}
                            aria-label={`Редактировать запись за ${formatDateLong(entry.date)}`}
                            title="Редактировать"
                          >
                            <Pencil size={16} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn icon-btn--sm icon-btn--danger"
                            onClick={() => setDeleteTarget(entry)}
                            aria-label={`Удалить запись за ${formatDateLong(entry.date)}`}
                            title="Удалить"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <EmptyState
                  compact
                  icon={CalendarDays}
                  title="Записей пока нет"
                  text="Добавьте рабочий день, чтобы учитывать часы и считать заработок по ставке."
                  action={
                    <button type="button" className="btn btn--primary btn--sm" onClick={openCreate}>
                      <Plus size={16} aria-hidden="true" />
                      Добавить день
                    </button>
                  }
                />
              )}
            </section>
          </div>

          <div className="info-note work-note">
            <span className="info-note-icon" aria-hidden="true">
              <Info size={18} />
            </span>
            <p>
              Формула: отработанные часы × ставка за час. Часы можно вводить как 8, 7,5 или 7:30 — например, 7:30 означает
              7 часов 30 минут. Заработок здесь — это расчёт для контроля; в операции по счёту он автоматически не добавляется.
            </p>
          </div>

          <WorkEntryModal
            open={entryModal.open}
            onClose={closeEntryModal}
            entry={entryModal.entry}
            hourlyRate={hourlyRate}
            onSaved={handleEntrySaved}
          />
          <RateModal
            open={rateModalOpen}
            onClose={() => setRateModalOpen(false)}
            hourlyRate={hourlyRate}
            onSaved={handleRateSaved}
          />
          <ConfirmDialog
            open={Boolean(deleteTarget)}
            onClose={() => {
              if (!deleting) setDeleteTarget(null);
            }}
            onConfirm={handleDeleteEntry}
            title="Удалить рабочий день?"
            description={
              deleteTarget
                ? `Запись за ${formatDateLong(deleteTarget.date)} (${formatDuration(deleteTarget.minutes)}) будет удалена. Итоги месяца пересчитаются.`
                : ''
            }
            confirmLabel="Удалить запись"
            loading={deleting}
          />
        </div>
      ) : null}
    </div>
  );
}
