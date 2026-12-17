// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { TeamView } from '../components/TeamView';
import { DialogProvider } from '../contexts/DialogContext';
import { computeEmployeeSaveDiffs } from '../src/services/saveChangeTracker';
import { createTestEmployee } from './fixtures';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Matrícula no cadastro de colaboradores', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('exibe badge de matrícula no card e atualiza matrícula pelo modal de edição', async () => {
    const onUpdateEmployee = vi.fn();
    const emp = createTestEmployee({
      id: 'emp-mat-1',
      name: 'Erika Monique',
      matricula: '110883',
    });

    await act(async () => {
      root.render(
        <DialogProvider>
          <TeamView
            employees={[emp]}
            onUpdateEmployee={onUpdateEmployee}
            onDeleteEmployee={vi.fn()}
            onAddEmployee={vi.fn()}
            initialEditingEmpId="emp-mat-1"
          />
        </DialogProvider>
      );
    });

    expect(container.textContent).toContain('Mat. 110883');

    const matInput = container.querySelector('input[aria-label="Matrícula do colaborador"]') as HTMLInputElement;
    expect(matInput).not.toBeNull();
    expect(matInput.value).toBe('110883');

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(matInput, '220994');
      matInput.dispatchEvent(new Event('input', { bubbles: true }));
    });

    expect(onUpdateEmployee).toHaveBeenCalledWith('emp-mat-1', { matricula: '220994' });
  });

  it('registra alteração de matrícula no computeEmployeeSaveDiffs', () => {
    const prev = [createTestEmployee({ id: 'emp-1', name: 'Erika Monique' })];
    const curr = [createTestEmployee({ id: 'emp-1', name: 'Erika Monique', matricula: '110883' })];

    const diffs = computeEmployeeSaveDiffs(prev, curr);
    expect(diffs).toHaveLength(1);
    expect(diffs[0].kind).toBe('employee');
    expect(diffs[0].before).toBe('(sem matrícula)');
    expect(diffs[0].after).toBe('110883');
  });
});
