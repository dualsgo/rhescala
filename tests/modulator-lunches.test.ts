import { describe, it, expect } from 'vitest';
import { modulateDailyLunches, ModulatorLunchInput } from '../src/engine/tactical/modulator-lunches';

describe('Modulador da Escala Diária — Distribuição Proporcional (12,5 / 25 / 25 / 25 / 12,5 em 13h–17h)', () => {
  const emp = (
    id: string,
    name: string,
    shiftName: 'Abertura' | 'Intermediário' | 'Fechamento',
    extra?: Partial<ModulatorLunchInput>
  ): ModulatorLunchInput => ({
    id,
    name,
    shiftName,
    hour: shiftName === 'Abertura' ? '10h às 19h24' : shiftName === 'Intermediário' ? '12h às 20h20' : '12h36 às 22h',
    pos: 'Vendas',
    ...extra,
  });

  it('1. Aprendiz sempre recebe 12h45 fixo fora da conta proporcional', () => {
    const team: ModulatorLunchInput[] = [
      emp('ap1', 'Lucas Aprendiz', 'Abertura', { isYoungApprentice: true, hour: '10h às 16h15', pos: 'Apoio' }),
      emp('est1', 'Marcos Estoque', 'Abertura', { cargo: 'Estoquista', pos: 'Estoque' }),
      emp('ab1', 'Ana', 'Abertura', { pos: 'Caixa' }),
      emp('ab2', 'Bruno', 'Abertura', { pos: 'Vendas' }),
      emp('ab3', 'Carla', 'Abertura', { pos: 'Pacote' }),
    ];

    const { lunchesById, summary } = modulateDailyLunches(team);

    expect(lunchesById['ap1']).toBe('12h45');
    expect(summary.apprenticeCount).toBe(1);
    expect(summary.estoquistaCount).toBe(1);
    // 4 regulares -> 13h, 14h, 15h, 16h
    expect(['13h', '14h', '15h', '16h', '17h']).toContain(lunchesById['ab1']);
  });

  it('2. Com 8 regulares: distribui exatamente 1 (13h), 2 (14h), 2 (15h), 2 (16h) e 1 (17h)', () => {
    const team: ModulatorLunchInput[] = [
      emp('ab1', 'A1', 'Abertura', { pos: 'Caixa' }),
      emp('ab2', 'A2', 'Abertura', { pos: 'Vendas' }),
      emp('ab3', 'A3', 'Abertura', { pos: 'Pacote' }),
      emp('ab4', 'A4', 'Abertura', { pos: 'Apoio' }),
      emp('f1', 'F1', 'Fechamento', { pos: 'Caixa' }),
      emp('f2', 'F2', 'Fechamento', { pos: 'Caixa' }),
      emp('f3', 'F3', 'Fechamento', { pos: 'Vendas' }),
      emp('f4', 'F4', 'Fechamento', { pos: 'Apoio' }),
    ];

    const { lunchesById, summary } = modulateDailyLunches(team);

    expect(summary.aberturaAt12).toBe(0);
    expect(summary.aberturaAt13).toBe(1);
    expect(summary.aberturaAt14).toBe(2);
    expect(summary.fechamentoAt15).toBe(2);
    expect(summary.fechamentoAt16).toBe(2);
    expect(summary.fechamentoAt17).toBe(1);
    // Dois Caixas do Fechamento são intercalados para não saírem juntos
    expect(lunchesById['f1']).not.toBe(lunchesById['f2']);
  });

  it('3. Em feriado não exibe/calcula horário de almoço', () => {
    const team: ModulatorLunchInput[] = [
      emp('ab1', 'A1', 'Abertura'),
      emp('f1', 'F1', 'Fechamento'),
    ];
    const { lunchesById } = modulateDailyLunches(team, { isHoliday: true });
    expect(lunchesById).toEqual({ ab1: '', f1: '' });
  });
});
