import { useState, useCallback } from 'react';

export type DayTypeFilter = 'all' | 'sunday' | 'holiday' | 'week';
export type ContractTypeFilter = 'all' | 'clt' | 'sazonal';

export interface ScheduleFiltersState {
  filter: DayTypeFilter;
  contractFilter: ContractTypeFilter;
  onlyWorkingToday: boolean;
  selectedGroup: string | null;
  hasActiveFilters: boolean;
  setFilter: (filter: DayTypeFilter) => void;
  setContractFilter: (contractFilter: ContractTypeFilter) => void;
  setOnlyWorkingToday: (value: boolean | ((prev: boolean) => boolean)) => void;
  toggleOnlyWorkingToday: () => void;
  setSelectedGroup: (group: string | null) => void;
  clearFilters: () => void;
}

/**
 * Hook puro para gerenciar o estado dos filtros da grade de escala.
 * Não acessa storage nem regras do motor, focando exclusivamente no estado de UI de filtros.
 */
export function useScheduleFilters(): ScheduleFiltersState {
  const [filter, setFilter] = useState<DayTypeFilter>('week');
  const [contractFilter, setContractFilter] = useState<ContractTypeFilter>('all');
  const [onlyWorkingToday, setOnlyWorkingTodayState] = useState(false);
  const [selectedGroup, setSelectedGroupState] = useState<string | null>(null);

  const setOnlyWorkingToday = useCallback((value: boolean | ((prev: boolean) => boolean)) => {
    setOnlyWorkingTodayState(prev => {
      const next = typeof value === 'function' ? value(prev) : value;
      if (next) {
        setSelectedGroupState(curr => (curr === 'Folgas/Outros' ? null : curr));
      }
      return next;
    });
  }, []);

  const toggleOnlyWorkingToday = useCallback(() => {
    setOnlyWorkingTodayState(prev => {
      const next = !prev;
      if (next) {
        setSelectedGroupState(curr => (curr === 'Folgas/Outros' ? null : curr));
      }
      return next;
    });
  }, []);

  const setSelectedGroup = useCallback((group: string | null) => {
    setSelectedGroupState(group);
    if (group === 'Folgas/Outros') {
      setOnlyWorkingTodayState(false);
    }
  }, []);

  const clearFilters = useCallback(() => {
    setFilter('week');
    setContractFilter('all');
    setOnlyWorkingTodayState(false);
    setSelectedGroupState(null);
  }, []);

  const hasActiveFilters = filter !== 'week' || contractFilter !== 'all' || onlyWorkingToday || selectedGroup !== null;

  return {
    filter,
    contractFilter,
    onlyWorkingToday,
    selectedGroup,
    hasActiveFilters,
    setFilter,
    setContractFilter,
    setOnlyWorkingToday,
    toggleOnlyWorkingToday,
    setSelectedGroup,
    clearFilters,
  };
}
