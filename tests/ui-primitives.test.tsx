// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { Button, Badge } from '../components/ui';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('Design System Primitives — Button e Badge', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('Button renderiza variantes com tokens CSS semânticos, type="button" padrão e dispara onClick', () => {
    const onClick = vi.fn();

    act(() => {
      root.render(
        <div>
          <Button variant="primary" leftIcon="save" onClick={onClick}>
            Salvar
          </Button>
          <Button variant="secondary" size="sm">
            Cancelar
          </Button>
          <Button variant="danger" size="lg">
            Excluir
          </Button>
          <Button variant="ghost" size="icon" aria-label="Fechar" leftIcon="close" />
        </div>
      );
    });

    const primary = container.querySelector('[data-ui-button="primary"]') as HTMLButtonElement;
    expect(primary).toBeTruthy();
    expect(primary.type).toBe('button');
    expect(primary.className).toContain('var(--color-primary)');
    expect(primary.textContent).toContain('Salvar');

    act(() => {
      primary.click();
    });
    expect(onClick).toHaveBeenCalledTimes(1);

    const secondary = container.querySelector('[data-ui-button="secondary"]') as HTMLButtonElement;
    expect(secondary.className).toContain('var(--color-surface)');
    expect(secondary.className).toContain('var(--color-border)');

    const danger = container.querySelector('[data-ui-button="danger"]') as HTMLButtonElement;
    expect(danger.className).toContain('var(--color-error)');

    const iconBtn = container.querySelector('button[aria-label="Fechar"]') as HTMLButtonElement;
    expect(iconBtn).toBeTruthy();
  });

  it('Button em loading desabilita o clique e marca aria-busy="true"', () => {
    const onClick = vi.fn();

    act(() => {
      root.render(
        <Button variant="primary" loading onClick={onClick}>
          Salvando...
        </Button>
      );
    });

    const btn = container.querySelector('button') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute('aria-busy')).toBe('true');

    act(() => {
      btn.click();
    });
    expect(onClick).not.toHaveBeenCalled();
  });

  it('Badge renderiza variantes semânticas com tokens CSS, dot e pill opcionais', () => {
    act(() => {
      root.render(
        <div>
          <Badge variant="neutral">Padrão</Badge>
          <Badge variant="success" pill dot>
            2/2 OK
          </Badge>
          <Badge variant="warning">Atenção</Badge>
          <Badge variant="danger">Desligamento</Badge>
        </div>
      );
    });

    const success = container.querySelector('[data-ui-badge="success"]') as HTMLElement;
    expect(success).toBeTruthy();
    expect(success.className).toContain('var(--color-success)');
    expect(success.className).toContain('rounded-full');
    expect(success.textContent).toContain('2/2 OK');

    const danger = container.querySelector('[data-ui-badge="danger"]') as HTMLElement;
    expect(danger.className).toContain('var(--color-error)');
  });
});
