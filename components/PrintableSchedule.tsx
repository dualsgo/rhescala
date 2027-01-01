import React, { useMemo } from 'react';
import { Employee, MonthYear, Holiday, JornadaSettings, SchedulePublishConfig } from '../types';
import { 
  buildHolidaySet, 
  getNationalHolidays, 
  getShortName, 
  isEmployeeActiveInMonth, 
  isEmployeeActiveOnDay 
} from '../constants';
import { FIVE_BY_TWO_EFFECTIVE_DATE, maxConsecutiveSundaysOnDate, SUNDAY_ONE_BY_ONE_EFFECTIVE_DATE } from '../src/engine/config/schedule-constants';
import { getShiftClassification, isWorkingShift } from '../hooks/useScheduleEngine';

interface PrintableScheduleProps {
  employees: Employee[];
  currentMY: MonthYear;
  customHolidays: Holiday[];
  monthNotes?: string;
  jornadaSettings?: JornadaSettings;
  publishConfig?: SchedulePublishConfig;
}

const WEEKDAY_INITIALS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'] as const;

export const PrintableSchedule: React.FC<PrintableScheduleProps> = ({ 
  employees, 
  currentMY, 
  customHolidays, 
  monthNotes,
  jornadaSettings,
  publishConfig,
}) => {
  const monthKey = `${currentMY.year}-${String(currentMY.month + 1).padStart(2, '0')}`;
  const daysInMonth = new Date(currentMY.year, currentMY.month + 1, 0).getDate();
  const holidaySet = buildHolidaySet(currentMY.year, customHolidays);

  // Resolve recorte de dias para divulgação (Mês Completo, 1ª Quinzena, 2ª Quinzena ou Personalizado)
  const [periodStartDay, periodEndDay] = useMemo<[number, number]>(() => {
    const pType = publishConfig?.periodType || 'full_month';
    if (pType === 'q1') return [1, Math.min(15, daysInMonth)];
    if (pType === 'q2') return [Math.min(16, daysInMonth), daysInMonth];
    if (pType === 'custom_range') {
      const s = Math.min(daysInMonth, Math.max(1, publishConfig?.startDay || 1));
      const e = Math.min(daysInMonth, Math.max(1, publishConfig?.endDay || daysInMonth));
      return [Math.min(s, e), Math.max(s, e)];
    }
    return [1, daysInMonth];
  }, [publishConfig, daysInMonth]);

  const isPartialPeriod = periodStartDay > 1 || periodEndDay < daysInMonth;

  const activeEmployees = useMemo(() => {
    return employees
      .filter(e => isEmployeeActiveInMonth(e, currentMY.year, currentMY.month))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [employees, currentMY]);

  const allDays = useMemo(() => {
    return Array.from({ length: daysInMonth }, (_, i) => {
      const date = new Date(currentMY.year, currentMY.month, i + 1);
      const dow = date.getDay();
      const dateStr = `${currentMY.year}-${String(currentMY.month + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`;

      let activeCount = 0;
      let lfCount = 0;
      let workingCount = 0;
      for (const emp of activeEmployees) {
        const isOut = !isEmployeeActiveOnDay(emp, dateStr, monthKey, i);
        if (isOut) continue;
        const s = emp.shifts[monthKey]?.[i] || 'T';
        if (s === 'N/A') continue;
        activeCount++;
        if (s === 'LF') lfCount++;
        else if (isWorkingShift(s)) workingCount++;
      }

      const isStoreClosed =
        activeCount > 0 && lfCount > 0 && (workingCount === 0 || lfCount >= Math.ceil(activeCount * 0.5));

      return {
        num: i + 1,
        dow,
        dateStr,
        isHoliday: holidaySet.has(dateStr),
        isSunday: dow === 0,
        isStoreClosed,
      };
    });
  }, [daysInMonth, currentMY.year, currentMY.month, activeEmployees, monthKey, holidaySet]);

  const days = allDays.filter(d => d.num >= periodStartDay && d.num <= periodEndDay);
  const sundays = days.filter(d => d.isSunday);
  const totalPages = sundays.length > 0 ? 3 : 2;

  // Agrupamento semanal Seg–Dom (ISO) idêntico ao cabeçalho superior da Grade
  const weekGroups = useMemo(() => {
    const getISOWeek = (y: number, m: number, d: number) => {
      const dt = new Date(Date.UTC(y, m, d));
      const dayNum = dt.getUTCDay() || 7;
      dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
      const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
      return Math.ceil((((dt.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
    };

    const groups: Array<{ key: string; isoWeek: number; label: string; days: typeof days }> = [];
    for (const d of days) {
      const isoWeek = getISOWeek(currentMY.year, currentMY.month, d.num);
      const key = `${currentMY.year}-W${isoWeek}`;
      const last = groups[groups.length - 1];
      if (last && last.isoWeek === isoWeek) {
        last.days.push(d);
      } else {
        groups.push({ key: `${key}-${groups.length}`, isoWeek, label: `Semana ${isoWeek}`, days: [d] });
      }
    }
    return groups;
  }, [days, currentMY.year, currentMY.month]);

  const monthNames = [
    'JANEIRO', 'FEVEREIRO', 'MARÇO', 'ABRIL', 'MAIO', 'JUNHO',
    'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO'
  ];
  const monthName = monthNames[currentMY.month];

  const dailyStats = useMemo(() => {
    return days.map(d => {
      const dayIdx = d.num - 1;
      let abertura = 0;
      let fechamento = 0;
      let folgas = 0;
      let disponivel = 0;

      for (const emp of activeEmployees) {
        const isOut = !isEmployeeActiveOnDay(emp, d.dateStr, monthKey, dayIdx);
        if (isOut) continue;

        const shift = emp.shifts[monthKey]?.[dayIdx] || 'T';
        if (shift === 'N/A') continue;

        if (isWorkingShift(shift)) {
          disponivel++;
          const hourStr = emp.dailyHours?.[monthKey]?.[dayIdx] || emp.workPeriod || '';
          const classification = getShiftClassification(hourStr, d.isSunday, jornadaSettings);
          if (classification === 'Fechamento') {
            fechamento++;
          } else {
            abertura++;
          }
        } else if (shift !== 'LF') {
          folgas++;
        }
      }

      return {
        num: d.num,
        isSunday: d.isSunday,
        isHoliday: d.isHoliday,
        isStoreClosed: d.isStoreClosed,
        abertura,
        fechamento,
        folgas,
        disponivel,
      };
    });
  }, [days, activeEmployees, monthKey, jornadaSettings]);

  // Geometria adaptativa da Página 1 (folha única A4 paisagem ~196mm ≈ 740px úteis):
  // - Coluna Colaborador enxuta (11% no mês completo, 13% em quinzena) liberando 89%/87% para os dias;
  // - Altura e tipografia padronizadas em todas as linhas (colaboradores + totais) para preencher
  //   harmoniosamente a folha sem deixar grande vão branco nem estourar para uma 2ª página.
  const page1Layout = useMemo(() => {
    const nameColPct = days.length <= 16 ? 13 : 11;
    const dayColPct = Number(((100 - nameColPct) / Math.max(1, days.length)).toFixed(4));
    const totalDataRows = Math.max(1, activeEmployees.length) + 4; // N colaboradores + 4 linhas de resumo
    const availableRowsBudgetPx = 564; // ~170mm de tabela menos ~66px do thead de 2 níveis
    const rawRowHeight = Math.floor(availableRowsBudgetPx / totalDataRows);
    const rowHeightPx = Math.max(15, Math.min(38, rawRowHeight));
    const quinzenaBoost = days.length <= 16 ? 0.5 : 0;
    const cellFontPx =
      (rowHeightPx >= 32 ? 11.5 : rowHeightPx >= 26 ? 10.5 : rowHeightPx >= 21 ? 9.5 : 8.5) + quinzenaBoost;
    const nameFontPx = rowHeightPx >= 32 ? 10 : rowHeightPx >= 24 ? 9.5 : 8.5;
    const footerLabelFontPx = rowHeightPx >= 26 ? 8.5 : 7.5;

    return {
      nameColPct,
      dayColPct,
      rowHeightPx,
      cellFontPx,
      nameFontPx,
      footerLabelFontPx,
    };
  }, [days.length, activeEmployees.length]);

  const mStartStr = `${currentMY.year}-${String(currentMY.month + 1).padStart(2, '0')}-${String(periodStartDay).padStart(2, '0')}`;
  const mEndStr = `${currentMY.year}-${String(currentMY.month + 1).padStart(2, '0')}-${String(periodEndDay).padStart(2, '0')}`;

  const periodSubtitleLabel = useMemo(() => {
    const pType = publishConfig?.periodType || 'full_month';
    const dStart = String(periodStartDay).padStart(2, '0');
    const dEnd = String(periodEndDay).padStart(2, '0');
    if (pType === 'q1') return `1ª QUINZENA (${dStart} A ${dEnd} DE ${monthName} DE ${currentMY.year})`;
    if (pType === 'q2') return `2ª QUINZENA (${dStart} A ${dEnd} DE ${monthName} DE ${currentMY.year})`;
    if (isPartialPeriod) return `PERÍODO DE ${dStart} A ${dEnd} DE ${monthName} DE ${currentMY.year}`;
    return `Mês Oficial: ${monthName} de ${currentMY.year}`;
  }, [publishConfig?.periodType, periodStartDay, periodEndDay, monthName, currentMY.year, isPartialPeriod]);

  const scheduleRegimeTitle = 'ESCALA DE REVEZAMENTO 5 POR 2';

  // Férias no período divulgado
  const onVacation = activeEmployees.filter(e => {
    if (!e.vacationStart || !e.vacationEnd) return false;
    return e.vacationStart <= mEndStr && e.vacationEnd >= mStartStr;
  });

  // Atestados no período divulgado
  const onMedicalLeave = activeEmployees.filter(e => {
    if (e.atestadoStart && e.atestadoEnd && e.atestadoStart <= mEndStr && e.atestadoEnd >= mStartStr) return true;
    if (e.atestados && e.atestados.some(a => a.start <= mEndStr && a.end >= mStartStr)) return true;
    const empShifts = (e.shifts[monthKey] || []).slice(periodStartDay - 1, periodEndDay);
    return empShifts.includes('AT');
  });

  // Aniversariantes no período divulgado
  const birthdaysInMonth = activeEmployees.filter(e => {
    if (!e.birthday) return false;
    const parts = e.birthday.split('-');
    if (parts.length === 3) {
      const m = parseInt(parts[1], 10);
      const day = parseInt(parts[2], 10);
      return m === currentMY.month + 1 && day >= periodStartDay && day <= periodEndDay;
    }
    return false;
  }).sort((a, b) => {
    return parseInt(a.birthday!.split('-')[2], 10) - parseInt(b.birthday!.split('-')[2], 10);
  });

  // Feriados no período divulgado
  const holidaysInMonth = useMemo(() => {
    const allHolidays = [...getNationalHolidays(currentMY.year), ...customHolidays];
    return allHolidays.filter(h => {
      return h.date >= mStartStr && h.date <= mEndStr;
    }).sort((a, b) => a.date.localeCompare(b.date));
  }, [currentMY.year, customHolidays, mStartStr, mEndStr]);

  const generationTimestamp = new Date().toLocaleDateString('pt-BR') + ' às ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

  return (
    <div id="printable-team-calendar" className="printable-team-calendar hidden print:block w-full bg-white text-black font-sans">
      <style>{`
        #printable-team-calendar,
        .printable-team-calendar {
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        /* Célula de Fim de Contrato / Sem Vínculo (///) — Alto contraste em Cor e em P&B */
        #printable-team-calendar .pdf-cell-na,
        .printable-team-calendar .pdf-cell-na {
          background-color: #cbd5e1 !important;
          background-image: repeating-linear-gradient(
            -45deg,
            rgba(30, 41, 59, 0.24) 0px,
            rgba(30, 41, 59, 0.24) 1.6px,
            transparent 1.6px,
            transparent 4.8px
          ) !important;
          color: #0f172a !important;
        }
        /* Destaques de Colunas Especiais: pensados para Captura Colorida + Impressão P&B */
        #printable-team-calendar .pdf-col-closed-th,
        .printable-team-calendar .pdf-col-closed-th {
          background-color: #1e293b !important;
          color: #ffffff !important;
          border-left: 1.8px solid #000000 !important;
          border-right: 1.8px solid #000000 !important;
        }
        #printable-team-calendar .pdf-col-closed-td,
        .printable-team-calendar .pdf-col-closed-td {
          background-color: #cbd5e1 !important;
          color: #0f172a !important;
          border-left: 1.8px solid #000000 !important;
          border-right: 1.8px solid #000000 !important;
        }
        #printable-team-calendar .pdf-col-holiday-th,
        .printable-team-calendar .pdf-col-holiday-th {
          background-color: #fde68a !important;
          color: #451a03 !important;
          box-shadow: inset 0 3px 0 0 #b45309 !important;
          border-left: 1.6px solid #000000 !important;
          border-right: 1.6px solid #000000 !important;
        }
        #printable-team-calendar .pdf-col-holiday-td,
        .printable-team-calendar .pdf-col-holiday-td {
          border-left: 1.6px solid #000000 !important;
          border-right: 1.6px solid #000000 !important;
        }
        #printable-team-calendar .pdf-col-holiday-work,
        .printable-team-calendar .pdf-col-holiday-work {
          background-color: #fef3c7 !important;
        }
        #printable-team-calendar .pdf-col-holiday-off,
        .printable-team-calendar .pdf-col-holiday-off {
          background-color: #fde68a !important;
          color: #451a03 !important;
        }
        #printable-team-calendar .pdf-col-sunday-th,
        .printable-team-calendar .pdf-col-sunday-th {
          background-color: #fecdd3 !important;
          color: #881337 !important;
          box-shadow: inset 0 3px 0 0 #be123c !important;
          border-left: 1.6px solid #000000 !important;
          border-right: 1.6px solid #000000 !important;
        }
        #printable-team-calendar .pdf-col-sunday-td,
        .printable-team-calendar .pdf-col-sunday-td {
          border-left: 1.6px solid #000000 !important;
          border-right: 1.6px solid #000000 !important;
        }
        #printable-team-calendar .pdf-col-sunday-work,
        .printable-team-calendar .pdf-col-sunday-work {
          background-color: #ffe4e6 !important;
        }
        #printable-team-calendar .pdf-col-sunday-off,
        .printable-team-calendar .pdf-col-sunday-off {
          background-color: #fecdd3 !important;
          color: #881337 !important;
        }
        @media print {
          @page {
            size: A4 landscape;
            margin: 6mm 8mm;
          }
          body {
            background: white !important;
            color: black !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          .print-document {
            display: block !important;
            width: 100% !important;
          }
          .print-page {
            width: 100% !important;
            height: 196mm !important;
            max-height: 196mm !important;
            min-height: 196mm !important;
            page-break-after: always !important;
            break-after: page !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
            display: flex !important;
            flex-direction: column !important;
            justify-content: space-between !important;
            box-sizing: border-box !important;
            overflow: hidden !important;
            padding: 2mm 0 !important;
          }
          .print-page:last-child {
            page-break-after: auto !important;
            break-after: auto !important;
          }
        }
      `}</style>

      {/* ========================================================================================= */}
      {/* PÁGINA 1: GRADE MENSAL COMPLETA                                                            */}
      {/* ========================================================================================= */}
      <section className="print-page print-page-1">
        {/* Header da Página 1 */}
        <div className="flex justify-between items-end border-b-2 border-black pb-1.5 mb-2 shrink-0">
          <div>
            <div className="flex items-center gap-3">
              <span className="text-[14px] font-black tracking-widest uppercase bg-black text-white px-2 py-0.5">
                RI HAPPY
              </span>
              <h1 className="text-[20px] font-black tracking-tight leading-none uppercase">
                {scheduleRegimeTitle}
              </h1>
            </div>
            <p className="text-[11px] font-bold text-gray-700 uppercase mt-0.5 tracking-wider">
              {periodSubtitleLabel} • Folgas e Turnos de Trabalho
            </p>
          </div>
          <div className="text-right">
            <span className="text-[10px] font-black uppercase tracking-wider block">
              {isPartialPeriod ? 'Divulgação Parcial Oficial' : 'Documento Oficial'}
            </span>
            <span className="text-[9px] font-semibold text-gray-600 block">
              Emitido em {generationTimestamp}
            </span>
          </div>
        </div>

        {/* Tabela Principal da Grade */}
        <div className="flex-1 flex flex-col justify-center overflow-hidden">
          <table
            className="w-full table-fixed border-collapse border-2 border-black"
            style={{ fontSize: `${page1Layout.cellFontPx}px` }}
          >
            <colgroup>
              <col style={{ width: `${page1Layout.nameColPct}%` }} />
              {days.map(d => (
                <col key={d.num} style={{ width: `${page1Layout.dayColPct}%` }} />
              ))}
            </colgroup>
            <thead>
              <tr data-testid="week-group-header-row" className="bg-gray-100" style={{ height: '24px' }}>
                <td
                  className="border border-black px-1 py-0.5 text-left align-middle uppercase font-black text-[7.5px] tracking-tight whitespace-nowrap text-gray-800 bg-gray-100"
                >
                  Semanas (Seg–Dom)
                </td>
                {weekGroups.map((grp, grpIdx) => (
                  <td
                    key={grp.key}
                    colSpan={grp.days.length}
                    data-week-group={grp.isoWeek}
                    className={`border border-black px-0.5 py-0.5 text-center align-middle font-black text-[9.5px] tracking-tight leading-tight text-gray-900 ${
                      grpIdx % 2 === 1 ? 'bg-gray-200' : 'bg-gray-100'
                    }`}
                  >
                    {grp.label}
                  </td>
                ))}
              </tr>
              <tr className="bg-gray-100" style={{ height: '42px' }}>
                <th
                  className="border border-black px-1.5 py-1 text-left align-middle uppercase font-black text-[9.5px] tracking-tight"
                >
                  Colaborador
                </th>
                {days.map(d => {
                  const thSpecialClass = d.isStoreClosed
                    ? 'pdf-col-closed-th'
                    : d.isHoliday
                      ? 'pdf-col-holiday-th'
                      : d.isSunday
                        ? 'pdf-col-sunday-th'
                        : '';

                  return (
                    <th
                      key={d.num}
                      data-col-type={
                        d.isStoreClosed ? 'closed' : d.isHoliday ? 'holiday' : d.isSunday ? 'sunday' : 'regular'
                      }
                      className={`border border-black px-0 py-0.5 text-center align-middle ${thSpecialClass}`}
                    >
                      <div className="font-black text-[11px] leading-none tabular-nums">
                        {String(d.num).padStart(2, '0')}
                      </div>
                      <div
                        className={`text-[9px] font-black leading-none mt-0.5 ${
                          d.isStoreClosed
                            ? 'text-white'
                            : d.isHoliday
                              ? 'text-amber-950'
                              : d.isSunday
                                ? 'text-rose-950'
                                : 'text-gray-700'
                        }`}
                      >
                        {WEEKDAY_INITIALS[d.dow]}
                      </div>
                      {d.isStoreClosed ? (
                        <div className="mt-0.5">
                          <span className="inline-block px-1 py-0 text-[6.5px] font-black uppercase leading-tight rounded-[2px] bg-white text-slate-900">
                            LF
                          </span>
                        </div>
                      ) : d.isHoliday ? (
                        <div className="mt-0.5">
                          <span className="inline-block px-1 py-0 text-[6.5px] font-black uppercase leading-tight rounded-[2px] bg-amber-900 text-white">
                            {d.isSunday ? 'D•FER' : 'FER'}
                          </span>
                        </div>
                      ) : d.isSunday ? (
                        <div className="mt-0.5">
                          <span className="inline-block px-1 py-0 text-[6.5px] font-black uppercase leading-tight rounded-[2px] bg-rose-900 text-white">
                            DOM
                          </span>
                        </div>
                      ) : null}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {activeEmployees.map(emp => {
                return (
                  <tr
                    key={emp.id}
                    className="hover:bg-gray-50"
                    style={{ height: `${page1Layout.rowHeightPx}px` }}
                  >
                    <td
                      className="border border-black px-1.5 py-0 font-black uppercase truncate align-middle"
                      style={{ fontSize: `${page1Layout.nameFontPx}px` }}
                    >
                      <span className="truncate block leading-none">{getShortName(emp.name, activeEmployees)}</span>
                    </td>
                    {days.map(d => {
                      const isOut = !isEmployeeActiveOnDay(emp, d.dateStr, monthKey, d.num - 1);
                      const shift = isOut ? 'N/A' : (emp.shifts[monthKey]?.[d.num - 1] || 'T');
                      const isWorking = isWorkingShift(shift);

                      const colFrameClass = d.isStoreClosed
                        ? 'pdf-col-closed-td'
                        : d.isHoliday
                          ? 'pdf-col-holiday-td'
                          : d.isSunday
                            ? 'pdf-col-sunday-td'
                            : '';

                      let display = '';
                      let cellClass = '';

                      if (isOut || shift === 'N/A') {
                        display = '///';
                        cellClass = 'pdf-cell-na font-mono font-black tracking-tighter';
                      } else if (shift === 'LF') {
                        display = 'LF';
                        cellClass = 'pdf-col-closed-td font-black bg-slate-300 text-slate-900';
                      } else if (shift === 'F') {
                        display = 'F';
                        cellClass = d.isHoliday
                          ? 'pdf-col-holiday-off font-black'
                          : d.isSunday
                            ? 'pdf-col-sunday-off font-black'
                            : 'font-black bg-gray-100';
                      } else if (shift.startsWith('FF')) {
                        display = 'FF';
                        cellClass = d.isHoliday
                          ? 'pdf-col-holiday-off font-black'
                          : d.isSunday
                            ? 'pdf-col-sunday-off font-black'
                            : 'font-black bg-fuchsia-100 text-fuchsia-950';
                      } else if (shift === 'FE') {
                        display = 'FE';
                        cellClass = 'font-black bg-sky-100 text-sky-950';
                      } else if (shift === 'AT') {
                        display = 'AT';
                        cellClass = 'font-black bg-amber-100 text-amber-950';
                      } else if (shift === 'DO') {
                        display = 'DO';
                        cellClass = 'font-black bg-purple-100 text-purple-950';
                      } else if (shift === 'C') {
                        display = 'C';
                        cellClass = 'font-black bg-indigo-100 text-indigo-950';
                      } else if (isWorking) {
                        display = '';
                        cellClass = d.isHoliday
                          ? 'pdf-col-holiday-work'
                          : d.isSunday
                            ? 'pdf-col-sunday-work'
                            : '';
                      }

                      return (
                        <td
                          key={d.num}
                          className={`border border-black p-0 text-center align-middle font-black leading-none ${colFrameClass} ${cellClass}`}
                          style={{ fontSize: `${page1Layout.cellFontPx}px` }}
                        >
                          {display}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t-2 border-black">
              <tr className="bg-gray-50" style={{ height: `${page1Layout.rowHeightPx}px` }}>
                <td
                  className="border border-black px-1 py-0 font-black uppercase tracking-tight truncate align-middle"
                  style={{ fontSize: `${page1Layout.footerLabelFontPx}px` }}
                >
                  Turno Abertura
                </td>
                {dailyStats.map(stat => (
                  <td
                    key={stat.num}
                    className={`border border-black p-0 text-center align-middle font-bold tabular-nums leading-none ${
                      stat.isStoreClosed
                        ? 'pdf-col-closed-td'
                        : stat.isHoliday
                          ? 'pdf-col-holiday-td pdf-col-holiday-work'
                          : stat.isSunday
                            ? 'pdf-col-sunday-td pdf-col-sunday-work'
                            : ''
                    }`}
                    style={{ fontSize: `${page1Layout.cellFontPx}px` }}
                  >
                    {stat.abertura}
                  </td>
                ))}
              </tr>
              <tr className="bg-gray-50" style={{ height: `${page1Layout.rowHeightPx}px` }}>
                <td
                  className="border border-black px-1 py-0 font-black uppercase tracking-tight truncate align-middle"
                  style={{ fontSize: `${page1Layout.footerLabelFontPx}px` }}
                >
                  Turno Fechamento
                </td>
                {dailyStats.map(stat => (
                  <td
                    key={stat.num}
                    className={`border border-black p-0 text-center align-middle font-bold tabular-nums leading-none ${
                      stat.isStoreClosed
                        ? 'pdf-col-closed-td'
                        : stat.isHoliday
                          ? 'pdf-col-holiday-td pdf-col-holiday-work'
                          : stat.isSunday
                            ? 'pdf-col-sunday-td pdf-col-sunday-work'
                            : ''
                    }`}
                    style={{ fontSize: `${page1Layout.cellFontPx}px` }}
                  >
                    {stat.fechamento}
                  </td>
                ))}
              </tr>
              <tr className="bg-gray-100" style={{ height: `${page1Layout.rowHeightPx}px` }}>
                <td
                  className="border border-black px-1 py-0 font-black uppercase tracking-tight truncate align-middle"
                  style={{ fontSize: `${page1Layout.footerLabelFontPx}px` }}
                >
                  Folgas / Ausências
                </td>
                {dailyStats.map(stat => (
                  <td
                    key={stat.num}
                    className={`border border-black p-0 text-center align-middle font-bold tabular-nums leading-none ${
                      stat.isStoreClosed
                        ? 'pdf-col-closed-td'
                        : stat.isHoliday
                          ? 'pdf-col-holiday-td pdf-col-holiday-off'
                          : stat.isSunday
                            ? 'pdf-col-sunday-td pdf-col-sunday-off'
                            : ''
                    }`}
                    style={{ fontSize: `${page1Layout.cellFontPx}px` }}
                  >
                    {stat.folgas}
                  </td>
                ))}
              </tr>
              <tr className="bg-gray-200" style={{ height: `${page1Layout.rowHeightPx}px` }}>
                <td
                  className="border border-black px-1 py-0 font-black uppercase tracking-tight truncate align-middle"
                  style={{ fontSize: `${page1Layout.footerLabelFontPx + 0.5}px` }}
                >
                  Equipe Disponível
                </td>
                {dailyStats.map(stat => (
                  <td
                    key={stat.num}
                    className={`border border-black p-0 text-center align-middle font-black tabular-nums leading-none ${
                      stat.isStoreClosed
                        ? 'pdf-col-closed-td'
                        : stat.isHoliday
                          ? 'pdf-col-holiday-td pdf-col-holiday-off'
                          : stat.isSunday
                            ? 'pdf-col-sunday-td pdf-col-sunday-off'
                            : ''
                    }`}
                    style={{ fontSize: `${page1Layout.cellFontPx + 0.5}px` }}
                  >
                    {stat.disponivel}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Rodapé da Página 1 */}
        <div className="border-t border-black pt-1.5 mt-2 flex items-center justify-between text-[9px] font-bold shrink-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-black uppercase tracking-wider">Legenda:</span>
            <span><strong>Em branco</strong> Trabalho</span>
            <span><strong>F</strong> Folga Semanal</span>
            <span><strong>FF</strong> Compensatória Feriado</span>
            <span><strong>FE</strong> Férias</span>
            <span><strong>AT</strong> Atestado Médico</span>
            <span><strong>DO</strong> Day Off</span>
            <span><strong>LF</strong> Loja Fechada</span>
            <span><strong>C</strong> Curso</span>
            <span><strong className="font-mono">///</strong> Sem Vínculo / Fim Contrato</span>
          </div>
          <div className="font-black uppercase tracking-widest text-right">
            Página 1 de {totalPages} • {isPartialPeriod ? periodSubtitleLabel : 'Grade Mensal Oficial'}
          </div>
        </div>
      </section>

      {/* ========================================================================================= */}
      {/* PÁGINA 2: DEMAIS INFORMAÇÕES (DIRETRIZES, AFASTAMENTOS, ALMOÇOS E RECADOS)                */}
      {/* ========================================================================================= */}
      <section className="print-page print-page-2">
        {/* Header da Página 2 */}
        <div className="flex justify-between items-end border-b-2 border-black pb-1.5 mb-2.5 shrink-0">
          <div>
            <div className="flex items-center gap-3">
              <span className="text-[14px] font-black tracking-widest uppercase bg-black text-white px-2 py-0.5">
                RI HAPPY
              </span>
              <h2 className="text-[20px] font-black tracking-tight leading-none uppercase">
                DIRETRIZES & INFORMAÇÕES OPERACIONAIS
              </h2>
            </div>
            <p className="text-[11px] font-bold text-gray-700 uppercase mt-0.5 tracking-wider">
              {periodSubtitleLabel} • Procedimentos, Afastamentos e Intervalos
            </p>
          </div>
          <div className="text-right">
            <span className="text-[10px] font-black uppercase tracking-wider block">
              Diretrizes de Loja
            </span>
            <span className="text-[9px] font-semibold text-gray-600 block">
              Emitido em {generationTimestamp}
            </span>
          </div>
        </div>

        {/* Conteúdo Central da Página 2 em 4 Blocos Estruturados */}
        <div className="flex-1 grid grid-cols-2 gap-3 overflow-hidden text-[10px]">
          
          {/* Card 1: Afastamentos e Eventos */}
          <div className="border-2 border-black p-2.5 flex flex-col justify-between">
            <h3 className="font-black uppercase text-[11px] border-b-2 border-black pb-1 mb-2 text-center bg-gray-100">
              1. AFASTAMENTOS & EVENTOS DO MÊS
            </h3>
            <div className="grid grid-cols-2 gap-2 flex-1">
              
              {/* Férias */}
              <div className="border border-black p-1.5 flex flex-col">
                <h4 className="font-black text-[9.5px] bg-gray-200 text-center py-0.5 mb-1 uppercase">
                  Férias Programadas
                </h4>
                <div className="space-y-1 flex-1 overflow-hidden">
                  {onVacation.length > 0 ? onVacation.map(e => {
                    const s = e.vacationStart!.split('-').reverse().join('/');
                    const end = e.vacationEnd!.split('-').reverse().join('/');
                    return (
                      <div key={e.id} className="text-[9px] font-bold uppercase leading-tight">
                        • {getShortName(e.name, employees)}: {s.substring(0, 5)} a {end.substring(0, 5)}
                      </div>
                    );
                  }) : (
                    <div className="text-[9px] font-medium text-gray-500 italic text-center py-2">
                      Nenhuma férias no período
                    </div>
                  )}
                </div>
              </div>

              {/* Atestados */}
              <div className="border border-black p-1.5 flex flex-col">
                <h4 className="font-black text-[9.5px] bg-gray-200 text-center py-0.5 mb-1 uppercase">
                  Atestados / Licenças
                </h4>
                <div className="space-y-1 flex-1 overflow-hidden">
                  {onMedicalLeave.length > 0 ? onMedicalLeave.map(e => {
                    if (e.atestadoStart && e.atestadoEnd) {
                      const retDate = new Date(e.atestadoEnd + 'T00:00:00');
                      retDate.setDate(retDate.getDate() + 1);
                      const retStr = retDate.toLocaleDateString('pt-BR').substring(0, 5);
                      return (
                        <div key={e.id} className="text-[9px] font-bold uppercase leading-tight">
                          • {getShortName(e.name, employees)}: Retorno {retStr}
                        </div>
                      );
                    }
                    const atDays = (e.shifts[monthKey] || []).map((s, i) => s === 'AT' ? String(i + 1) : null).filter(Boolean);
                    return (
                      <div key={e.id} className="text-[9px] font-bold uppercase leading-tight">
                        • {getShortName(e.name, employees)}: Dia {atDays.join(', ')}
                      </div>
                    );
                  }) : (
                    <div className="text-[9px] font-medium text-gray-500 italic text-center py-2">
                      Nenhum atestado registrado
                    </div>
                  )}
                </div>
              </div>

              {/* Aniversariantes */}
              <div className="border border-black p-1.5 flex flex-col">
                <h4 className="font-black text-[9.5px] bg-gray-200 text-center py-0.5 mb-1 uppercase">
                  Aniversariantes (Day Off)
                </h4>
                <div className="space-y-1 flex-1 overflow-hidden">
                  {birthdaysInMonth.length > 0 ? birthdaysInMonth.map(e => (
                    <div key={e.id} className="text-[9px] font-bold uppercase leading-tight">
                      • Dia {e.birthday?.split('-')[2]} — {getShortName(e.name, employees)}
                    </div>
                  )) : (
                    <div className="text-[9px] font-medium text-gray-500 italic text-center py-2">
                      Nenhum aniversariante
                    </div>
                  )}
                </div>
              </div>

              {/* Feriados */}
              <div className="border border-black p-1.5 flex flex-col">
                <h4 className="font-black text-[9.5px] bg-gray-200 text-center py-0.5 mb-1 uppercase">
                  Feriados no Mês
                </h4>
                <div className="space-y-1 flex-1 overflow-hidden">
                  {holidaysInMonth.length > 0 ? holidaysInMonth.map(h => (
                    <div key={h.id} className="text-[9px] font-bold uppercase leading-tight">
                      • {h.date.split('-').reverse().join('/').substring(0, 5)} — {h.name}
                    </div>
                  )) : (
                    <div className="text-[9px] font-medium text-gray-500 italic text-center py-2">
                      Nenhum feriado no mês
                    </div>
                  )}
                </div>
              </div>

            </div>
          </div>

          {/* Card 2: Horários e Slots de Almoço */}
          <div className="border-2 border-black p-2.5 flex flex-col justify-between">
            <h3 className="font-black uppercase text-[11px] border-b-2 border-black pb-1 mb-2 text-center bg-gray-100">
              2. HORÁRIOS DE REFEIÇÃO / INTERVALO (ALMOÇO)
            </h3>
            
            <div className="grid grid-cols-2 gap-2 flex-1">
              <div className="border border-black p-2 flex flex-col justify-between">
                <h4 className="font-black text-[9.5px] bg-gray-200 text-center py-0.5 mb-1.5 uppercase">
                  Janelas por Turno (1h Intervalo)
                </h4>
                <div className="text-[9px] font-bold space-y-1">
                  <div className="flex justify-between border-b border-gray-300 pb-0.5">
                    <span>Aprendiz (Fixo)</span>
                    <span className="font-black">12h45 (15 min)</span>
                  </div>
                  <div className="flex justify-between border-b border-gray-300 pb-0.5">
                    <span>Semana • Abertura</span>
                    <span className="font-black">13h00–15h00 (13h30)</span>
                  </div>
                  <div className="flex justify-between border-b border-gray-300 pb-0.5">
                    <span>Semana • Fechamento</span>
                    <span className="font-black">15h00–17h00 (16h00)</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Domingo • 11h50–21h14</span>
                    <span className="font-black">14h00–17h30 (1h)</span>
                  </div>
                </div>
                <p className="text-[8px] text-gray-600 font-semibold mt-1.5 pt-1 border-t border-gray-200 leading-tight">
                  * Horário entre parênteses indica o centro preferencial do turno.
                </p>
              </div>

              <div className="border border-black p-2 flex flex-col justify-between">
                <h4 className="font-black text-[9.5px] bg-gray-200 text-center py-0.5 mb-1.5 uppercase">
                  Capacidade Simultânea (Meta 70% Loja)
                </h4>
                <div className="text-[9px] font-bold space-y-1">
                  <div className="flex justify-between border-b border-gray-300 pb-0.5">
                    <span>Até 5 presentes</span>
                    <span className="font-black">Máx. 1 por vez</span>
                  </div>
                  <div className="flex justify-between border-b border-gray-300 pb-0.5">
                    <span>6 a 8 presentes</span>
                    <span className="font-black">Máx. 2 simultâneos</span>
                  </div>
                  <div className="flex justify-between border-b border-gray-300 pb-0.5">
                    <span>9+ presentes</span>
                    <span className="font-black">Máx. 30% (mín. 70% loja)</span>
                  </div>
                  <div className="flex justify-between border-b border-gray-300 pb-0.5">
                    <span>Limite por Turno</span>
                    <span className="font-black">Mín. 70% do turno ativo</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Cobertura de Caixa</span>
                    <span className="font-black">Revezamento + Cobridor</span>
                  </div>
                </div>
                <p className="text-[8px] text-gray-600 font-semibold mt-1.5 pt-1 border-t border-gray-200 leading-tight">
                  * Caixas nunca saem juntos; cobertura automática quando houver 1 CX.
                </p>
              </div>
            </div>
          </div>

          {/* Card 3: Funções Correlatas e Saídas */}
          <div className="border-2 border-black p-2.5 flex flex-col justify-between">
            <h3 className="font-black uppercase text-[11px] border-b-2 border-black pb-1 mb-2 text-center bg-gray-100">
              3. FUNÇÕES (CORRELATAS) & HORÁRIOS DE SAÍDA
            </h3>
            
            <div className="grid grid-cols-2 gap-2 flex-1">
              <div className="border border-black p-2 flex flex-col justify-between">
                <h4 className="font-black text-[9.5px] bg-gray-200 text-center py-0.5 mb-1.5 uppercase">
                  Horários Oficiais de Saída
                </h4>
                <div className="text-[9.5px] font-bold space-y-1.5">
                  <div className="flex justify-between border-b border-gray-300 pb-1">
                    <span>19h24</span> <span className="font-black">Saída Abertura (10h)</span>
                  </div>
                  <div className="flex justify-between border-b border-gray-300 pb-1">
                    <span>22h00</span> <span className="font-black">Saída Fechamento (12h36)</span>
                  </div>
                  <div className="flex justify-between">
                    <span>21h14</span> <span className="font-black">Saída Domingo (11h50)</span>
                  </div>
                </div>
                <div className="text-[8px] font-bold border border-black p-1 bg-gray-50 mt-2 text-center leading-tight">
                  * FERIADOS: Pausas de 15 min a partir das 14h, 1 por vez.
                </div>
              </div>

              <div className="border border-black p-2 flex flex-col justify-between">
                <h4 className="font-black text-[9.5px] bg-gray-200 text-center py-0.5 mb-1.5 uppercase">
                  Funções Oficiais (Correlatas)
                </h4>
                <div className="text-[9px] font-bold space-y-1">
                  <div className="flex items-center gap-1.5">
                    <span className="w-6 text-center font-black border border-black bg-emerald-100">CX</span>
                    <span>Caixa e Checkout</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-6 text-center font-black border border-black bg-cyan-100">PC</span>
                    <span>Pacote e Embalagem</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-6 text-center font-black border border-black bg-indigo-100">AP</span>
                    <span>Apoio / Reposição</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-6 text-center font-black border border-black bg-orange-100">VEND</span>
                    <span>Vendas e Atendimento</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-6 text-center font-black border border-black bg-purple-100">FISC</span>
                    <span>Fiscalização de Salão</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-6 text-center font-black border border-black bg-amber-100">ESTQ</span>
                    <span>Estoque e Abastecimento</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Card 4: Recados & Assinatura da Gerência */}
          <div className="border-2 border-black p-2.5 flex flex-col justify-between">
            <h3 className="font-black uppercase text-[11px] border-b-2 border-black pb-1 mb-2 text-center bg-gray-100">
              4. MURAL DE RECADOS DA GERÊNCIA & CIÊNCIA
            </h3>
            
            <div className="border border-black p-2 flex-1 flex flex-col justify-between mb-2">
              <div className="text-[9.5px] font-bold p-1 whitespace-pre-wrap leading-tight text-gray-800">
                {monthNotes && monthNotes.trim().length > 0 
                  ? monthNotes 
                  : 'Nenhum recado cadastrado para este mês. Todas as regras trabalhistas (CLT) e combinados operacionais estão em pleno vigor.'}
              </div>
              <div className="text-[8px] font-bold text-gray-500 border-t border-gray-200 pt-1 mt-1">
                Conforme Art. 67 da CLT e regras internas da Ri Happy Brinquedos.
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-black text-[9px]">
              <div className="text-center">
                <div className="border-b border-black pb-6 mb-1"></div>
                <span className="font-black uppercase block">Gerência da Loja</span>
                <span className="text-[8px] text-gray-500">Visto e Homologação</span>
              </div>
              <div className="text-center">
                <div className="border-b border-black pb-6 mb-1"></div>
                <span className="font-black uppercase block">Líder Operacional</span>
                <span className="text-[8px] text-gray-500">Conferência de Turnos</span>
              </div>
            </div>
          </div>

        </div>

        {/* Rodapé da Página 2 */}
        <div className="border-t border-black pt-1.5 mt-2 flex items-center justify-between text-[9px] font-bold shrink-0">
          <div className="text-gray-600">
            Ri Happy Brinquedos • Gestão de Escalas e Rotinas Operacionais
          </div>
          <div className="font-black uppercase tracking-widest text-right">
            Página 2 de {totalPages} • Informações e Diretrizes
          </div>
        </div>
      </section>

      {/* ========================================================================================= */}
      {/* PÁGINA 3: ESCALA DOS DOMINGOS (EM FORMA DE GRADE - FOCO SE TRABALHA OU FOLGA)              */}
      {/* ========================================================================================= */}
      {sundays.length > 0 && (
      <section className="print-page print-page-3">
        {/* Header da Página 3 */}
        <div className="flex justify-between items-end border-b-2 border-black pb-1.5 mb-2.5 shrink-0">
          <div>
            <div className="flex items-center gap-3">
              <span className="text-[14px] font-black tracking-widest uppercase bg-black text-white px-2 py-0.5">
                RI HAPPY
              </span>
              <h2 className="text-[20px] font-black tracking-tight leading-none uppercase">
                ESCALA EXCLUSIVA DE DOMINGOS (CLT)
              </h2>
            </div>
            <p className="text-[11px] font-bold text-gray-700 uppercase mt-0.5 tracking-wider">
              {periodSubtitleLabel} • Revezamento Dominical (Máx. 2 Domingos Consecutivos — Art. 67 CLT)
            </p>
          </div>
          <div className="text-right">
            <span className="text-[10px] font-black uppercase tracking-wider block bg-black text-white px-2 py-0.5">
              Escala de Domingos
            </span>
            <span className="text-[9px] font-semibold text-gray-600 block mt-0.5">
              Emitido em {generationTimestamp}
            </span>
          </div>
        </div>

        {/* Tabela Grade de Domingos */}
        <div className="flex-1 flex flex-col justify-start overflow-hidden">
          <table className="w-full border-collapse border-2 border-black" style={{ fontSize: '9px' }}>
            <thead>
              <tr className="bg-gray-200">
                <th className="border border-black p-1.5 text-left w-56 uppercase font-black">
                  Colaborador
                </th>
                {sundays.map(d => (
                  <th
                    key={d.num}
                    className={`border border-black p-1.5 text-center ${
                      d.isStoreClosed
                        ? 'pdf-col-closed-th'
                        : d.isHoliday
                          ? 'pdf-col-holiday-th'
                          : 'pdf-col-sunday-th'
                    }`}
                  >
                    <div className="font-black text-[11px]">
                      DOMINGO {String(d.num).padStart(2, '0')}/{String(currentMY.month + 1).padStart(2, '0')}
                    </div>
                    <div
                      className={`text-[8px] font-bold uppercase ${
                        d.isStoreClosed ? 'text-slate-200' : 'text-gray-800'
                      }`}
                    >
                      Dia {d.num}
                      {d.isStoreClosed ? ' • LOJA FECHADA' : d.isHoliday ? ' • FERIADO' : ''}
                    </div>
                  </th>
                ))}
                <th className="border border-black p-1 text-center w-20 uppercase font-black bg-gray-200">
                  Total Trab.
                </th>
                <th className="border border-black p-1 text-center w-20 uppercase font-black bg-gray-200">
                  Total Folgas
                </th>
                <th className="border border-black p-1 text-center w-28 uppercase font-black bg-gray-200">
                  Status CLT
                </th>
              </tr>
            </thead>
            <tbody>
              {activeEmployees.map(emp => {
                // Counts for Sundays
                let workedSundaysCount = 0;
                let offSundaysCount = 0;
                let consecutiveSundayStreak = 0;
                let hasSundayViolation = false;

                const sundayStatuses = sundays.map(d => {
                  const isOut = !isEmployeeActiveOnDay(emp, d.dateStr, monthKey, d.num - 1);
                  const shift = isOut ? 'N/A' : (emp.shifts[monthKey]?.[d.num - 1] || 'T');
                  const isWorking = isWorkingShift(shift);

                  // Marco zero do 1x1 (20/12/2026): 13/12 não conta.
                  if (d.dateStr === SUNDAY_ONE_BY_ONE_EFFECTIVE_DATE) consecutiveSundayStreak = 0;
                  if (isWorking) {
                    workedSundaysCount++;
                    consecutiveSundayStreak++;
                    // 1x1 na nova jornada: 2º domingo seguido já quebra.
                    if (consecutiveSundayStreak > maxConsecutiveSundaysOnDate(d.dateStr)) {
                      hasSundayViolation = true;
                    }
                  } else {
                    consecutiveSundayStreak = 0;
                    if (shift !== 'N/A' && shift !== 'LF') offSundaysCount++;
                  }

                  return {
                    dayNum: d.num,
                    isOut,
                    shift,
                    isWorking,
                  };
                });


                return (
                  <tr key={emp.id} className="hover:bg-gray-50">
                    {/* Nome do Colaborador */}
                    <td className="border border-black px-2 py-1 font-black uppercase truncate max-w-[200px]">
                      {getShortName(emp.name, activeEmployees)}
                    </td>

                    {/* Colunas dos Domingos: FOCO EM TRABALHA OU FOLGA */}
                    {sundayStatuses.map(s => {
                      if (s.isOut || s.shift === 'N/A') {
                        return (
                          <td
                            key={s.dayNum}
                            className="border border-black p-1 text-center font-mono font-black tracking-tighter pdf-cell-na"
                          >
                            ///
                          </td>
                        );
                      }

                      if (s.shift === 'LF') {
                        return (
                          <td
                            key={s.dayNum}
                            className="border border-black p-1 text-center font-black pdf-col-closed-td"
                          >
                            LOJA FECHADA
                          </td>
                        );
                      }

                      if (s.shift === 'FE') {
                        return (
                          <td key={s.dayNum} className="border border-black p-1 text-center font-black bg-gray-200">
                            FÉRIAS
                          </td>
                        );
                      }

                      if (s.shift === 'AT') {
                        return (
                          <td key={s.dayNum} className="border border-black p-1 text-center font-black bg-gray-200">
                            ATESTADO
                          </td>
                        );
                      }

                      if (s.shift === 'DO') {
                        return (
                          <td key={s.dayNum} className="border border-black p-1 text-center font-black bg-gray-200">
                            DAY OFF
                          </td>
                        );
                      }

                      if (s.isWorking) {
                        return (
                          <td key={s.dayNum} className="border border-black p-1 text-center font-black bg-gray-100">
                            <span className="block py-0.5 border border-black bg-white">
                              TRABALHA
                            </span>
                          </td>
                        );
                      }

                      return (
                        <td key={s.dayNum} className="border border-black p-1 text-center font-black">
                          <span className="block py-0.5 border border-black bg-gray-100">
                            FOLGA
                          </span>
                        </td>
                      );
                    })}

                    {/* Total de Domingos Trabalhados */}
                    <td className="border border-black px-1 py-1 text-center font-black text-[10px]">
                      {workedSundaysCount}D
                    </td>

                    {/* Total de Domingos de Folga */}
                    <td className="border border-black px-1 py-1 text-center font-black text-[10px]">
                      {offSundaysCount}D
                    </td>

                    {/* Status de Conformidade CLT */}
                    <td className={`border border-black px-1 py-1 text-center font-black text-[8.5px] uppercase ${
                      hasSundayViolation ? 'bg-black text-white' : 'text-black'
                    }`}>
                      {hasSundayViolation ? 'QUEBRA 1x1' : '✓ CONFORME'}
                    </td>
                  </tr>
                );
              })}
            </tbody>

            {/* Linha de Totalização por Domingo */}
            <tfoot>
              <tr className="bg-gray-200 font-black">
                <td className="border border-black px-2 py-1 uppercase text-right">
                  TOTAL PRESENTES NO DOMINGO:
                </td>
                {sundays.map(d => {
                  const workingCount = activeEmployees.filter(emp => {
                    const isOut = !isEmployeeActiveOnDay(emp, d.dateStr, monthKey, d.num - 1);
                    const shift = isOut ? 'N/A' : (emp.shifts[monthKey]?.[d.num - 1] || 'T');
                    return isWorkingShift(shift);
                  }).length;

                  return (
                    <td key={d.num} className="border border-black p-1 text-center font-black text-[10px]">
                      {workingCount} CLT
                    </td>
                  );
                })}
                <td colSpan={3} className="border border-black px-2 py-1 text-center text-[8.5px] uppercase">
                  Mínimo de Loja Respeitado
                </td>
              </tr>
            </tfoot>
          </table>

          {/* Quadro Explicativo da Lei dos Domingos */}
          <div className="mt-3 grid grid-cols-2 gap-3 text-[9.5px]">
            <div className="border-2 border-black p-2 flex flex-col justify-between">
              <div>
                <h4 className="font-black uppercase text-[10px] border-b border-black pb-0.5 mb-1 bg-gray-100 px-1">
                  Regras Legais de Revezamento de Domingo (CLT)
                </h4>
                <p className="font-bold leading-tight text-gray-800">
                  1. Na nova jornada Seg–Dom/5x2, o revezamento de domingos é 1x1 a partir do domingo 20/12/2026: trabalha um domingo e folga o próximo (13/12/2026 não conta; antes valia o teto de 2 domingos seguidos).
                </p>
                <p className="font-bold leading-tight text-gray-800 mt-1">
                  2. As 2 folgas da semana 5x2 são marcadas como 1ª e 2ª folga; o contador x/5 pausa na 1ª folga e continua depois dela.
                </p>
                <p className="font-bold leading-tight text-gray-800 mt-1">
                  3. A presença mínima de loja aos domingos foi distribuída de forma equitativa entre toda a equipe.
                </p>
              </div>
            </div>

            <div className="border-2 border-black p-2 flex flex-col justify-between">
              <div>
                <h4 className="font-black uppercase text-[10px] border-b border-black pb-0.5 mb-1 bg-gray-100 px-1">
                  Ciência e Homologação Dominical
                </h4>
                <div className="grid grid-cols-2 gap-3 pt-3 text-[8.5px]">
                  <div className="text-center">
                    <div className="border-b border-black pb-4 mb-1"></div>
                    <span className="font-black uppercase block">Gerente de Loja</span>
                    <span className="text-[7.5px] text-gray-500">Assinatura do Responsável</span>
                  </div>
                  <div className="text-center">
                    <div className="border-b border-black pb-4 mb-1"></div>
                    <span className="font-black uppercase block">Representante da Equipe</span>
                    <span className="text-[7.5px] text-gray-500">Ciência dos Colaboradores</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Rodapé da Página 3 */}
        <div className="border-t border-black pt-1.5 mt-2 flex items-center justify-between text-[9px] font-bold shrink-0">
          <div className="text-gray-600">
            Escala Dominical Ri Happy • Auditoria CLT de Revezamento de Domingos
          </div>
          <div className="font-black uppercase tracking-widest text-right">
            Página 3 de {totalPages} • Escala Exclusiva de Domingos
          </div>
        </div>
      </section>
      )}
    </div>
  );
};
