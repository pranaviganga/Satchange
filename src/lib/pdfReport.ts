import {jsPDF} from 'jspdf';
import type {ChangeAnalysisRecord} from '../types/satchange';

function formatCoord(val: number, posLabel: string, negLabel: string): string {
  const dir = val >= 0 ? posLabel : negLabel;
  return `${Math.abs(val).toFixed(4)}° ${dir}`;
}

export function downloadAnalysisPdfReport(analysis: ChangeAnalysisRecord): void {
  const pdf = new jsPDF({orientation: 'portrait', unit: 'mm', format: 'a4'});
  const pageWidth = pdf.internal.pageSize.getWidth();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;

  // Header band
  pdf.setFillColor(15, 23, 42);
  pdf.rect(0, 0, pageWidth, 28, 'F');

  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(16);
  pdf.text('SatChange — Satellite Change Detection Report', margin, 13);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(148, 163, 184);
  pdf.text(
    `ResNet + Siamese Transformer + U-Net Pipeline · Generated ${new Date().toISOString().slice(0, 10)}`,
    margin,
    20,
  );

  // Section 1: Location & Coordinates
  let y = 38;
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text('1. Target Location & Geodetic Coordinates', margin, y);

  y += 6;
  pdf.setDrawColor(226, 232, 240);
  pdf.setFillColor(248, 250, 252);
  pdf.roundedRect(margin, y, contentWidth, 24, 2, 2, 'FD');

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9.5);
  pdf.setTextColor(51, 65, 85);
  pdf.text(`Selected Location: ${analysis.locationName}`, margin + 4, y + 7);
  pdf.text(
    `Latitude: ${formatCoord(analysis.latitude, 'N', 'S')}    |    Longitude: ${formatCoord(analysis.longitude, 'E', 'W')}`,
    margin + 4,
    y + 14,
  );
  pdf.text(
    `Comparison Dates: ${analysis.date1} (Release ${analysis.release1Date})  to  ${analysis.date2} (Release ${analysis.release2Date})`,
    margin + 4,
    y + 20.5,
  );

  // Section 2: Analysis Summary Metrics
  y += 33;
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text('2. Change Detection & Severity Summary', margin, y);

  y += 5;
  const colW = (contentWidth - 8) / 3;
  const summaryCards = [
    {label: 'Change Percentage', value: `${analysis.changePercentage.toFixed(1)}%`},
    {label: 'Primary Classification', value: analysis.changeType},
    {label: 'Severity Level', value: `${analysis.severity} (${analysis.changedRegionsCount} regions)`},
  ];

  summaryCards.forEach((card, idx) => {
    const cx = margin + idx * (colW + 4);
    pdf.setDrawColor(203, 213, 225);
    pdf.setFillColor(255, 255, 255);
    pdf.roundedRect(cx, y, colW, 20, 2, 2, 'FD');

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(100, 116, 139);
    pdf.text(card.label, cx + 3.5, y + 6.5);

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10.5);
    pdf.setTextColor(15, 23, 42);
    pdf.text(card.value, cx + 3.5, y + 14.5, {maxWidth: colW - 7});
  });

  // Section 3: Satellite Image Comparison & Detected Change Map
  y += 29;
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text('3. Bitemporal Satellite Imagery & Detected Change Map', margin, y);

  y += 5;
  const imgBoxW = (contentWidth - 8) / 3;
  const imgBoxH = imgBoxW;

  const panels = [
    {title: `Earlier Image (${analysis.date1})`, dataUrl: analysis.thumbnailEarlier},
    {title: `Recent Image (${analysis.date2})`, dataUrl: analysis.thumbnailRecent},
    {title: 'Detected Change Map', dataUrl: analysis.thumbnailChangeMap},
  ];

  panels.forEach((panel, idx) => {
    const px = margin + idx * (imgBoxW + 4);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(71, 85, 105);
    pdf.text(panel.title, px, y + 4);

    if (panel.dataUrl.startsWith('data:image/')) {
      try {
        pdf.addImage(panel.dataUrl, 'JPEG', px, y + 7, imgBoxW, imgBoxH);
      } catch {
        pdf.rect(px, y + 7, imgBoxW, imgBoxH);
      }
    } else {
      pdf.rect(px, y + 7, imgBoxW, imgBoxH);
    }
    pdf.setDrawColor(203, 213, 225);
    pdf.rect(px, y + 7, imgBoxW, imgBoxH);
  });

  // Legend below images
  y += imgBoxH + 14;
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(71, 85, 105);
  pdf.text(
    'Change Map Legend:  Red = Urban expansion   |   Amber = Deforestation   |   Blue = Waterbody variation   |   Green = Agricultural transformation',
    margin,
    y,
  );

  // Section 4: 4-Class Breakdown & Preprocessing Telemetry
  y += 10;
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text('4. Classification Breakdown & Preprocessing Telemetry', margin, y);

  y += 6;
  pdf.setDrawColor(226, 232, 240);
  pdf.setFillColor(248, 250, 252);
  pdf.roundedRect(margin, y, contentWidth, 34, 2, 2, 'FD');

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(51, 65, 85);
  pdf.text(
    `Urban Expansion: ${analysis.classBreakdown.urban.toFixed(1)}%     |     Deforestation: ${analysis.classBreakdown.deforestation.toFixed(1)}%`,
    margin + 4,
    y + 8,
  );
  pdf.text(
    `Waterbody Variation: ${analysis.classBreakdown.waterbody.toFixed(1)}%     |     Agricultural Transformation: ${analysis.classBreakdown.agricultural.toFixed(1)}%`,
    margin + 4,
    y + 15,
  );
  pdf.text(
    `Preprocessing: ${analysis.preprocessingSummary.resolution} · ${analysis.preprocessingSummary.normalizationMethod} · Shift ${analysis.preprocessingSummary.alignmentShiftPx} px · SNR +${analysis.preprocessingSummary.noiseReductionDb} dB`,
    margin + 4,
    y + 24,
  );
  pdf.text(
    'Severity Thresholds: Low (<10% area), Medium (10%–27.9% or >=4% cluster), High (>=28% or >=12% cluster).',
    margin + 4,
    y + 30.5,
  );

  const safeName = analysis.locationName.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 32) || 'location';
  pdf.save(`SatChange_Report_${safeName}_${analysis.date1}_to_${analysis.date2}.pdf`);
}
