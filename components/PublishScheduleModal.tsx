import React, { useState, useEffect } from 'react';
import { MonthYear } from '../types';
import { Icon } from './Icon';
import { PublishPeriodSelection, TeamPublishPeriodMode } from '../src/engine/config/publish-periods';

interface PublishScheduleModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentMY: MonthYear;
  initialSelection: PublishPeriodSelection;
  onConfirmPrint: (selection: PublishPeriodSelection) => void;
}

const MONTH_NAMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

export const PublishScheduleModal: React.FC<PublishScheduleModalProps> = ({
  isOpen,
  onClose,
  currentMY,
  initialSelection,
  onConfirmPrint,
}) => {
  const daysInMonth = new Date(currentMY.year, currentMY.month + 1, 0).getDate();
  const [mode, setMode] = useState<TeamPublishPeriodMode>('full_month');
  const [customStart, setCustomStart] = useState<number>(1);
  const [customEnd, setCustomEnd] = useState<number>(daysInMonth);

  useEffect(() => {
    if (!isOpen) return;
    const validMode: TeamPublishPeriodMode =
      initialSelection.mode === 'first_half' ||
      initialSelection.mode === 'second_half' ||
      initialSelection.mode === 'custom'
        ? initialSelection.mode
        : 'full_month';
    setMode(validMode);
    setCustomStart(initialSelection.customStartDay || 1);
    setCustomEnd(Math.min(daysInMonth, initialSelection.customEndDay || daysInMonth));
  }, [isOpen, initialSelection, daysInMonth]);

  if (!isOpen) return null;

  const options: Array<{
    id: TeamPublishPeriodMode;
    title: string;
    subtitle: string;
    icon: string;
  }> = [
    {
      id: 'full_month',
      title: `Mês Completo (01 a ${daysInMonth})`,
      subtitle: 'Grade integral do mês para fixação oficial no mural',
      icon: 'calendar_month',
    },
    {
      id: 'first_half',
      title: '1ª Quinzena (01 a 15)',
      subtitle: 'Divulga somente os primeiros 15 dias com colunas ampliadas',
      icon: 'first_page',
    },
    {
      id: 'second_half',
      title: `2ª Quinzena (16 a ${daysInMonth})`,
      subtitle: `Divulga do dia 16 até o fim do mês (${daysInMonth - 15} dias)`,
      icon: 'last_page',
    },
    {
      id: 'custom',
      title: 'Período Personalizado',
      subtitle: 'Escolha manualmente o dia inicial e o dia final',
      icon: 'date_range',
    },
  ];

  return (
    <div className="fixed inset-0 z-[160] flex items-center justify-center p-4 bg-zinc-950/60 backdrop-blur-sm animate-fade-in no-print">
      <div className="bg-white dark:bg-zinc-900 rounded-3xl max-w-md w-full shadow-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between bg-zinc-50/60 dark:bg-zinc-800/40">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center">
              <Icon name="print" className="text-xl" />
            </div>
            <div>
              <h3 className="text-sm font-black uppercase tracking-tight text-zinc-900 dark:text-zinc-100">
                Divulgar Escala Oficial (PDF)
              </h3>
              <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                {MONTH_NAMES[currentMY.month]} de {currentMY.year} • Escolha o período
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
            aria-label="Fechar modal de impressão"
          >
            <Icon name="close" className="text-base" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-2.5">
          {options.map(opt => {
            const active = mode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMode(opt.id)}
                className={`w-full text-left p-3.5 rounded-2xl border transition-all flex items-center gap-3 cursor-pointer ${
                  active
                    ? 'bg-orange-50 dark:bg-orange-950/30 border-orange-500 ring-1 ring-orange-500/40 shadow-xs'
                    : 'bg-zinc-50/60 dark:bg-zinc-800/40 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
              >
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  active
                    ? 'bg-orange-500 text-white'
                    : 'bg-white dark:bg-zinc-900 text-zinc-500 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-700'
                }`}>
                  <Icon name={opt.icon} className="text-lg" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-black uppercase text-zinc-900 dark:text-zinc-100">
                    {opt.title}
                  </div>
                  <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 leading-snug mt-0.5">
                    {opt.subtitle}
                  </div>
                </div>
                <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                  active ? 'border-orange-500 bg-orange-500' : 'border-zinc-300 dark:border-zinc-600'
                }`}>
                  {active && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                </div>
              </button>
            );
          })}

          {mode === 'custom' && (
            <div className="grid grid-cols-2 gap-3 p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 mt-1">
              <div>
                <label className="block text-[10px] font-black uppercase text-zinc-500 dark:text-zinc-400 mb-1">
                  Dia Inicial
                </label>
                <input
                  type="number"
                  min={1}
                  max={daysInMonth}
                  value={customStart}
                  onChange={(e) => setCustomStart(Math.max(1, Math.min(daysInMonth, Number(e.target.value) || 1)))}
                  className="w-full px-3 py-1.5 rounded-xl border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 text-xs font-black text-zinc-900 dark:text-zinc-100"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black uppercase text-zinc-500 dark:text-zinc-400 mb-1">
                  Dia Final
                </label>
                <input
                  type="number"
                  min={1}
                  max={daysInMonth}
                  value={customEnd}
                  onChange={(e) => setCustomEnd(Math.max(1, Math.min(daysInMonth, Number(e.target.value) || daysInMonth)))}
                  className="w-full px-3 py-1.5 rounded-xl border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-900 text-xs font-black text-zinc-900 dark:text-zinc-100"
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-800/40 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() =>
              onConfirmPrint({
                mode,
                customStartDay: Math.min(customStart, customEnd),
                customEndDay: Math.max(customStart, customEnd),
              })
            }
            className="px-5 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-black uppercase tracking-wider shadow-sm flex items-center gap-1.5 transition-all cursor-pointer"
          >
            <Icon name="print" className="text-sm" />
            <span>Gerar PDF / Imprimir</span>
          </button>
        </div>
      </div>
    </div>
  );
};
