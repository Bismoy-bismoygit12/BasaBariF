import PDFDocument from 'pdfkit';
import { formatBdt } from '@bashabari/shared';

function buildPdfBuffer(draw: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48 });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    draw(doc);
    doc.end();
  });
}

export async function generateInvoicePdf(params: {
  invoiceNumber: string;
  billingPeriod: string;
  homeId: string;
  propertyName: string;
  unitCode: string;
  homeownerName: string;
  tenantName: string;
  status: string;
  issuedAt: Date;
  dueAt: Date;
  lines: Array<{ description: string; lineType: string; amountPaisa: number }>;
  payments: Array<{ referenceKey: string; method: string; amountPaisa: number; paidDate: Date }>;
  totalAmountPaisa: number;
  paidAmountPaisa: number;
  remainingAmountPaisa: number;
}): Promise<Buffer> {
  return buildPdfBuffer((doc) => {
    doc.fontSize(20).fillColor('#0F172A').text('BASHABARI — MONTHLY RENT INVOICE', { align: 'left' });
    doc.moveDown(0.3);
    doc.fontSize(10).fillColor('#475569').text(`Invoice No: ${params.invoiceNumber}   |   Billing Month (Asia/Dhaka): ${params.billingPeriod}`);
    doc.text(`HomeID: ${params.homeId}   |   Property: ${params.propertyName} (${params.unitCode})`);
    doc.text(`Homeowner: ${params.homeownerName}   |   Tenant: ${params.tenantName}`);
    doc.text(`Issued: ${params.issuedAt.toISOString().slice(0, 10)}   |   Due: ${params.dueAt.toISOString().slice(0, 10)}   |   Status: ${params.status}`);
    doc.moveDown(1);

    doc.fontSize(12).fillColor('#0F172A').text('Charges Breakdown');
    doc.moveTo(48, doc.y + 4).lineTo(547, doc.y + 4).strokeColor('#CBD5E1').stroke();
    doc.moveDown(0.6);

    for (const line of params.lines) {
      doc.fontSize(10).fillColor('#1E293B').text(`${line.description} (${line.lineType})`, { continued: true });
      doc.text(formatBdt(line.amountPaisa), { align: 'right' });
      doc.moveDown(0.25);
    }

    doc.moveDown(0.5);
    doc.fontSize(11).fillColor('#0F172A').text('Total Invoiced', { continued: true });
    doc.text(formatBdt(params.totalAmountPaisa), { align: 'right' });

    if (params.payments.length > 0) {
      doc.moveDown(1);
      doc.fontSize(12).fillColor('#0F172A').text('Confirmed Payments Applied');
      doc.moveTo(48, doc.y + 4).lineTo(547, doc.y + 4).strokeColor('#CBD5E1').stroke();
      doc.moveDown(0.6);
      for (const p of params.payments) {
        doc.fontSize(10).fillColor('#334155').text(`${p.paidDate.toISOString().slice(0, 10)} · ${p.method} · Ref ${p.referenceKey}`, { continued: true });
        doc.text(`-${formatBdt(p.amountPaisa)}`, { align: 'right' });
        doc.moveDown(0.25);
      }
    }

    doc.moveDown(0.8);
    doc.moveTo(48, doc.y).lineTo(547, doc.y).strokeColor('#0F172A').stroke();
    doc.moveDown(0.5);
    doc.fontSize(11).fillColor('#0F172A').text('Total Confirmed Paid', { continued: true });
    doc.text(formatBdt(params.paidAmountPaisa), { align: 'right' });
    doc.fontSize(13).fillColor('#0F172A').text('Remaining Balance Due', { continued: true });
    doc.text(formatBdt(params.remainingAmountPaisa), { align: 'right' });
  });
}

export async function generateReceiptPdf(params: {
  receiptNumber: string;
  invoiceNumber: string;
  billingPeriod: string;
  homeId: string;
  propertyName: string;
  unitCode: string;
  homeownerName: string;
  tenantName: string;
  method: string;
  providerRef: string;
  paidAmountPaisa: number;
  remainingBalancePaisa: number;
  paidDate: Date;
  confirmedAt: Date;
}): Promise<Buffer> {
  return buildPdfBuffer((doc) => {
    doc.fontSize(20).fillColor('#0F172A').text('BASHABARI — PAYMENT RECEIPT', { align: 'left' });
    doc.moveDown(0.4);
    doc.fontSize(10).fillColor('#475569').text(`Receipt No: ${params.receiptNumber}`);
    doc.text(`Invoice No: ${params.invoiceNumber}   |   Billing Month: ${params.billingPeriod}`);
    doc.text(`HomeID: ${params.homeId}   |   ${params.propertyName} — ${params.unitCode}`);
    doc.text(`Received From (Tenant): ${params.tenantName}`);
    doc.text(`Received By (Homeowner): ${params.homeownerName}`);
    doc.moveDown(1);

    doc.fontSize(12).fillColor('#0F172A').text('Verified Payment Details');
    doc.moveTo(48, doc.y + 4).lineTo(547, doc.y + 4).strokeColor('#CBD5E1').stroke();
    doc.moveDown(0.6);
    doc.fontSize(10).fillColor('#1E293B').text(`Payment Method: ${params.method}`);
    doc.text(`Provider / Reference ID: ${params.providerRef}`);
    doc.text(`Payment Date: ${params.paidDate.toISOString().slice(0, 10)}`);
    doc.text(`Confirmed At (UTC): ${params.confirmedAt.toISOString()}`);
    doc.moveDown(0.8);
    doc.fontSize(13).fillColor('#166534').text('Confirmed Amount Paid', { continued: true });
    doc.text(formatBdt(params.paidAmountPaisa), { align: 'right' });
    doc.moveDown(0.3);
    doc.fontSize(11).fillColor('#0F172A').text('Remaining Invoice Balance', { continued: true });
    doc.text(formatBdt(params.remainingBalancePaisa), { align: 'right' });
  });
}

export async function generateAgreementPdf(params: {
  title: string;
  version: number;
  homeId: string;
  propertyName: string;
  unitCode: string;
  homeownerName: string;
  tenantName: string;
  monthlyRentPaisa: number;
  fixedServicePaisa: number;
  securityDepositPaisa: number;
  effectiveFrom: Date;
  expiresAt: Date;
  termsSummary: string;
}): Promise<Buffer> {
  return buildPdfBuffer((doc) => {
    doc.fontSize(18).fillColor('#0F172A').text(`RESIDENTIAL TENANCY AGREEMENT (v${params.version})`);
    doc.moveDown(0.3);
    doc.fontSize(12).fillColor('#334155').text(params.title);
    doc.moveDown(0.6);
    doc.fontSize(10).fillColor('#475569');
    doc.text(`HomeID: ${params.homeId}   |   Property: ${params.propertyName} (${params.unitCode})`);
    doc.text(`Homeowner: ${params.homeownerName}   |   Tenant: ${params.tenantName}`);
    doc.text(`Effective: ${params.effectiveFrom.toISOString().slice(0, 10)}   |   Expires: ${params.expiresAt.toISOString().slice(0, 10)}`);
    doc.text(`Monthly Rent: ${formatBdt(params.monthlyRentPaisa)}   |   Fixed Service Charge (Gas/Water/Elec/Wi-Fi): ${formatBdt(params.fixedServicePaisa)}`);
    doc.text(`Security Deposit: ${formatBdt(params.securityDepositPaisa)}`);
    doc.moveDown(1);
    doc.fontSize(11).fillColor('#0F172A').text('Agreement Terms');
    doc.moveTo(48, doc.y + 4).lineTo(547, doc.y + 4).strokeColor('#CBD5E1').stroke();
    doc.moveDown(0.6);
    doc.fontSize(10).fillColor('#1E293B').text(params.termsSummary, { lineGap: 4 });
  });
}

export async function generateSettlementPdf(params: {
  homeId: string;
  propertyName: string;
  unitCode: string;
  homeownerName: string;
  tenantName: string;
  moveOutDate: Date;
  securityDepositPaisa: number;
  advanceRentPaisa: number;
  unpaidRentPaisa: number;
  unpaidServicePaisa: number;
  adjustmentPaisa: number;
  adjustmentReason?: string | null;
  netPayableByTenantPaisa: number;
  netRefundToTenantPaisa: number;
}): Promise<Buffer> {
  return buildPdfBuffer((doc) => {
    doc.fontSize(19).fillColor('#0F172A').text('FINAL MOVE-OUT SETTLEMENT STATEMENT');
    doc.moveDown(0.4);
    doc.fontSize(10).fillColor('#475569');
    doc.text(`HomeID: ${params.homeId}   |   ${params.propertyName} (${params.unitCode})`);
    doc.text(`Homeowner: ${params.homeownerName}   |   Tenant: ${params.tenantName}`);
    doc.text(`Move-out Date: ${params.moveOutDate.toISOString().slice(0, 10)}`);
    doc.moveDown(1);

    const row = (label: string, val: string) => {
      doc.fontSize(10).fillColor('#1E293B').text(label, { continued: true });
      doc.text(val, { align: 'right' });
      doc.moveDown(0.3);
    };

    row('Security Deposit Held', formatBdt(params.securityDepositPaisa));
    row('Advance Rent Credit', formatBdt(params.advanceRentPaisa));
    row('Unpaid Rent Balance', formatBdt(params.unpaidRentPaisa));
    row('Unpaid Fixed Service Charge (Utilities Included Once)', formatBdt(params.unpaidServicePaisa));
    row(`Approved Adjustments${params.adjustmentReason ? ` (${params.adjustmentReason})` : ''}`, formatBdt(params.adjustmentPaisa));
    doc.moveDown(0.6);
    doc.moveTo(48, doc.y).lineTo(547, doc.y).strokeColor('#0F172A').stroke();
    doc.moveDown(0.5);
    row('Net Refundable to Tenant', formatBdt(params.netRefundToTenantPaisa));
    row('Net Payable by Tenant', formatBdt(params.netPayableByTenantPaisa));
  });
}
