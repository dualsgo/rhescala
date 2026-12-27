import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Employee } from '../types';
import { Icon } from './Icon';

export interface CommandPaletteAction {
  id: string;
  label: string;
  subtitle?: string;
  icon: string;
  shortcut?: string;
  category: 'Ações rápidas' | 'Navegação' | 'Colaboradores';
  onSelect: () => void;
}

interface CommandPaletteModalProps {
  isOpen: boolean;
  onClose: () => void;
  employees: Employee[];
  onNavigate: (view: string) => void;
  onOpenEmployeeCard: (emp: Employee) => void;
  onEditEmployee?: (empId: string) => void;
  onManualSave?: () => void;
  onOpenAlerts?: () => void;
  onToggleDensityMode?: () => void;
  densityMode?: 'clean' | 'audit';
  onToggleEdit?: () => void;
  isEditable?: boolean;
  onPrint?: () => void;
  onExportCsv?: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  isOpen,
  onClose,
  employees,
  onNavigate,
  onOpenEmployeeCard,
  onEditEmployee,
  onManualSave,
  onOpenAlerts,
  onToggleDensityMode,
  densityMode = 'clean',
  onToggleEdit,
  isEditable = false,
  onPrint,
  onExportCsv,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [isOpen]);

  const items = useMemo<CommandPaletteAction[]>(() => {
    const base: CommandPaletteAction[] = [];

    if (onManualSave) {
      base.push({
        id: 'act-save',
        label: 'Salvar alterações agora',
        subtitle: 'Gravar escala e sincronizar com a planilha',
        icon: 'save',
        shortcut: 'Ctrl+S',
        category: 'Ações rápidas',
        onSelect: onManualSave,
      });
    }
    if (onToggleEdit) {
      base.push({
        id: 'act-edit-mode',
        label: isEditable ? 'Bloquear modo de edição da grade' : 'Ativar modo de edição da grade',
        subtitle: 'Alternar proteção contra cliques acidentais nas células',
        icon: isEditable ? 'edit_off' : 'edit',
        category: 'Ações rápidas',
        onSelect: onToggleEdit,
      });
    }
    if (onToggleDensityMode) {
      base.push({
        id: 'act-audit-mode',
        label: densityMode === 'audit' ? 'Voltar para Visão Limpa da grade' : 'Ativar Modo Auditoria na grade',
        subtitle: 'Exibir ou ocultar microcontadores de ciclo (1/5, domingos 1x1)',
        icon: 'troubleshoot',
        category: 'Ações rápidas',
        onSelect: onToggleDensityMode,
      });
    }
    if (onOpenAlerts) {
      base.push({
        id: 'act-alerts',
        label: 'Abrir Central de Alertas',
        subtitle: 'Inconformidades CLT, folgas Seg–Dom e resolução em lote',
        icon: 'warning',
        category: 'Ações rápidas',
        onSelect: onOpenAlerts,
      });
    }
    if (onPrint) {
      base.push({
        id: 'act-print',
        label: 'Imprimir ou exportar escala em PDF',
        subtitle: 'Formato A4 paisagem oficial',
        icon: 'print',
        category: 'Ações rápidas',
        onSelect: onPrint,
      });
    }
    if (onExportCsv) {
      base.push({
        id: 'act-csv',
        label: 'Exportar escala em planilha CSV',
        subtitle: 'Compatível com Excel e Google Sheets',
        icon: 'table_view',
        category: 'Ações rápidas',
        onSelect: onExportCsv,
      });
    }

    const screens: Array<{ id: string; view: string; label: string; subtitle: string; icon: string }> = [
      { id: 'nav-grid', view: 'grid', label: 'Ir para Grade Mensal', subtitle: 'Tabela principal de turnos e folgas', icon: 'grid_view' },
      { id: 'nav-analysis', view: 'analysis', label: 'Ir para Escala Semanal / Individual', subtitle: 'Calendário Seg–Dom e PNG por colaborador', icon: 'calendar_view_week' },
      { id: 'nav-team', view: 'team', label: 'Ir para Equipe e Cadastros', subtitle: 'Colaboradores, férias, atestados e contratos', icon: 'groups' },
      { id: 'nav-requests', view: 'requests', label: 'Ir para Solicitações', subtitle: 'Pedidos de folga, trocas e histórico', icon: 'assignment' },
      { id: 'nav-jornada', view: 'jornada', label: 'Ir para Parâmetros de Jornada', subtitle: 'Horários padrão, almoços e regras de domingo', icon: 'schedule' },
      { id: 'nav-feriados', view: 'feriados', label: 'Ir para Feriados da Loja', subtitle: 'Nacionais, estaduais, municipais e loja fechada', icon: 'event_busy' },
      { id: 'nav-ff', view: 'worked-holidays', label: 'Ir para Créditos de Feriado (FF)', subtitle: 'Controle de folgas compensatórias', icon: 'list_alt' },
      { id: 'nav-daily', view: 'daily', label: 'Ir para Resumo Diário e Almoços', subtitle: 'Presentes por turno e escala do dia', icon: 'today' },
      { id: 'nav-data', view: 'data', label: 'Ir para Dados, Backup e Senhas', subtitle: 'Exportação JSON, vendas e manutenção', icon: 'storage' },
    ];

    for (const s of screens) {
      base.push({
        id: s.id,
        label: s.label,
        subtitle: s.subtitle,
        icon: s.icon,
        category: 'Navegação',
        onSelect: () => onNavigate(s.view),
      });
    }

    const activeEmployees = employees.filter(e => e.status === 'active');
    for (const emp of activeEmployees) {
      const matText = emp.matricula ? ` • Mat. ${emp.matricula}` : '';
      base.push({
        id: `emp-card-${emp.id}`,
        label: emp.name,
        subtitle: `${emp.cargo || emp.role || 'Colaborador'} • ${emp.workPeriod || '10h às 19h24'}${matText}`,
        icon: 'person',
        category: 'Colaboradores',
        onSelect: () => {
          if (onEditEmployee) onEditEmployee(emp.id);
          else onOpenEmployeeCard(emp);
        },
      });
    }

    return base;
  }, [
    employees,
    onNavigate,
    onOpenEmployeeCard,
    onEditEmployee,
    onManualSave,
    onOpenAlerts,
    onToggleDensityMode,
    densityMode,
    onToggleEdit,
    isEditable,
    onPrint,
    onExportCsv,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 18);
    return items
      .filter(
        it =>
          it.label.toLowerCase().includes(q) ||
          (it.subtitle || '').toLowerCase().includes(q) ||
          it.category.toLowerCase().includes(q)
      )
      .slice(0, 24);
  }, [items, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!isOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex(prev => (filtered.length === 0 ? 0 : (prev + 1) % filtered.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex(prev => (filtered.length === 0 ? 0 : (prev - 1 + filtered.length) % filtered.length));
    } else if (e.key === 'Enter' && filtered[activeIndex]) {
      e.preventDefault();
      const target = filtered[activeIndex];
      onClose();
      target.onSelect();
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-start justify-center pt-[10vh] px-4 bg-zinc-950/50 animate-fade-in"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Busca e comando rápido"
        data-testid="command-palette-modal"
        onClick={e => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="w-full max-w-xl bg-white dark:bg-zinc-900 border border-[#E2E6EC] dark:border-zinc-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[75vh]"
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[#E2E6EC] dark:border-zinc-800">
          <Icon name="search" className="text-lg text-[#5B6774] shrink-0" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Buscar colaborador, tela ou ação (ex.: Maria, Férias, Auditoria, PDF)..."
            aria-label="Campo de busca rápida"
            className="flex-1 bg-transparent text-[15px] text-[#17202A] dark:text-zinc-100 placeholder:text-[#5B6774] outline-none"
          />
          <kbd className="px-2 py-0.5 rounded bg-[#F7F8FA] dark:bg-zinc-800 border border-[#E2E6EC] dark:border-zinc-700 text-[11px] font-mono text-[#5B6774]">
            Esc
          </kbd>
        </div>

        <div className="overflow-y-auto custom-scrollbar p-2 space-y-0.5">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#5B6774]">
              Nenhum colaborador, tela ou ação encontrado para "{query}".
            </div>
          ) : (
            filtered.map((item, idx) => {
              const isSelected = idx === activeIndex;
              const showCategoryHeader = idx === 0 || filtered[idx - 1].category !== item.category;
              return (
                <React.Fragment key={item.id}>
                  {showCategoryHeader && (
                    <div className="px-2.5 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[#5B6774] dark:text-zinc-400">
                      {item.category}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      onClose();
                      item.onSelect();
                    }}
                    className={`w-full min-h-[40px] px-3 py-2 rounded-lg flex items-center justify-between gap-3 text-left transition-colors ${
                      isSelected
                        ? 'bg-orange-50 dark:bg-orange-950/40 text-[#17202A] dark:text-zinc-100 border border-orange-200 dark:border-orange-800/60'
                        : 'text-[#17202A] dark:text-zinc-200 hover:bg-[#F7F8FA] dark:hover:bg-zinc-800/70 border border-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        name={item.icon}
                        className={`text-base shrink-0 ${isSelected ? 'text-orange-600 dark:text-orange-400' : 'text-[#5B6774]'}`}
                      />
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold truncate">{item.label}</div>
                        {item.subtitle && (
                          <div className="text-xs text-[#5B6774] dark:text-zinc-400 truncate">{item.subtitle}</div>
                        )}
                      </div>
                    </div>
                    {item.shortcut && (
                      <kbd className="px-1.5 py-0.5 rounded bg-[#F1F4F8] dark:bg-zinc-800 border border-[#E2E6EC] dark:border-zinc-700 text-[11px] font-mono text-[#5B6774] shrink-0">
                        {item.shortcut}
                      </kbd>
                    )}
                  </button>
                </React.Fragment>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-[#E2E6EC] dark:border-zinc-800 bg-[#F7F8FA] dark:bg-zinc-900/80 flex items-center justify-between text-xs text-[#5B6774]">
          <span>Use ↑↓ para navegar e Enter para executar</span>
          <span>Atalho global: Ctrl+K</span>
        </div>
      </div>
    </div>
  );
};
