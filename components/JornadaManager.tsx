
import React, { useState } from 'react';
import { JornadaSettings, ScheduleRulesConfig, SeasonalShiftPeriod, ShiftCoverageConfig, ShiftCoverageWeekdayOverride } from '../types';
import { DEFAULT_JORNADA_SETTINGS, DEFAULT_SCHEDULE_RULES, DEFAULT_SHIFT_COVERAGE_CONFIG } from '../src/engine/config/schedule-constants';
import { resolveRulesConfig } from '../src/engine/config/guidelines';
import { useDialog } from '../contexts/DialogContext';
import { Icon } from './Icon';

interface JornadaManagerProps {
  settings: JornadaSettings;
  onUpdate: (settings: JornadaSettings) => void;
  onClose: () => void;
  isReadOnly?: boolean;
}

export const JornadaManager: React.FC<JornadaManagerProps> = ({ 
  settings, 
  onUpdate, 
  onClose,
  isReadOnly = false 
}) => {
  const { showDialog } = useDialog();
  const [localSettings, setLocalSettings] = useState<JornadaSettings>(() => ({
    ...settings,
    rulesConfig: resolveRulesConfig(settings),
    shiftCoverage: {
      ...DEFAULT_SHIFT_COVERAGE_CONFIG,
      ...(settings.shiftCoverage || {}),
      defaultWeekday: {
        ...DEFAULT_SHIFT_COVERAGE_CONFIG.defaultWeekday,
        ...(settings.shiftCoverage?.defaultWeekday || {}),
      },
      byWeekday: {
        ...(settings.shiftCoverage?.byWeekday || {}),
      },
    },
  }));

  const shiftCoverage: ShiftCoverageConfig = localSettings.shiftCoverage || {
    ...DEFAULT_SHIFT_COVERAGE_CONFIG,
    defaultWeekday: { ...DEFAULT_SHIFT_COVERAGE_CONFIG.defaultWeekday },
    byWeekday: {},
  };

  const updateShiftCoverage = (patch: Partial<ShiftCoverageConfig>) => {
    setLocalSettings(prev => {
      const current = prev.shiftCoverage || {
        ...DEFAULT_SHIFT_COVERAGE_CONFIG,
        defaultWeekday: { ...DEFAULT_SHIFT_COVERAGE_CONFIG.defaultWeekday },
        byWeekday: {},
      };
      return {
        ...prev,
        shiftCoverage: {
          ...current,
          ...patch,
        },
      };
    });
  };

  const toggleWeekdayCoverageOverride = (dow: 0 | 1 | 2 | 3 | 4 | 5 | 6) => {
    const existing = shiftCoverage.byWeekday?.[dow];
    const nextByWeekday = { ...(shiftCoverage.byWeekday || {}) };
    if (existing && existing.enabled !== false) {
      delete nextByWeekday[dow];
    } else {
      nextByWeekday[dow] = {
        enabled: true,
        abertura: shiftCoverage.defaultWeekday.abertura,
        fechamento: shiftCoverage.defaultWeekday.fechamento,
        intermediario: shiftCoverage.defaultWeekday.intermediario ?? 0,
      };
    }
    updateShiftCoverage({ byWeekday: nextByWeekday });
  };

  const patchWeekdayCoverageOverride = (
    dow: 0 | 1 | 2 | 3 | 4 | 5 | 6,
    patch: Partial<ShiftCoverageWeekdayOverride>
  ) => {
    const current = shiftCoverage.byWeekday?.[dow] || {
      enabled: true,
      abertura: shiftCoverage.defaultWeekday.abertura,
      fechamento: shiftCoverage.defaultWeekday.fechamento,
      intermediario: 0,
    };
    updateShiftCoverage({
      byWeekday: {
        ...(shiftCoverage.byWeekday || {}),
        [dow]: { ...current, ...patch, enabled: true },
      },
    });
  };

  const handleRestoreDefaults = async () => {
    const confirmed = await showDialog({
      type: 'confirm',
      title: 'Restaurar parâmetros padrão',
      message:
        'Isto restaurará os horários oficiais 5x2 (10h às 19h24 / 12h36 às 22h, domingo 11h50 às 21h14), janelas de almoço e regras de cobertura para o padrão de fábrica. Você ainda poderá revisar antes de clicar em Salvar. Continuar?',
      confirmText: 'Restaurar padrão',
      cancelText: 'Cancelar',
    });
    if (confirmed) {
      setLocalSettings({
        ...DEFAULT_JORNADA_SETTINGS,
        rulesConfig: { ...DEFAULT_SCHEDULE_RULES },
      });
    }
  };

  const rules = localSettings.rulesConfig || DEFAULT_SCHEDULE_RULES;
  const updateRules = (patch: Partial<ScheduleRulesConfig>) => {
    setLocalSettings(prev => ({
      ...prev,
      rulesConfig: {
        ...resolveRulesConfig(prev),
        ...patch,
      },
    }));
  };

  const seasonalPeriods = localSettings.seasonalPeriods || [];

  const addSeasonalPeriod = () => {
    const year = new Date().getFullYear();
    const newPeriod: SeasonalShiftPeriod = {
      id: `seasonal-${Date.now()}`,
      name: 'Horário Especial',
      startDate: `${year}-12-18`,
      endDate: `${year}-12-24`,
      aberturaHour: '09h às 18h24',
      fechamentoHour: '13h36 às 23h',
      intermediarioHour: '',
    };
    setLocalSettings(prev => ({
      ...prev,
      seasonalPeriods: [...(prev.seasonalPeriods || []), newPeriod],
    }));
  };

  const updateSeasonalPeriod = (id: string, patch: Partial<SeasonalShiftPeriod>) => {
    setLocalSettings(prev => ({
      ...prev,
      seasonalPeriods: (prev.seasonalPeriods || []).map(p =>
        p.id === id ? { ...p, ...patch } : p
      ),
    }));
  };

  const removeSeasonalPeriod = (id: string) => {
    setLocalSettings(prev => ({
      ...prev,
      seasonalPeriods: (prev.seasonalPeriods || []).filter(p => p.id !== id),
    }));
  };

  const handleSave = () => {
    onUpdate(localSettings);
    onClose();
  };

  const updateShiftHour = (category: keyof JornadaSettings['shiftHours'], index: number, value: string) => {
    const current = localSettings.shiftHours[category] || [];
    const newHours = [...current];
    newHours[index] = value;
    setLocalSettings({
      ...localSettings,
      shiftHours: {
        ...localSettings.shiftHours,
        [category]: newHours
      }
    });
  };

  const addShiftHour = (category: keyof JornadaSettings['shiftHours']) => {
    const current = localSettings.shiftHours[category] || [];
    const defaultNewHour =
      category === 'sunday'
        ? '11h50 às 21h14'
        : category === 'holiday'
          ? '12h às 18h'
          : category === 'apprentice'
            ? '10h às 16h15'
            : '10h às 19h24';
    const newHours = [...current, defaultNewHour];
    setLocalSettings({
      ...localSettings,
      shiftHours: {
        ...localSettings.shiftHours,
        [category]: newHours
      }
    });
  };

  const removeShiftHour = (category: keyof JornadaSettings['shiftHours'], index: number) => {
    const current = localSettings.shiftHours[category] || [];
    const newHours = current.filter((_, i) => i !== index);
    setLocalSettings({
      ...localSettings,
      shiftHours: {
        ...localSettings.shiftHours,
        [category]: newHours
      }
    });
  };

  const updateLunchSlot = (category: keyof JornadaSettings['lunchRules'], index: number, value: string) => {
    if (category === 'holiday' || category === 'apprentice') {
        setLocalSettings({
            ...localSettings,
            lunchRules: { ...localSettings.lunchRules, [category]: value }
        });
        return;
    }
    const newSlots = [...(localSettings.lunchRules[category] as string[])];
    newSlots[index] = value;
    setLocalSettings({
      ...localSettings,
      lunchRules: {
        ...localSettings.lunchRules,
        [category]: newSlots
      }
    });
  };

  const addLunchSlot = (category: keyof JornadaSettings['lunchRules']) => {
    if (category === 'holiday' || category === 'apprentice') return;
    const newSlots = [...(localSettings.lunchRules[category] as string[]), '12h'];
    setLocalSettings({
      ...localSettings,
      lunchRules: {
        ...localSettings.lunchRules,
        [category]: newSlots
      }
    });
  };

  const removeLunchSlot = (category: keyof JornadaSettings['lunchRules'], index: number) => {
    if (category === 'holiday' || category === 'apprentice') return;
    const newSlots = (localSettings.lunchRules[category] as string[]).filter((_, i) => i !== index);
    setLocalSettings({
      ...localSettings,
      lunchRules: {
        ...localSettings.lunchRules,
        [category]: newSlots
      }
    });
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col max-h-[90vh] overflow-hidden animate-fade-in">
      {/* Header */}
      <div className="px-6 sm:px-8 py-5 border-b border-[#E2E6EC] dark:border-slate-800 flex items-center justify-between gap-4 sticky top-0 bg-white dark:bg-slate-900 z-10 shrink-0">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 bg-[#F1F4F8] dark:bg-slate-800 text-[#17202A] dark:text-slate-200 rounded-xl flex items-center justify-center border border-[#E2E6EC] dark:border-slate-700">
            <Icon name="schedule" className="text-2xl" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-[#17202A] dark:text-slate-100">Parâmetros de Jornada e Operação</h2>
            <p className="text-xs text-[#5B6774] dark:text-slate-400">
              Impacto declarado: afeta cálculos de geração 5x2, auditoria de domingos 1x1, horários diários e intervalos de almoço.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {!isReadOnly && (
            <button
              type="button"
              onClick={handleRestoreDefaults}
              className="px-3 min-h-[36px] rounded-lg border border-[#E2E6EC] dark:border-slate-700 bg-[#F7F8FA] hover:bg-[#EFF3F8] dark:bg-slate-800 text-xs font-semibold text-[#17202A] dark:text-slate-200 transition-colors flex items-center gap-1.5"
              title="Restaurar horários, almoços e regras para o padrão oficial 5x2"
            >
              <Icon name="restart_alt" className="text-sm" />
              <span>Restaurar padrão</span>
            </button>
          )}
          <button 
            type="button"
            onClick={onClose}
            aria-label="Fechar configurações de jornada"
            className="w-9 h-9 flex items-center justify-center hover:bg-[#F7F8FA] dark:hover:bg-slate-800 rounded-lg transition-colors text-[#5B6774]"
          >
            <Icon name="close" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-8 custom-scrollbar">
        <div className="space-y-12">
          
          {/* Sunday Rules */}
          <section>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 bg-[#F1F4F8] dark:bg-slate-800 text-[#17202A] dark:text-slate-200 rounded-lg flex items-center justify-center border border-[#E2E6EC] dark:border-slate-700">
                  <Icon name="calendar_today" className="text-base" />
                </div>
                <h3 className="text-[15px] font-bold text-[#17202A] dark:text-slate-200">Regras de domingo</h3>
              </div>
              <span className="text-xs text-[#5B6774] dark:text-slate-400">
                Afeta cálculos de sorteio de domingos 1x1 e alertas de piso mínimo
              </span>
            </div>
            
            <div className="bg-slate-50 dark:bg-slate-800/50 rounded-3xl p-6 border border-slate-100 dark:border-slate-800">
              <label className="block text-[11px] font-bold text-slate-400 uppercase tracking-widest mb-3">Operação Mínima (Colaboradores)</label>
              <div className="flex items-center gap-4">
                <input 
                  type="range" 
                  min="1" 
                  max="15" 
                  value={localSettings.minSundayWorkers}
                  onChange={(e) => setLocalSettings({ ...localSettings, minSundayWorkers: parseInt(e.target.value) })}
                  disabled={isReadOnly}
                  className="flex-1 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                />
                <span className="w-12 h-12 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl flex items-center justify-center font-black text-indigo-600 shadow-sm">
                  {localSettings.minSundayWorkers}
                </span>
              </div>
              <p className="mt-4 text-xs text-slate-500 dark:text-slate-400 italic">
                A folga alternada e a Central de Alertas utilizam exatamente este valor vivo (sem padrão fixo oculto).
              </p>
            </div>
          </section>

          {/* Alertas de Cobertura por Dia e Turno (Abertura / Fechamento / Intermediário) */}
          <section data-testid="shift-coverage-settings">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 bg-[#F1F4F8] dark:bg-slate-800 text-[#17202A] dark:text-slate-200 rounded-lg flex items-center justify-center border border-[#E2E6EC] dark:border-slate-700">
                  <Icon name="groups" className="text-base" />
                </div>
                <h3 className="text-[15px] font-bold text-[#17202A] dark:text-slate-200">
                  Alertas de cobertura mínima por dia e turno
                </h3>
              </div>
              <span className="text-xs text-[#5B6774] dark:text-slate-400">
                Gera aviso no cabeçalho do dia, no rodapé da grade e na Central de Alertas
              </span>
            </div>

            <div className="bg-slate-50 dark:bg-slate-800/50 rounded-2xl p-6 border border-[#E2E6EC] dark:border-slate-800 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <span className="text-[13px] font-semibold text-[#17202A] dark:text-slate-100 block">
                    Ativar alertas mínimos por turno (ex.: Abertura 3, Fechamento 4)
                  </span>
                  <span className="text-xs text-[#5B6774] dark:text-slate-400">
                    Sinaliza automaticamente os dias que tiverem 1 ou mais turnos abaixo do efetivo mínimo parametrizado (ignora dias de Loja Fechada).
                  </span>
                </div>
                <input
                  type="checkbox"
                  aria-label="Ativar alertas mínimos por turno"
                  disabled={isReadOnly}
                  checked={Boolean(shiftCoverage.enabled)}
                  onChange={(e) => updateShiftCoverage({ enabled: e.target.checked })}
                  className="w-5 h-5 accent-orange-500 cursor-pointer shrink-0"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-[#E2E6EC] dark:border-slate-700/70">
                <div>
                  <label className="block text-xs font-semibold text-[#17202A] dark:text-slate-200 mb-1">
                    Mínimo Abertura (Seg–Sáb)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    aria-label="Mínimo Abertura"
                    disabled={isReadOnly}
                    value={shiftCoverage.defaultWeekday.abertura}
                    onChange={(e) =>
                      updateShiftCoverage({
                        defaultWeekday: {
                          ...shiftCoverage.defaultWeekday,
                          abertura: Math.max(0, parseInt(e.target.value, 10) || 0),
                        },
                      })
                    }
                    className="w-full min-h-[38px] bg-white dark:bg-slate-900 border border-[#E2E6EC] dark:border-slate-700 rounded-lg px-3 py-2 text-sm font-semibold tabular-nums text-[#17202A] dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#17202A] dark:text-slate-200 mb-1">
                    Mínimo Fechamento (Seg–Sáb)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    aria-label="Mínimo Fechamento"
                    disabled={isReadOnly}
                    value={shiftCoverage.defaultWeekday.fechamento}
                    onChange={(e) =>
                      updateShiftCoverage({
                        defaultWeekday: {
                          ...shiftCoverage.defaultWeekday,
                          fechamento: Math.max(0, parseInt(e.target.value, 10) || 0),
                        },
                      })
                    }
                    className="w-full min-h-[38px] bg-white dark:bg-slate-900 border border-[#E2E6EC] dark:border-slate-700 rounded-lg px-3 py-2 text-sm font-semibold tabular-nums text-[#17202A] dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#17202A] dark:text-slate-200 mb-1">
                    Mínimo Intermediário (opcional)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    aria-label="Mínimo Intermediário"
                    disabled={isReadOnly}
                    value={shiftCoverage.defaultWeekday.intermediario ?? 0}
                    onChange={(e) =>
                      updateShiftCoverage({
                        defaultWeekday: {
                          ...shiftCoverage.defaultWeekday,
                          intermediario: Math.max(0, parseInt(e.target.value, 10) || 0),
                        },
                      })
                    }
                    className="w-full min-h-[38px] bg-white dark:bg-slate-900 border border-[#E2E6EC] dark:border-slate-700 rounded-lg px-3 py-2 text-sm font-semibold tabular-nums text-[#17202A] dark:text-slate-100"
                  />
                </div>
              </div>

              <label className="flex items-center justify-between gap-3 pt-3 border-t border-[#E2E6EC] dark:border-slate-700/70 cursor-pointer">
                <div>
                  <span className="text-xs font-semibold text-[#17202A] dark:text-slate-200 block">
                    Contar Jovem Aprendiz no mínimo do turno
                  </span>
                  <span className="text-xs text-[#5B6774] dark:text-slate-400">
                    Desativado por padrão (conta apenas equipe efetiva CLT e Sazonal).
                  </span>
                </div>
                <input
                  type="checkbox"
                  aria-label="Contar Jovem Aprendiz no mínimo do turno"
                  disabled={isReadOnly}
                  checked={Boolean(shiftCoverage.includeApprentices)}
                  onChange={(e) => updateShiftCoverage({ includeApprentices: e.target.checked })}
                  className="w-4 h-4 accent-orange-500"
                />
              </label>

              {/* Exceções opcionais por dia da semana (ex.: Sex/Sáb com meta maior ou Domingo por turno) */}
              <div className="pt-3 border-t border-[#E2E6EC] dark:border-slate-700/70 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-[#17202A] dark:text-slate-200">
                    Metas diferenciadas por dia da semana (opcional)
                  </span>
                  <span className="text-xs text-[#5B6774] dark:text-slate-400">
                    Clique em um dia para definir Abertura/Fechamento específicos (ex.: Sexta ou Sábado)
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { dow: 1, label: 'Segunda' },
                      { dow: 2, label: 'Terça' },
                      { dow: 3, label: 'Quarta' },
                      { dow: 4, label: 'Quinta' },
                      { dow: 5, label: 'Sexta' },
                      { dow: 6, label: 'Sábado' },
                      { dow: 0, label: 'Domingo' },
                    ] as const
                  ).map(({ dow, label }) => {
                    const isCustom = Boolean(
                      shiftCoverage.byWeekday?.[dow] && shiftCoverage.byWeekday[dow]?.enabled !== false
                    );
                    return (
                      <button
                        key={dow}
                        type="button"
                        disabled={isReadOnly}
                        aria-pressed={isCustom}
                        onClick={() => toggleWeekdayCoverageOverride(dow)}
                        className={`px-3 min-h-[32px] rounded-lg border text-xs font-semibold transition-colors ${
                          isCustom
                            ? 'bg-orange-500 border-orange-600 text-white'
                            : 'bg-white dark:bg-slate-900 border-[#E2E6EC] dark:border-slate-700 text-[#5B6774] dark:text-slate-300 hover:bg-[#EFF3F8]'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>

                {Object.entries(shiftCoverage.byWeekday || {})
                  .filter(([, ov]) => ov && ov.enabled !== false)
                  .map(([dowKey, ov]) => {
                    const dow = Number(dowKey) as 0 | 1 | 2 | 3 | 4 | 5 | 6;
                    const dayNames = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
                    if (!ov) return null;
                    return (
                      <div
                        key={dow}
                        data-testid={`weekday-override-${dow}`}
                        className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-[#E2E6EC] dark:border-slate-700 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
                      >
                        <div className="flex items-center justify-between sm:block">
                          <span className="text-xs font-bold text-[#17202A] dark:text-slate-100 block">
                            {dayNames[dow]}
                          </span>
                          <button
                            type="button"
                            disabled={isReadOnly}
                            onClick={() => toggleWeekdayCoverageOverride(dow)}
                            className="text-xs text-red-600 hover:underline mt-0.5"
                          >
                            Remover exceção
                          </button>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[#5B6774] mb-1">Abertura</label>
                          <input
                            type="number"
                            min={0}
                            max={30}
                            disabled={isReadOnly}
                            aria-label={`Mínimo Abertura ${dayNames[dow]}`}
                            value={ov.abertura}
                            onChange={(e) =>
                              patchWeekdayCoverageOverride(dow, {
                                abertura: Math.max(0, parseInt(e.target.value, 10) || 0),
                              })
                            }
                            className="w-full min-h-[34px] bg-[#F7F8FA] dark:bg-slate-800 border border-[#E2E6EC] dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs font-semibold tabular-nums text-[#17202A] dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[#5B6774] mb-1">Fechamento</label>
                          <input
                            type="number"
                            min={0}
                            max={30}
                            disabled={isReadOnly}
                            aria-label={`Mínimo Fechamento ${dayNames[dow]}`}
                            value={ov.fechamento}
                            onChange={(e) =>
                              patchWeekdayCoverageOverride(dow, {
                                fechamento: Math.max(0, parseInt(e.target.value, 10) || 0),
                              })
                            }
                            className="w-full min-h-[34px] bg-[#F7F8FA] dark:bg-slate-800 border border-[#E2E6EC] dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs font-semibold tabular-nums text-[#17202A] dark:text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[#5B6774] mb-1">Intermediário</label>
                          <input
                            type="number"
                            min={0}
                            max={30}
                            disabled={isReadOnly}
                            aria-label={`Mínimo Intermediário ${dayNames[dow]}`}
                            value={ov.intermediario ?? 0}
                            onChange={(e) =>
                              patchWeekdayCoverageOverride(dow, {
                                intermediario: Math.max(0, parseInt(e.target.value, 10) || 0),
                              })
                            }
                            className="w-full min-h-[34px] bg-[#F7F8FA] dark:bg-slate-800 border border-[#E2E6EC] dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs font-semibold tabular-nums text-[#17202A] dark:text-slate-100"
                          />
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          </section>

          {/* Shift Hours */}
          <section>
            <div className="flex items-center gap-3 mb-6">
              <div className="w-8 h-8 bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 rounded-lg flex items-center justify-center">
                <Icon name="access_time" className="text-lg" />
              </div>
              <h3 className="text-sm font-black text-slate-700 dark:text-slate-200 uppercase tracking-wider">Horários Padrão</h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {(['weekday', 'sunday', 'holiday', 'apprentice', 'extended'] as const).map((cat) => (
                <div key={cat} className="space-y-4">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-bold text-slate-400 uppercase tracking-widest">
                      {cat === 'weekday' ? 'Dias de Semana' : cat === 'sunday' ? 'Domingos' : cat === 'holiday' ? 'Feriados' : cat === 'apprentice' ? 'Jovem Aprendiz' : 'Horário Estendido / Sazonal'}
                    </label>
                    {!isReadOnly && (
                      <button 
                        onClick={() => addShiftHour(cat)}
                        className="text-xs font-bold text-indigo-600 hover:text-indigo-700 uppercase tracking-tighter"
                      >
                        + Adicionar
                      </button>
                    )}
                  </div>
                  <div className="space-y-2">
                    {(localSettings.shiftHours[cat] || []).map((hour, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input 
                          type="text"
                          value={hour}
                          onChange={(e) => updateShiftHour(cat, idx, e.target.value)}
                          disabled={isReadOnly}
                          className="flex-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2 text-sm font-bold text-slate-700 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500/20 outline-none transition-all"
                        />
                        {!isReadOnly && (localSettings.shiftHours[cat] || []).length > 1 && (
                          <button 
                            onClick={() => removeShiftHour(cat, idx)}
                            className="p-2 text-slate-300 hover:text-red-500 transition-colors"
                          >
                            <Icon name="delete" className="text-sm" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Lunch Rules */}
          <section>
            <div className="flex items-center gap-3 mb-6">
              <div className="w-8 h-8 bg-amber-100 dark:bg-amber-900/30 text-amber-600 rounded-lg flex items-center justify-center">
                <Icon name="restaurant" className="text-lg" />
              </div>
              <h3 className="text-sm font-black text-slate-700 dark:text-slate-200 uppercase tracking-wider">Regras de Almoço</h3>
            </div>

            <div className="space-y-6">
              {/* Holiday Lunch */}
              <div className="bg-slate-50 dark:bg-slate-800/50 rounded-3xl p-6 border border-slate-100 dark:border-slate-800">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1 font-bold uppercase tracking-tighter">Feriados (Fixo)</label>
                    <input 
                      type="text"
                      value={localSettings.lunchRules.holiday}
                      onChange={(e) => updateLunchSlot('holiday', 0, e.target.value)}
                      disabled={isReadOnly}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2 text-sm font-bold text-slate-700 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500/20 outline-none transition-all"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1 font-bold uppercase tracking-tighter">Aprendiz (Fixo)</label>
                    <input 
                      type="text"
                      value={localSettings.lunchRules.apprentice}
                      onChange={(e) => updateLunchSlot('apprentice', 0, e.target.value)}
                      disabled={isReadOnly}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2 text-sm font-bold text-slate-700 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500/20 outline-none transition-all"
                    />
                  </div>
                </div>
              </div>

              {/* Sunday Lunch */}
              <div className="bg-slate-50 dark:bg-slate-800/50 rounded-3xl p-6 border border-slate-100 dark:border-slate-800 space-y-4">
                <h4 className="text-[11px] font-bold text-slate-400 uppercase tracking-widest">Domingos</h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                   <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Abertura (Fixo)</label>
                      <input 
                        type="text"
                        value={localSettings.lunchRules.sundayOpening}
                        onChange={(e) => setLocalSettings({ 
                          ...localSettings, 
                          lunchRules: { ...localSettings.lunchRules, sundayOpening: e.target.value } 
                        })}
                        disabled={isReadOnly}
                        className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2 text-sm font-bold text-slate-700 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500/20 outline-none transition-all"
                      />
                   </div>
                   <div>
                      <div className="flex justify-between items-center mb-1">
                        <label className="block text-[11px] text-slate-400 font-bold uppercase tracking-tighter">Fechamento (Slots)</label>
                        {!isReadOnly && (
                          <button onClick={() => addLunchSlot('sundayClosing')} className="text-[11px] font-black text-indigo-600 uppercase">+ Add</button>
                        )}
                      </div>
                      <div className="space-y-2">
                        {localSettings.lunchRules.sundayClosing.map((slot, idx) => (
                          <div key={idx} className="flex items-center gap-2">
                            <input 
                              type="text"
                              value={slot}
                              onChange={(e) => updateLunchSlot('sundayClosing', idx, e.target.value)}
                              disabled={isReadOnly}
                              className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2 text-sm font-bold text-slate-700 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500/20 outline-none transition-all"
                            />
                            {!isReadOnly && localSettings.lunchRules.sundayClosing.length > 1 && (
                              <button onClick={() => removeLunchSlot('sundayClosing', idx)} className="text-slate-300 hover:text-red-500"><Icon name="delete" className="text-sm" /></button>
                            )}
                          </div>
                        ))}
                      </div>
                   </div>
                </div>
              </div>

              {/* Weekday Lunch */}
              <div className="bg-slate-50 dark:bg-slate-800/50 rounded-3xl p-6 border border-slate-100 dark:border-slate-800 space-y-4">
                <h4 className="text-[11px] font-bold text-slate-400 uppercase tracking-widest">Dias de Semana</h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                   <div>
                      <div className="flex justify-between items-center mb-1">
                        <label className="block text-[11px] text-slate-400 font-bold uppercase tracking-tighter">Abertura (Slots)</label>
                        {!isReadOnly && (
                          <button onClick={() => addLunchSlot('weekdayOpening')} className="text-[11px] font-black text-indigo-600 uppercase">+ Add</button>
                        )}
                      </div>
                      <div className="space-y-2">
                        {localSettings.lunchRules.weekdayOpening.map((slot, idx) => (
                          <div key={idx} className="flex items-center gap-2">
                            <input 
                              type="text"
                              value={slot}
                              onChange={(e) => updateLunchSlot('weekdayOpening', idx, e.target.value)}
                              disabled={isReadOnly}
                              className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2 text-sm font-bold text-slate-700 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500/20 outline-none transition-all"
                            />
                            {!isReadOnly && localSettings.lunchRules.weekdayOpening.length > 1 && (
                              <button onClick={() => removeLunchSlot('weekdayOpening', idx)} className="text-slate-300 hover:text-red-500"><Icon name="delete" className="text-sm" /></button>
                            )}
                          </div>
                        ))}
                      </div>
                   </div>
                   <div>
                      <div className="flex justify-between items-center mb-1">
                        <label className="block text-[11px] text-slate-400 font-bold uppercase tracking-tighter">Fechamento (Slots)</label>
                        {!isReadOnly && (
                          <button onClick={() => addLunchSlot('weekdayClosing')} className="text-[11px] font-black text-indigo-600 uppercase">+ Add</button>
                        )}
                      </div>
                      <div className="space-y-2">
                        {localSettings.lunchRules.weekdayClosing.map((slot, idx) => (
                          <div key={idx} className="flex items-center gap-2">
                            <input 
                              type="text"
                              value={slot}
                              onChange={(e) => updateLunchSlot('weekdayClosing', idx, e.target.value)}
                              disabled={isReadOnly}
                              className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2 text-sm font-bold text-slate-700 dark:text-slate-200 focus:ring-2 focus:ring-indigo-500/20 outline-none transition-all"
                            />
                            {!isReadOnly && localSettings.lunchRules.weekdayClosing.length > 1 && (
                              <button onClick={() => removeLunchSlot('weekdayClosing', idx)} className="text-slate-300 hover:text-red-500"><Icon name="delete" className="text-sm" /></button>
                            )}
                          </div>
                        ))}
                      </div>
                   </div>
                </div>
              </div>

            </div>
          </section>

          {/* 4. Regras Editáveis de Inteligência & Cobertura (Item F) */}
          <section className="space-y-4">
            <div className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-slate-400">
              <Icon name="tune" className="text-sm text-orange-500" />
              <span>Regras de Alocação de Folgas & Cobertura</span>
            </div>

            <div className="p-5 bg-slate-50 dark:bg-slate-800/50 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-4">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <span className="text-xs font-black text-slate-800 dark:text-slate-100 block">
                    Motor de Inteligência V2 (Pool Ativo + Diretrizes)
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Considera disponibilidade diária real, priorização de picos e faixa 70%–80%.
                  </span>
                </div>
                <input
                  type="checkbox"
                  disabled={isReadOnly}
                  checked={Boolean(rules.useSmartRestAllocatorV2)}
                  onChange={(e) => updateRules({ useSmartRestAllocatorV2: e.target.checked })}
                  className="w-4 h-4 accent-orange-500"
                />
              </label>

              <label className="flex items-center justify-between gap-3 cursor-pointer pt-3 border-t border-slate-200/70 dark:border-slate-700/70">
                <div>
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100 block">
                    Folga fixa de domingo para Estoque (padrão: desativada)
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Quando desativada, estoquistas entram na rotação dominical como os demais.
                  </span>
                </div>
                <input
                  type="checkbox"
                  disabled={isReadOnly}
                  checked={Boolean(rules.estoqueFixedSundayOff?.enabled)}
                  onChange={(e) =>
                    updateRules({
                      estoqueFixedSundayOff: {
                        ...rules.estoqueFixedSundayOff,
                        enabled: e.target.checked,
                      },
                    })
                  }
                  className="w-4 h-4 accent-orange-500"
                />
              </label>

              <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-200/70 dark:border-slate-700/70">
                <div>
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100 block">
                    Folgas especiais (FF, DO e LF) fora da contagem 5x2
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Regra fixa: Folga de Feriado (FF), Day Off (DO) e Loja Fechada (LF) não substituem folgas regulares na semana 5x2 (apenas zeram a sequência consecutiva).
                  </span>
                </div>
                <span className="shrink-0 px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700">
                  Regra fixa
                </span>
              </div>

              <label className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer">
                <div className="flex flex-col">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    Priorizar Sazonais nas folgas de dias de pico
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Padrão: SIM. Folgas inevitáveis no pico (inclusive domingos de pico) recaem primeiro sobre Sazonais; a equipe CLT mais antiga permanece ativa.
                  </span>
                </div>
                <input
                  type="checkbox"
                  disabled={isReadOnly}
                  checked={rules.prioritizeSeasonalRestOnPeaks !== false}
                  onChange={(e) => updateRules({ prioritizeSeasonalRestOnPeaks: e.target.checked })}
                  className="w-4 h-4 accent-orange-500"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-200/70 dark:border-slate-700/70">
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">Modo 5x2</label>
                  <select
                    disabled={isReadOnly}
                    value={rules.fiveByTwoRestMode}
                    onChange={(e) => updateRules({ fiveByTwoRestMode: e.target.value as 'strict' | 'flexible' })}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-200"
                  >
                    <option value="strict">Estrito (2 folgas/7d)</option>
                    <option value="flexible">Flexível (mín. 1/sem)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">Piso Cobertura (%)</label>
                  <input
                    type="number"
                    min={40}
                    max={95}
                    disabled={isReadOnly}
                    value={Math.round((rules.coverageMinFloor ?? 0.7) * 100)}
                    onChange={(e) => updateRules({ coverageMinFloor: Math.max(0.4, Math.min(0.95, (parseInt(e.target.value, 10) || 70) / 100)) })}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-200"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">Meta Nivelamento (%)</label>
                  <input
                    type="number"
                    min={50}
                    max={100}
                    disabled={isReadOnly}
                    value={Math.round((rules.coverageTargetCap ?? 0.8) * 100)}
                    onChange={(e) => updateRules({ coverageTargetCap: Math.max(0.5, Math.min(1, (parseInt(e.target.value, 10) || 80) / 100)) })}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-200"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1" title="Vale antes de 20/12/2026. Na nova jornada Seg–Dom/5x2 o revezamento é 1x1 desde o domingo 20/12/2026 (máx. 1 domingo seguido; 13/12 não conta).">Máx. Dom. Seguidos (antes do 1x1)</label>
                  <input
                    type="number"
                    min={1}
                    max={3}
                    disabled={isReadOnly}
                    value={rules.maxConsecutiveSundays ?? 2}
                    onChange={(e) => updateRules({ maxConsecutiveSundays: Math.max(1, Math.min(3, parseInt(e.target.value, 10) || 2)) })}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-200"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Turnos Sazonais (Escala WhatsApp) */}
          <section>
            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 bg-amber-100 dark:bg-amber-900/30 text-amber-600 rounded-lg flex items-center justify-center">
                  <Icon name="calendar_month" className="text-lg" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-700 dark:text-slate-200 uppercase tracking-wider">Turnos Sazonais (Escala WhatsApp)</h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Cadastre datas ou intervalos com horário especial (ex.: 18/12 a 24/12, 31/12). O modulador diário e o texto do WhatsApp aplicam automaticamente.
                  </p>
                </div>
              </div>
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={addSeasonalPeriod}
                  className="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm transition-all shrink-0"
                >
                  <Icon name="add" className="text-sm" />
                  <span>Adicionar Período</span>
                </button>
              )}
            </div>

            {seasonalPeriods.length === 0 ? (
              <div className="bg-slate-50 dark:bg-slate-800/50 rounded-3xl p-6 border border-dashed border-slate-200 dark:border-slate-700 text-center text-xs text-slate-500 dark:text-slate-400">
                Nenhum turno sazonal cadastrado. Clique em <strong>Adicionar Período</strong> para configurar horários especiais (ex.: Natal ou Véspera de Ano Novo).
              </div>
            ) : (
              <div className="space-y-4">
                {seasonalPeriods.map((period) => (
                  <div
                    key={period.id}
                    className="bg-slate-50 dark:bg-slate-800/50 rounded-3xl p-5 border border-slate-200/80 dark:border-slate-700/80 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <input
                        type="text"
                        disabled={isReadOnly}
                        value={period.name}
                        onChange={(e) => updateSeasonalPeriod(period.id, { name: e.target.value })}
                        placeholder="Nome do período (ex.: Natal)"
                        className="flex-1 min-w-[180px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-black text-slate-800 dark:text-slate-100"
                      />
                      {!isReadOnly && (
                        <button
                          type="button"
                          onClick={() => removeSeasonalPeriod(period.id)}
                          className="p-2 rounded-xl text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                          title="Remover período sazonal"
                        >
                          <Icon name="delete" className="text-base" />
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Data Início</label>
                        <input
                          type="date"
                          disabled={isReadOnly}
                          value={period.startDate}
                          onChange={(e) => updateSeasonalPeriod(period.id, {
                            startDate: e.target.value,
                            endDate: period.endDate < e.target.value ? e.target.value : period.endDate,
                          })}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-200"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Data Fim</label>
                        <input
                          type="date"
                          disabled={isReadOnly}
                          value={period.endDate}
                          onChange={(e) => updateSeasonalPeriod(period.id, { endDate: e.target.value })}
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-200"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Abertura</label>
                        <input
                          type="text"
                          disabled={isReadOnly}
                          value={period.aberturaHour}
                          onChange={(e) => updateSeasonalPeriod(period.id, { aberturaHour: e.target.value })}
                          placeholder="ex.: 09h às 18h24"
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-200"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Fechamento</label>
                        <input
                          type="text"
                          disabled={isReadOnly}
                          value={period.fechamentoHour}
                          onChange={(e) => updateSeasonalPeriod(period.id, { fechamentoHour: e.target.value })}
                          placeholder="ex.: 13h36 às 23h"
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-200"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Intermediário (opc.)</label>
                        <input
                          type="text"
                          disabled={isReadOnly}
                          value={period.intermediarioHour || ''}
                          onChange={(e) => updateSeasonalPeriod(period.id, { intermediarioHour: e.target.value })}
                          placeholder="Opcional"
                          className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-200"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

        </div>
      </div>

      {/* Footer fixo com Restaurar padrão à esquerda e Salvar primário à direita (P3/P4) */}
      {!isReadOnly && (
        <div className="px-6 sm:px-8 py-4 border-t border-[#E2E6EC] dark:border-slate-800 bg-white dark:bg-slate-900 sticky bottom-0 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={handleRestoreDefaults}
            className="px-4 min-h-[40px] rounded-lg border border-[#E2E6EC] dark:border-slate-700 text-[13px] font-semibold text-[#5B6774] dark:text-slate-300 hover:bg-[#F7F8FA] dark:hover:bg-slate-800 transition-colors"
          >
            Restaurar padrão
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 min-h-[40px] rounded-lg border border-[#E2E6EC] dark:border-slate-700 text-[13px] font-semibold text-[#5B6774] dark:text-slate-300 hover:bg-[#F7F8FA] dark:hover:bg-slate-800 transition-colors"
            >
              Cancelar
            </button>
            <button 
              type="button"
              onClick={handleSave}
              className="px-6 min-h-[40px] bg-orange-500 hover:bg-orange-600 text-white font-semibold rounded-lg transition-colors text-[13px]"
            >
              Salvar alterações
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
