import { jsPDF } from 'jspdf';
import { dm, HF, HR, LOAD_FACTOR_SEATS_PER_TRAIN, N, seasonDate } from '../constants/initialData';
import { MainSettings } from '../types';

export interface PdfDeltaItem {
  pct: number | null;
  label: string;
  tone: 'comp' | 'pred' | 'norm';
}

export interface PdfMetricItem {
  title: string;
  value: string;
  deltas: PdfDeltaItem[];
  footnote: string;
}

export interface PdfCardItem {
  title: string;
  dateLabel: string;
  colorRgb: [number, number, number];
  flex: number;
  metrics: PdfMetricItem[];
}

export interface PdfSubCardItem {
  label: string;
  value: string;
  meta: string;
  rgb: [number, number, number];
}

export interface PdfDayLabel {
  short: string;
  dayShort: string;
  dayFull: string;
}

export interface ExportPdfParams {
  svgElement: SVGSVGElement | null;
  mainYear: number;
  compYear: number;
  hasR: boolean;
  lastIdx: number;
  settings: MainSettings;
  cards: PdfCardItem[];
  busyDays: [number, number][];
  perkaSeries: number[];
  totalPerka: number;
  lfAvg: number | null;
  sumBt: number;
  sumDt: number;
  sumTotalTrip: number;
  incidentCount: number;
  byClass: Record<string, number>;
  peakDay: [number, number] | undefined;
  highLfCount: number;
  pascaTotal: number | null;
  pascaAvg: number | null;
  pascaYoY: number | null;
  lastDayVsPrevPct: number | null;
  lastDayDiff: number | null;
  decPrePosko: number;
  decTotal: number | null;
  janTotal: number | null;
  reportTitle?: string;
  reportSubtitle?: string;
  statusTagText?: string;
  footnoteText?: string;
  p2HeaderTitle?: string;
  p2HeaderSubtitle?: string;
  subCards?: PdfSubCardItem[];
  dayLabels?: PdfDayLabel[];
  noteTexts?: string[];
  topStations?: { name: string; total: number; sharePct: string }[];
  sourceText?: string;
  fileName?: string;
}

function svgToPngDataUrl(svgEl: SVGSVGElement): Promise<string> {
  return new Promise((resolve, reject) => {
    const clone = svgEl.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', '2480');
    clone.setAttribute('height', '924');
    clone.style.fontFamily =
      "'Plus Jakarta Sans', system-ui, -apple-system, Arial, sans-serif";

    const xml = new XMLSerializer().serializeToString(clone);
    const svgBlob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 2480;
        canvas.height = 924;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          reject(new Error('Canvas context tidak tersedia'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const pngUrl = canvas.toDataURL('image/png', 1.0);
        URL.revokeObjectURL(url);
        resolve(pngUrl);
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Gagal merender grafik SVG'));
    };
    img.src = url;
  });
}

function drawDeltaArrow(
  doc: jsPDF,
  x: number,
  y: number,
  up: boolean,
  rgb: [number, number, number]
) {
  doc.setFillColor(rgb[0], rgb[1], rgb[2]);
  if (up) {
    doc.triangle(x + 1.1, y - 1.9, x, y + 0.1, x + 2.2, y + 0.1, 'F');
  } else {
    doc.triangle(x, y - 1.7, x + 2.2, y - 1.7, x + 1.1, y + 0.3, 'F');
  }
}

export async function exportDashboardPdf(params: ExportPdfParams): Promise<void> {
  const {
    svgElement,
    mainYear,
    compYear,
    hasR,
    lastIdx,
    settings,
    cards,
    busyDays,
    perkaSeries,
    totalPerka,
    lfAvg,
    sumBt,
    sumDt,
    sumTotalTrip,
    incidentCount,
    byClass,
    peakDay,
    highLfCount,
    pascaTotal,
    pascaAvg,
    pascaYoY,
    lastDayVsPrevPct,
    lastDayDiff,
    decPrePosko,
    decTotal,
    janTotal,
    reportTitle,
    reportSubtitle,
    statusTagText,
    footnoteText,
    p2HeaderTitle,
    p2HeaderSubtitle,
    subCards,
    dayLabels,
    noteTexts,
    topStations,
    sourceText,
    fileName
  } = params;

  const getDayLabel = (idx: number): PdfDayLabel => {
    if (dayLabels?.[idx]) return dayLabels[idx];
    const dt = seasonDate(mainYear, idx);
    return {
      short: dm(mainYear, idx),
      dayShort: HR[dt.getDay()],
      dayFull: HF[dt.getDay()]
    };
  };

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
    compress: true
  });

  const pageW = 297;
  const margin = 8;
  const contentW = pageW - margin * 2; // 281mm

  // =========================================================
  // PAGE 1: HEADER + SUMMARY CARDS + COMBINATION CHART
  // =========================================================

  // 1. Header Banner
  const hdY = 8;
  const hdH = 18;
  doc.setFillColor(11, 42, 91); // #0b2a5b
  doc.roundedRect(margin, hdY, contentW, hdH, 2.5, 2.5, 'F');
  doc.setFillColor(21, 101, 216); // accent strip right
  doc.roundedRect(margin + contentW * 0.55, hdY, contentW * 0.45, hdH, 2.5, 2.5, 'F');
  doc.rect(margin + contentW * 0.55, hdY, 4, hdH, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(
    reportTitle || `Infografis Angkutan Natal ${mainYear} & Tahun Baru ${mainYear + 1}`,
    margin + 6,
    hdY + 7.5
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(225, 238, 255);
  doc.text(
    reportSubtitle ||
    `Periode 11 Desember ${mainYear} s.d. 11 Januari ${mainYear + 1}  |  Pembanding Tahun ${compYear}`,
    margin + 6,
    hdY + 13.5
  );

  // Header status tag (right)
  const tagText =
    statusTagText ||
    (lastIdx < 0
      ? `Data realisasi belum tersedia (Proyeksi ${mainYear})`
      : `Realisasi s.d. ${dm(mainYear, lastIdx)} ${seasonDate(
        mainYear,
        lastIdx
      ).getFullYear()}`);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  const tagW = Math.max(58, doc.getTextWidth(tagText) + 8);
  const tagX = margin + contentW - tagW - 4;
  doc.setFillColor(34, 118, 227);
  doc.setDrawColor(143, 180, 230);
  doc.setLineWidth(0.25);
  doc.roundedRect(tagX, hdY + 4.5, tagW, 9, 2, 2, 'FD');
  doc.setTextColor(255, 255, 255);
  doc.text(tagText, tagX + tagW / 2, hdY + 10.1, { align: 'center' });

  // 2. Outer Dashed Frame for Cards
  const frameY = hdY + hdH + 3.5; // 29.5
  const frameH = 46;
  doc.setFillColor(234, 243, 254); // --ice
  doc.setDrawColor(143, 180, 230);
  doc.setLineWidth(0.45);
  doc.setLineDashPattern([2, 1.5], 0);
  doc.roundedRect(margin, frameY, contentW, frameH, 3, 3, 'FD');
  doc.setLineDashPattern([], 0);

  // 3. Draw 3 Cards inside Frame (matching centered floating pill Scorecard)
  const padF = 3;
  const gapC = 3;
  const totalFlex = cards.reduce((s, c) => s + c.flex, 0);
  const availCardW = contentW - padF * 2 - gapC * (cards.length - 1);
  let curX = margin + padF;
  const cardY = frameY + 5.2;
  const cardH = frameH - 7.5; // 38.5mm

  cards.forEach((card) => {
    const cardW = (availCardW * card.flex) / totalFlex;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(card.colorRgb[0], card.colorRgb[1], card.colorRgb[2]);
    doc.setLineWidth(0.45);
    doc.roundedRect(curX, cardY, cardW, cardH, 2.2, 2.2, 'FD');

    // Centered floating pill header overlapping top border
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    const titleW = doc.getTextWidth(card.title);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    const dateW = doc.getTextWidth(card.dateLabel);
    const pillW = Math.min(cardW - 6, Math.max(titleW, dateW) + 8);
    const pillH = 7.4;
    const pillX = curX + (cardW - pillW) / 2;
    const pillY = cardY - 3.6;

    doc.setFillColor(card.colorRgb[0], card.colorRgb[1], card.colorRgb[2]);
    doc.roundedRect(pillX, pillY, pillW, pillH, 1.8, 1.8, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.text(card.title, curX + cardW / 2, pillY + 3.2, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.1);
    doc.text(card.dateLabel, curX + cardW / 2, pillY + 6.1, {
      align: 'center'
    });

    // Metrics columns inside card
    const mCount = card.metrics.length;
    const colW = (cardW - 5) / mCount;
    const mStartY = cardY + 6.8;

    card.metrics.forEach((met, mIdx) => {
      const colX = curX + 2.5 + mIdx * colW;
      if (mIdx > 0) {
        doc.setDrawColor(231, 239, 251);
        doc.setLineWidth(0.25);
        doc.line(colX - 0.8, mStartY - 1.5, colX - 0.8, cardY + cardH - 2);
      }
      const textX = mIdx > 0 ? colX + 0.6 : colX;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.8);
      doc.setTextColor(11, 42, 91);
      doc.text(met.title, textX, mStartY + 1.2);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.setTextColor(card.colorRgb[0], card.colorRgb[1], card.colorRgb[2]);
      doc.text(met.value, textX, mStartY + 6.8);

      // Deltas
      let dy = mStartY + 11;
      met.deltas.forEach((d) => {
        let labelX = textX + 2.6;
        if (d.pct == null) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(6.1);
          doc.setTextColor(92, 111, 140);
          doc.text('-', textX + 0.4, dy);
        } else {
          const up = d.pct >= 0;
          const color: [number, number, number] = up
            ? [15, 157, 88]
            : [229, 56, 59];
          drawDeltaArrow(doc, textX, dy, up, color);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(6.1);
          doc.setTextColor(color[0], color[1], color[2]);
          const pctStr = `${Math.abs(d.pct).toLocaleString('id-ID', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
          })}%`;
          doc.text(pctStr, textX + 2.6, dy);
          labelX = textX + 2.6 + doc.getTextWidth(pctStr) + 1;
        }

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(5.7);
        doc.setTextColor(92, 111, 140);
        doc.text(d.label, labelX, dy);

        dy += 4.2;
      });

      // Footnote at bottom of metric column
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.2);
      doc.setTextColor(92, 111, 140);
      doc.text(met.footnote, textX, cardY + cardH - 2);
    });

    curX += cardW + gapC;
  });

  // 4. Footnote below frame
  const footY = frameY + frameH + 4; // 78
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.2);
  doc.setTextColor(92, 111, 140);
  doc.text(
    footnoteText ||
    'Ket: *) Periode kondisi normal adalah 11 s.d. 17 Desember (rerata harian Pra Nataru tahun utama).',
    margin + 1,
    footY
  );

  // 5. Dashed Chart Box + Rasterized High-DPI SVG Chart
  const chartY = footY + 2.5; // 80.5
  const chartH = 202 - chartY; // 121.5mm
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(143, 180, 230);
  doc.setLineWidth(0.45);
  doc.setLineDashPattern([2, 1.5], 0);
  doc.roundedRect(margin, chartY, contentW, chartH, 3, 3, 'FD');
  doc.setLineDashPattern([], 0);

  if (svgElement) {
    const pngUrl = await svgToPngDataUrl(svgElement);
    const padChart = 1;
    const maxW = contentW - padChart * 2;
    const maxH = chartH - padChart * 2;
    const drawW = maxW;
    const drawH = maxH;
    const drawX = margin + padChart;
    const drawY = chartY + padChart;
    doc.addImage(pngUrl, 'PNG', drawX, drawY, drawW, drawH, undefined, 'FAST');
  }

  // =========================================================
  // PAGE 2: EXECUTIVE PANELS & SOURCE
  // =========================================================
  doc.addPage('a4', 'landscape');

  // Page 2 Header Strip
  doc.setFillColor(11, 42, 91);
  doc.roundedRect(margin, 8, contentW, 12, 2.2, 2.2, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(
    p2HeaderTitle ||
    `Ringkasan Operasi & Analisis - Angkutan Natal ${mainYear} & Tahun Baru ${mainYear + 1}`,
    margin + 5,
    15.3
  );
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(215, 232, 255);
  doc.text(
    p2HeaderSubtitle ||
    `Periode 11 Des ${mainYear} s.d. 11 Jan ${mainYear + 1} | Pembanding ${compYear}`,
    margin + contentW - 5,
    15.3,
    { align: 'right' }
  );

  const subY = 23;
  const subH = 18;
  const subGap = 4;
  const subItems: PdfSubCardItem[] = subCards || [
    {
      label: 'PASCA NATARU (5-11 JAN)',
      value: pascaTotal != null ? `${N(pascaTotal)} pnp` : '-',
      meta:
        pascaAvg != null
          ? `Rerata ${N(pascaAvg)}/hari${pascaYoY != null
            ? ` | ${pascaYoY >= 0 ? '+' : ''}${pascaYoY.toFixed(1)}% vs ${compYear}`
            : ''
          }`
          : 'Belum ada data',
      rgb: [11, 42, 91]
    },
    {
      label: 'PERTUMBUHAN HARIAN (VS H-1)',
      value:
        lastDayVsPrevPct != null
          ? `${lastDayVsPrevPct >= 0 ? '+' : '-'}${Math.abs(
            lastDayVsPrevPct
          ).toLocaleString('id-ID', {
            minimumFractionDigits: 1,
            maximumFractionDigits: 1
          })}%`
          : '-',
      meta:
        lastDayDiff != null
          ? `Selisih ${lastDayDiff >= 0 ? '+' : ''}${N(lastDayDiff)} pnp`
          : 'Banding hari sebelumnya',
      rgb:
        lastDayVsPrevPct == null
          ? [11, 42, 91]
          : lastDayVsPrevPct >= 0
            ? [15, 157, 88]
            : [229, 56, 59]
    },
    {
      label: `KUMULATIF BULAN DES ${mainYear}`,
      value: decTotal != null ? N(decTotal) : '-',
      meta: `Basis 1-10 Des: ${decPrePosko > 0 ? N(decPrePosko) : '-'}`,
      rgb: [11, 42, 91]
    },
    {
      label: `KUMULATIF BULAN JAN ${mainYear + 1}`,
      value: janTotal != null ? N(janTotal) : '-',
      meta: `Cakupan 1 s.d. 11 Jan ${mainYear + 1}`,
      rgb: [11, 42, 91]
    }
  ];

  const subW = (contentW - subGap * (subItems.length - 1)) / subItems.length;
  subItems.forEach((item, idx) => {
    const sx = margin + idx * (subW + subGap);
    doc.setFillColor(247, 250, 255);
    doc.setDrawColor(207, 224, 245);
    doc.setLineWidth(0.35);
    doc.roundedRect(sx, subY, subW, subH, 2.2, 2.2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(92, 111, 140);
    doc.text(item.label, sx + 3.5, subY + 5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(item.rgb[0], item.rgb[1], item.rgb[2]);
    doc.text(item.value, sx + 3.5, subY + 11.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.7);
    doc.setTextColor(92, 111, 140);
    doc.text(item.meta, sx + 3.5, subY + 15.6);
  });

  const p2Y = 44;
  const p2H = 68;
  const stationPanelY = p2Y + 72;
  const stationPanelH = 58;
  const pGap = 5;
  const pAvailW = contentW - pGap * 2;
  const w1 = (pAvailW * 1.25) / 3.25;
  const w2 = (pAvailW * 1.0) / 3.25;
  const w3 = (pAvailW * 1.0) / 3.25;

  const drawPanelIcon = (icon: 'leaderboard' | 'insights' | 'lightbulb' | 'warning', x: number, y: number) => {
    doc.setDrawColor(21, 101, 216);
    doc.setFillColor(21, 101, 216);
    doc.setLineWidth(0.35);
    if (icon === 'leaderboard') {
      doc.rect(x, y + 1.4, 0.85, 2.0, 'F');
      doc.rect(x + 1.15, y + 0.3, 0.85, 3.1, 'F');
      doc.rect(x + 2.3, y + 0.9, 0.85, 2.5, 'F');
    } else if (icon === 'insights') {
      doc.line(x, y + 3.1, x + 1.0, y + 1.8);
      doc.line(x + 1.0, y + 1.8, x + 2.0, y + 2.3);
      doc.line(x + 2.0, y + 2.3, x + 3.1, y + 0.5);
      [[x, y + 3.1], [x + 1.0, y + 1.8], [x + 2.0, y + 2.3], [x + 3.1, y + 0.5]].forEach(([cx, cy]) => doc.circle(cx, cy, 0.3, 'F'));
    } else if (icon === 'lightbulb') {
      doc.circle(x + 1.55, y + 1.4, 1.25, 'S');
      doc.line(x + 1.0, y + 2.6, x + 2.1, y + 2.6);
      doc.line(x + 1.1, y + 3.1, x + 2.0, y + 3.1);
    } else {
      doc.triangle(x + 1.6, y + 0.3, x + 0.1, y + 3.3, x + 3.1, y + 3.3, 'S');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(4.4);
      doc.text('!', x + 1.6, y + 2.85, { align: 'center' });
    }
  };

  const drawPanelHeader = (x: number, y: number, w: number, title: string, icon: 'leaderboard' | 'insights' | 'lightbulb' | 'warning') => {
    doc.setFillColor(247, 250, 255);
    doc.setDrawColor(207, 224, 245);
    doc.roundedRect(x, y, w, 10, 2.5, 2.5, 'F');
    doc.rect(x, y + 6, w, 4, 'F');
    doc.line(x, y + 10, x + w, y + 10);
    drawPanelIcon(icon, x + 4.0, y + 3.2);
    doc.setTextColor(11, 42, 91);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(title, x + 8.6, y + 6.4);
  };

  const drawPanelFrame = (x: number, y: number, w: number, h: number, title: string, icon: 'leaderboard' | 'insights' | 'lightbulb' | 'warning') => {
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(207, 224, 245);
    doc.setLineWidth(0.4);
    doc.roundedRect(x, y, w, h, 2.5, 2.5, 'FD');

    drawPanelHeader(x, y, w, title, icon);
  };

  // Panel 1: 5 Hari Tersibuk
  const p1X = margin;
  drawPanelFrame(p1X, p2Y, w1, p2H, '5 Hari Tersibuk', 'leaderboard');

  const tblY = p2Y + 16;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.setTextColor(92, 111, 140);
  doc.text('TANGGAL', p1X + 4.5, tblY);
  doc.text('PENUMPANG', p1X + 51, tblY, { align: 'right' });
  doc.text('PERKA', p1X + 67, tblY, { align: 'right' });
  doc.text('LOAD FACTOR', p1X + w1 - 4.5, tblY, { align: 'right' });
  doc.setDrawColor(230, 238, 250);
  doc.line(p1X + 4, tblY + 2.2, p1X + w1 - 4, tblY + 2.2);

  if (busyDays.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(92, 111, 140);
    doc.text('Belum ada realisasi pada posko ini.', p1X + 4.5, tblY + 9);
  } else {
    busyDays.forEach(([v, i], idx) => {
      const dl = getDayLabel(i);
      const ry = tblY + 7.5 + idx * 8.2;
      const perka = perkaSeries[i] || 0;
      const cap = perka * LOAD_FACTOR_SEATS_PER_TRAIN;
      const lf = perka > 0 && cap > 0 ? (v / cap) * 100 : null;
      const barRgb: [number, number, number] =
        lf == null
          ? [143, 180, 230]
          : lf >= 90
            ? [229, 56, 59]
            : lf >= 70
              ? [21, 101, 216]
              : [79, 179, 246];

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(16, 34, 63);
      doc.text(`${dl.dayShort}, ${dl.short}`, p1X + 4.5, ry);

      doc.setFont('helvetica', 'bold');
      doc.text(N(v), p1X + 51, ry, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.text(perka > 0 ? String(perka) : '-', p1X + 67, ry, { align: 'right' });

      const trackX = p1X + 72;
      const trackW = 16;
      doc.setFillColor(230, 238, 250);
      doc.roundedRect(trackX, ry - 2.3, trackW, 2.2, 1, 1, 'F');
      if (lf != null) {
        doc.setFillColor(barRgb[0], barRgb[1], barRgb[2]);
        doc.roundedRect(
          trackX,
          ry - 2.3,
          (trackW * Math.min(lf, 100)) / 100,
          2.2,
          1,
          1,
          'F'
        );
      }

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(11, 42, 91);
      doc.text(lf != null ? `${lf.toFixed(0)}%` : '-', p1X + w1 - 4.5, ry, {
        align: 'right'
      });

      if (idx < busyDays.length - 1) {
        doc.setDrawColor(238, 244, 252);
        doc.line(p1X + 4, ry + 2.8, p1X + w1 - 4, ry + 2.8);
      }
    });
  }

  // Panel 2: Ringkasan Operasi
  const p2X = p1X + w1 + pGap;
  drawPanelFrame(p2X, p2Y, w2, p2H, 'Ringkasan Operasi', 'insights');

  const kvRows: { label: string; value: string; sub?: boolean }[] = [
    { label: 'Total perjalanan', value: `${N(totalPerka)} KA` },
    {
      label: 'Load factor rerata',
      value: lfAvg == null ? '-' : `${lfAvg.toFixed(1)}%`
    },
    {
      label: 'Ketepatan berangkat',
      value: sumTotalTrip
        ? `${((sumBt / sumTotalTrip) * 100).toFixed(1)}%`
        : '-'
    },
    {
      label: 'Ketepatan datang',
      value: sumTotalTrip
        ? `${((sumDt / sumTotalTrip) * 100).toFixed(1)}%`
        : '-'
    },
    { label: 'Gangguan tercatat', value: String(incidentCount) }
  ];

  let kvy = p2Y + 17;
  kvRows.forEach((row, idx) => {
    if (kvy > p2Y + p2H - 6) return;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(16, 34, 63);
    doc.text(row.label, p2X + 4.5, kvy);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(11, 42, 91);
    doc.text(row.value, p2X + w2 - 4.5, kvy, { align: 'right' });

    if (idx < kvRows.length - 1) {
      doc.setDrawColor(238, 244, 252);
      doc.line(p2X + 4, kvy + 2.3, p2X + w2 - 4, kvy + 2.3);
    }
    kvy += 6.6;
  });

  // Row 2 Panel 2: Rekapitulasi Gangguan (dipisah dari Ringkasan Operasi, sejajar dengan 5 Stasiun Teramai)
  drawPanelFrame(p2X, stationPanelY, w2, stationPanelH, 'Rekapitulasi Gangguan', 'warning');
  const recapX = p2X + 4.5;
  const recapW = w2 - 9;
  const tableHeaderY = stationPanelY + 16;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.setTextColor(92, 111, 140);
  doc.text('KLASIFIKASI', recapX, tableHeaderY);
  doc.text('JUMLAH', recapX + recapW, tableHeaderY, { align: 'right' });
  doc.setDrawColor(238, 244, 252);
  doc.line(recapX, tableHeaderY + 2.5, recapX + recapW, tableHeaderY + 2.5);

  const recapRows = Object.entries(byClass);
  const recapRowHeight = 6.5;
  const displayedRecapRows = recapRows.length ? recapRows : [['Tidak ada gangguan tercatat.', 0] as [string, number]];
  displayedRecapRows.forEach(([classification, count], rowIndex) => {
    const rowY = tableHeaderY + 7 + rowIndex * recapRowHeight;
    if (rowY > stationPanelY + stationPanelH - 3) return;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(recapRows.length ? 16 : 92, recapRows.length ? 34 : 111, recapRows.length ? 63 : 140);
    doc.text(classification, recapX, rowY);
    if (recapRows.length) {
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(11, 42, 91);
      doc.text(String(count), recapX + recapW, rowY, { align: 'right' });
    }
    if (rowIndex < displayedRecapRows.length - 1) {
      doc.setDrawColor(238, 244, 252);
      doc.line(recapX, rowY + 2.5, recapX + recapW, rowY + 2.5);
    }
  });

  // Row 2 Panel 1: 5 Stasiun Teramai
  drawPanelFrame(p1X, stationPanelY, w1, stationPanelH, '5 Stasiun Teramai', 'leaderboard');
  if (topStations && topStations.length > 0) {
    const maxStTotal = topStations[0].total || 1;
    const barW = w1 - 9;
    topStations.slice(0, 5).forEach((st, idx) => {
      const sy = stationPanelY + 15.5 + idx * 8.2;
      if (sy + 4 > stationPanelY + stationPanelH - 2) return;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(11, 42, 91);
      doc.text(`${idx + 1}. ${st.name}`, p1X + 4.5, sy);
      doc.setTextColor(51, 65, 85);
      doc.text(`${N(st.total)} (${st.sharePct}%)`, p1X + w1 - 4.5, sy, { align: 'right' });
      const fillW = Math.max(2, (barW * st.total) / maxStTotal);
      doc.setFillColor(226, 232, 240);
      doc.roundedRect(p1X + 4.5, sy + 1.8, barW, 1.6, 0.8, 0.8, 'F');
      doc.setFillColor(21, 101, 216);
      doc.roundedRect(p1X + 4.5, sy + 1.8, fillW, 1.6, 0.8, 0.8, 'F');
    });
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(100, 116, 139);
    doc.text('Belum ada data penumpang per stasiun pada periode posko ini.', p1X + 4.5, stationPanelY + 18);
  }

  // Panel 3: Catatan Analisis
  const p3X = p2X + w2 + pGap;
  drawPanelFrame(p3X, p2Y, w3, p2H, 'Catatan Analisis', 'lightbulb');

  const peakLabel = peakDay ? getDayLabel(peakDay[1]) : null;
  const notes: string[] = noteTexts || [
    peakDay && peakLabel
      ? `Puncak harian tercatat ${N(peakDay[0])} penumpang pada ${peakLabel.dayFull}, ${peakLabel.short}.`
      : 'Belum ada realisasi penumpang yang masuk pada periode posko ini.',
    highLfCount
      ? `Terdapat ${highLfCount} hari dengan load factor >= 90% yang memerlukan perhatian kapasitas.`
      : 'Belum ada hari dengan load factor >= 90%.',
    `Prediksi memakai asumsi kenaikan ${settings.growthPct}% dari rerata 2 tahun sebelumnya (dapat diubah di Master Data).`,
    `Mode perbandingan terhadap Musim ${compYear}/${compYear + 1} (${hasR ? 'basis realisasi' : 'belum ada realisasi'
    }).`
  ];

  let ny = p2Y + 17;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.1);
  doc.setTextColor(16, 34, 63);
  notes.forEach((note) => {
    doc.setFillColor(21, 101, 216);
    doc.circle(p3X + 5.5, ny - 1, 0.85, 'F');
    const lines = doc.splitTextToSize(note, w3 - 13) as string[];
    doc.text(lines, p3X + 8.5, ny);
    ny += lines.length * 4.2 + 4;
  });

  // Page 2 Footer Source Box
  const srcY = 183;
  doc.setFillColor(250, 252, 255);
  doc.setDrawColor(207, 224, 245);
  doc.setLineWidth(0.35);
  doc.roundedRect(margin, srcY, contentW, 13, 2, 2, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(92, 111, 140);
  const srcText =
    sourceText ||
    `Sumber: Data Posko Angkutan KA (volume penumpang, perjalanan KA, dan gangguan). Prediksi = rerata 2 tahun sebelumnya x faktor pertumbuhan (${settings.growthPct}%). Kapasitas = jumlah perjalanan x ${settings.seatsPerTrain} kursi.`;
  const srcLines = doc.splitTextToSize(srcText, contentW - 8) as string[];
  doc.text(srcLines, margin + 4, srcY + 5.2);

  doc.save(fileName || `Infografis_Nataru_${mainYear}_${mainYear + 1}.pdf`);
}
