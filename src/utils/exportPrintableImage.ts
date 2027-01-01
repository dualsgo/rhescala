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
 */
export async function exportPrintablePage1Image({
  format,
  currentMY,
  config,
}: ExportPrintablePage1ImageOptions): Promise<void> {
  const { rootEl, page1El } = await waitForPrintablePage1Element();

  const wrapper = document.createElement('div');
  wrapper.className = 'printable-team-calendar bg-white text-black font-sans';
  Object.assign(wrapper.style, {
    position: 'fixed',
    left: '-10000px',
    top: '0',
    width: '1600px',
    padding: '32px 40px',
    backgroundColor: '#ffffff',
    color: '#000000',
    boxSizing: 'border-box',
    pointerEvents: 'none',
    zIndex: '-1',
  });

  const styleEl = rootEl.querySelector('style');
  if (styleEl) {
    wrapper.appendChild(styleEl.cloneNode(true));
  }

  const clonedPage1 = page1El.cloneNode(true) as HTMLElement;
  Object.assign(clonedPage1.style, {
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'space-between',
    width: '100%',
    minHeight: '1020px',
    height: 'auto',
    maxHeight: 'none',
    overflow: 'visible',
    backgroundColor: '#ffffff',
    color: '#000000',
    boxSizing: 'border-box',
  });
  wrapper.appendChild(clonedPage1);

  document.body.appendChild(wrapper);
  try {
    await nextFrame();
    const rect = wrapper.getBoundingClientRect();
    const captureWidth = Math.ceil(rect.width) || 1600;
    const captureHeight = Math.ceil(rect.height);

    const commonOptions = {
      backgroundColor: '#ffffff',
      pixelRatio: 3,
      width: captureWidth,
      ...(captureHeight > 0 ? { height: captureHeight } : {}),
      cacheBust: true,
    };

    const dataUrl =
      format === 'jpg'
        ? await toJpeg(wrapper, { ...commonOptions, quality: 0.96 })
        : await toPng(wrapper, commonOptions);

    const daysInMonth = new Date(currentMY.year, currentMY.month + 1, 0).getDate();
    const monthKey = `${currentMY.year}-${String(currentMY.month + 1).padStart(2, '0')}`;
    const periodSlug = buildPeriodSlug(config, daysInMonth);

    const link = document.createElement('a');
    link.download = `escala-grade-${periodSlug}-${monthKey}.${format}`;
    link.href = dataUrl;
    link.click();
  } finally {
    wrapper.remove();
  }
}
