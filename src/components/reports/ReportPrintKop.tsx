import { KOP_SURAT_DATA } from '@/lib/reports/kop-surat';

interface ReportPrintKopProps {
  reportTitle: string;
}

/**
 * Kop Surat resmi MTs Muhammadiyah Tarogong untuk mode cetak browser (window.print),
 * menyesuaikan tata letak dokumen kop surat di tengah atas halaman.
 */
export function ReportPrintKop({ reportTitle }: ReportPrintKopProps) {
  return (
    <div className="hidden print:block mb-4">
      <div className="mx-auto flex max-w-3xl items-center justify-center gap-4 pb-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={KOP_SURAT_DATA.emblemPath}
          alt="Logo Muhammadiyah"
          className="h-20 w-20 shrink-0 object-contain"
        />
        <div
          className="text-center text-slate-900"
          style={{ fontFamily: '"Times New Roman", Times, serif' }}
        >
          <p className="text-[12pt] leading-tight">
            {KOP_SURAT_DATA.organizationLine1}
          </p>
          <p className="text-[12pt] leading-tight">
            {KOP_SURAT_DATA.organizationLine2}
          </p>
          <p className="text-[18pt] font-bold leading-tight tracking-wide">
            {KOP_SURAT_DATA.schoolName}
          </p>
          <p className="text-[12pt] font-bold leading-tight">
            {KOP_SURAT_DATA.accreditationStatus}
          </p>
          <p className="text-[9pt] leading-tight">
            {KOP_SURAT_DATA.accreditationDecree}
          </p>
          <p className="text-[10pt] leading-tight">{KOP_SURAT_DATA.address}</p>
        </div>
      </div>
      <div className="border-t-[3px] border-b border-slate-900 h-1.5" />
      <h2 className="mt-3 text-center text-sm font-bold uppercase tracking-wide text-[#0f294a]">
        {reportTitle}
      </h2>
    </div>
  );
}
