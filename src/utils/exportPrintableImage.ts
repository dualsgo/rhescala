import { toJpeg, toPng } from 'html-to-image';
import { MonthYear, SchedulePublishConfig } from '../../types';

export type PrintableImageFormat = 'png' | 'jpg';

export interface ExportPrintablePage1ImageOptions {
  format: PrintableImageFormat;
  currentMY: MonthYear;
  config: SchedulePublishConfig;
}

function nextFrame(): Promise<void> {
  return new Promise(resolve => {
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 16);
    }
  });
}

async function waitForPrintablePage1Element(maxWaitMs = 1500): Promise<{
  rootEl: HTMLElement;
  page1El: HTMLElement;
}> {
  await nextFrame();
  await nextFrame();

  const startedAt = Date.now();
  while (Date.now() - startedAt <= maxWaitMs) {
    const rootEl = document.getElementById('printable-team-calendar');
    const page1El = rootEl?.querySelector('.print-page-1') as HTMLElement | null;
    if (rootEl && page1El) {
      return { rootEl, page1El };
    }
    await new Promise(resolve => setTimeout(resolve, 40));
  }

  throw new Error('A Página 1 da grade oficial não foi encontrada para exportação.');
}

function buildPeriodSlug(config: SchedulePublishConfig, daysInMonth: number): string {
  const pType = config.periodType || 'full_month';
  if (pType === 'q1') return '1a-quinzena';
  if (pType === 'q2') return '2a-quinzena';
  if (pType === 'custom_range') {
    const rawStart = Math.min(daysInMonth, Math.max(1, config.startDay || 1));
    const rawEnd = Math.min(daysInMonth, Math.max(1, config.endDay || daysInMonth));
    const s = String(Math.min(rawStart, rawEnd)).padStart(2, '0');
    const e = String(Math.max(rawStart, rawEnd)).padStart(2, '0');
    return `dias-${s}-a-${e}`;
  }
  return 'mes-completo';
}

/**
 * Captura exclusivamente a Página 1 do PDF oficial (.print-page-1 em PrintableSchedule)
 * em layout A4 Paisagem de alta resolução (pixelRatio: 3 -> ~4800px horizontais)
 * e faz o download avulso em PNG ou JPG.
 *
 * IMPORTANTE: o container externo `stage` (0x0 com overflow:hidden) isola o layout
 * sem aplicar `position:fixed` nem coordenadas negativas (`left:-10000px`) no nó
 * `captureTarget` passado ao `html-to-image` — evitando que o `<foreignObject>` do SVG
 * posicione a grade fora do `viewBox` (o que geraria imagem em branco).
 */
export async function exportPrintablePage1Image({
  format,
  currentMY,
  config,
}: ExportPrintablePage1ImageOptions): Promise<void> {
  const { rootEl, page1El } = await waitForPrintablePage1Element();

  const stage = document.createElement('div');
  Object.assign(stage.style, {
    position: 'fixed',
    left: '-10000px',
    top: '0',
    width: '1280px',
    pointerEvents: 'none',
    zIndex: '-1',
  });

  const captureTarget = document.createElement('div');
  captureTarget.className = 'printable-team-calendar bg-white text-black font-sans';
  Object.assign(captureTarget.style, {
    position: 'static',
    display: 'block',
    width: '1280px',
    margin: '0',
    padding: '24px 32px',
    backgroundColor: '#ffffff',
    color: '#000000',
    boxSizing: 'border-box',
  });

  const styleEl = rootEl.querySelector('style');
  if (styleEl) {
    captureTarget.appendChild(styleEl.cloneNode(true));
  }

  const clonedPage1 = page1El.cloneNode(true) as HTMLElement;
  Object.assign(clonedPage1.style, {
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'flex-start',
    gap: '8px',
    width: '100%',
    minHeight: '0',
    height: 'auto',
    maxHeight: 'none',
    overflow: 'visible',
    backgroundColor: '#ffffff',
    color: '#000000',
    boxSizing: 'border-box',
  });
  captureTarget.appendChild(clonedPage1);
  stage.appendChild(captureTarget);

  document.body.appendChild(stage);
  try {
    await nextFrame();
    const rect = captureTarget.getBoundingClientRect();
    const captureWidth = Math.ceil(rect.width) || captureTarget.offsetWidth || 1280;
    const captureHeight = Math.ceil(rect.height) || captureTarget.scrollHeight;

    const commonOptions = {
      backgroundColor: '#ffffff',
      pixelRatio: 3,
      width: captureWidth,
      ...(captureHeight > 0 ? { height: captureHeight } : {}),
      style: {
        position: 'static',
        left: '0',
        top: '0',
        margin: '0',
        transform: 'none',
        display: 'block',
        width: `${captureWidth}px`,
      },
    };

    const dataUrl =
      format === 'jpg'
        ? await toJpeg(captureTarget, { ...commonOptions, quality: 0.96 })
        : await toPng(captureTarget, commonOptions);

    const daysInMonth = new Date(currentMY.year, currentMY.month + 1, 0).getDate();
    const monthKey = `${currentMY.year}-${String(currentMY.month + 1).padStart(2, '0')}`;
    const periodSlug = buildPeriodSlug(config, daysInMonth);

    const link = document.createElement('a');
    link.download = `escala-grade-${periodSlug}-${monthKey}.${format}`;
    link.href = dataUrl;
    link.click();
  } finally {
    stage.remove();
  }
}
