import React, { useState, useEffect } from 'react';
import { MonthYear, SchedulePublishConfig, SchedulePublishPeriodType } from '../types';
import { Icon } from './Icon';

interface PrintPeriodModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentMY: MonthYear;
  initialConfig: SchedulePublishConfig;
  onConfirmPrint: (config: SchedulePublishConfig) => void;
  onDownloadImage?: (config: SchedulePublishConfig, format: 'png' | 'jpg') => Promise<void> | void;
}

const MONTH_NAMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

export const PrintPeriodModal: React.FC<PrintPeriodModalProps> = ({
  isOpen,
  onClose,
  currentMY,
  initialConfig,
  onConfirmPrint,
  onDownloadImage,
}) => {
  const daysInMonth = new Date(currentMY.year, currentMY.month + 1, 0).getDate();
  const initialPdfType: SchedulePublishPeriodType =
    initialConfig.periodType === 'q1' ||
    initialConfig.periodType === 'q2' ||
    initialConfig.periodType === 'custom_range'
      ? initialConfig.periodType
      : 'full_month';

  const [periodType, setPeriodType] = useState<SchedulePublishPeriodType>(initialPdfType);
  const [startDay, setStartDay] = useState<number>(initialConfig.startDay || 1);
  const [endDay, setEndDay] = useState<number>(initialConfig.endDay || daysInMonth);
  const [exportingFormat, setExportingFormat] = useState<'png' | 'jpg' | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const validType: SchedulePublishPeriodType =
      initialConfig.periodType === 'q1' ||
      initialConfig.periodType === 'q2' ||
      initialConfig.periodType === 'custom_range'
        ? initialConfig.periodType
        : 'full_month';
    setPeriodType(validType);
    setStartDay(Math.min(Math.max(1, initialConfig.startDay || 1), daysInMonth));
    setEndDay(Math.min(Math.max(1, initialConfig.endDay || daysInMonth), daysInMonth));
  }, [isOpen, initialConfig, daysInMonth]);

  if (!isOpen) return null;

  const buildSelectedConfig = (): SchedulePublishConfig => {
    const s = Math.min(startDay, endDay);
    const e = Math.max(startDay, endDay);
    return {
      periodType,
      startDay: periodType === 'custom_range' ? s : undefined,
      endDay: periodType === 'custom_range' ? e : undefined,
    };
  };

  const handleConfirm = () => {
    onConfirmPrint(buildSelectedConfig());
  };

  const handleDownloadGradeImage = async (format: 'png' | 'jpg') => {
    if (!onDownloadImage || exportingFormat) return;
    setExportingFormat(format);
    try {
      await onDownloadImage(buildSelectedConfig(), format);
    } finally {
      setExportingFormat(null);
    }
  };

  return (
    <div className="fixed inset-0 z-[160] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in no-print print:hidden">
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-zinc-900 rounded-3xl max-w-lg w-full shadow-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between bg-zinc-50/60 dark:bg-zinc-800/40">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center">
              <Icon name="print" className="text-xl" />
            </div>
            <div>
              <h3 className="text-base font-black uppercase text-zinc-900 dark:text-zinc-100">
                Divulgar Escala em PDF / Impressão
              </h3>
              <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                {MONTH_NAMES[currentMY.month]} de {currentMY.year} • Escolha o período que será exibido na grade oficial
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
            aria-label="Fechar"
          >
            <Icon name="close" className="text-base" />
          </button>
        </div>

        {/* Options */}
        <div className="p-6 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {[
              {
                id: 'full_month' as const,
                title: 'Mês Completo',
                desc: `Dia 01 ao dia ${daysInMonth}`,
                icon: 'calendar_month',
              },
              {
                id: 'q1' as const,
                title: '1ª Quinzena',
                desc: 'Dia 01 até dia 15',
                icon: 'first_page',
              },
              {
                id: 'q2' as const,
                title: '2ª Quinzena',
                desc: `Dia 16 até dia ${daysInMonth}`,
                icon: 'last_page',
              },
              {
                id: 'custom_range' as const,
                title: 'Período Específico',
                desc: 'Escolher dia inicial e final',
                icon: 'date_range',
              },
            ].map((opt) => {
              const active = periodType === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPeriodType(opt.id)}
                  className={`p-3.5 rounded-2xl border text-left transition-all flex items-start gap-3 cursor-pointer ${
                    active
                      ? 'bg-orange-50 dark:bg-orange-950/35 border-orange-500 ring-2 ring-orange-500/20 shadow-xs'
                      : 'bg-zinc-50/70 dark:bg-zinc-800/40 border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                      active
                        ? 'bg-orange-500 text-white'
                        : 'bg-zinc-200/70 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    <Icon name={opt.icon} className="text-base" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-xs font-black uppercase text-zinc-900 dark:text-zinc-100 block">
                      {opt.title}
                    </span>
                    <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 block mt-0.5">
                      {opt.desc}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {periodType === 'custom_range' && (
            <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700 grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-zinc-500 mb-1">
                  Dia Inicial
                </label>
                <input
                  type="number"
                  min={1}
                  max={daysInMonth}
                  value={startDay}
                  onChange={(e) => setStartDay(Math.min(daysInMonth, Math.max(1, parseInt(e.target.value, 10) || 1)))}
                  className="w-full px-3 py-1.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 text-xs font-black text-zinc-900 dark:text-zinc-100 outline-none focus:border-orange-500"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase tracking-wider text-zinc-500 mb-1">
                  Dia Final
                </label>
                <input
                  type="number"
                  min={1}
                  max={daysInMonth}
                  value={endDay}
                  onChange={(e) => setEndDay(Math.min(daysInMonth, Math.max(1, parseInt(e.target.value, 10) || daysInMonth)))}
                  className="w-full px-3 py-1.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 text-xs font-black text-zinc-900 dark:text-zinc-100 outline-none focus:border-orange-500"
                />
              </div>
            </div>
          )}

          {onDownloadImage && (
            <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-800 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-black uppercase tracking-wider text-zinc-700 dark:text-zinc-200">
                  Grade Avulsa (Página 1 em Alta Qualidade)
                </span>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300">
                  Ultra HD
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  data-testid="download-grade-png-btn"
                  disabled={exportingFormat !== null}
                  onClick={() => void handleDownloadGradeImage('png')}
                  className="px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 hover:border-orange-500 dark:hover:border-orange-500 text-zinc-800 dark:text-zinc-100 text-xs font-black uppercase tracking-wide flex items-center justify-center gap-1.5 shadow-2xs transition-all cursor-pointer disabled:opacity-50 disabled:cursor-wait"
                >
                  <Icon name="image" className="text-sm text-orange-500" />
                  <span>{exportingFormat === 'png' ? 'Gerando PNG…' : 'Baixar PNG'}</span>
                </button>
                <button
                  type="button"
                  data-testid="download-grade-jpg-btn"
                  disabled={exportingFormat !== null}
                  onClick={() => void handleDownloadGradeImage('jpg')}
                  className="px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 hover:border-orange-500 dark:hover:border-orange-500 text-zinc-800 dark:text-zinc-100 text-xs font-black uppercase tracking-wide flex items-center justify-center gap-1.5 shadow-2xs transition-all cursor-pointer disabled:opacity-50 disabled:cursor-wait"
                >
                  <Icon name="photo_camera" className="text-sm text-orange-500" />
                  <span>{exportingFormat === 'jpg' ? 'Gerando JPG…' : 'Baixar JPG'}</span>
                </button>
              </div>
            </div>
          )}

          <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-900/40 rounded-xl px-3 py-2">
            💡 Para gerar cartões individuais em PNG por <strong>Quinzena</strong>, <strong>Semana 5x2</strong> ou <strong>Mensal 5x2 (Seg–Dom)</strong>, acesse a aba <strong>Análise</strong> no topo.
          </p>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-800/30 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className="px-5 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
          >
            <Icon name="print" className="text-sm" />
            <span>Imprimir / Salvar PDF</span>
          </button>
        </div>
      </div>
    </div>
  );
};
