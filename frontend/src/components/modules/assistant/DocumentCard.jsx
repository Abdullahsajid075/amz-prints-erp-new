import React, { useEffect, useState } from 'react';
import { Download, ExternalLink, Loader2, Share2 } from 'lucide-react';
import { useBrand } from '@/context/BrandContext';
import { documentPdf } from '@/utils/documentPdf';

const BUTTON = 'inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 font-medium';

/** The buttons of a document. The file is made as soon as it shows, so that a tap opens it at once. */
export default function DocumentCard({ doc }) {
  const { company, loading } = useBrand();
  const [file, setFile] = useState(null);
  const [url, setUrl] = useState('');
  const [problem, setProblem] = useState('');

  useEffect(() => {
    if (loading) return undefined;
    let live = true;
    let made = '';
    documentPdf(doc, company).then((pdf) => {
      if (!live) return;
      made = URL.createObjectURL(pdf);
      setFile(pdf);
      setUrl(made);
    }).catch((err) => { console.error(err); if (live) setProblem('The PDF could not be made. Reload the page and try again.'); });
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [doc, company, loading]);

  if (problem) return <p role="alert" className="text-red-700">{problem}</p>;
  if (!url) return <p className="flex items-center gap-2 text-gray-600"><Loader2 className="h-4 w-4 animate-spin" />Making the PDF…</p>;
  const share = () => navigator.share({ files: [file], title: file.name }).catch((err) => { if (err.name !== 'AbortError') setProblem('Sharing did not work on this device.'); });
  return (
    <div className="flex flex-wrap gap-2">
      <a href={url} target="_blank" rel="noreferrer" className={`${BUTTON} border-[#c84208] bg-[#c84208] text-white hover:bg-[#a73206]`} data-testid="assistant-document-open"><ExternalLink className="h-4 w-4" />Open PDF</a>
      <a href={url} download={file.name} className={`${BUTTON} border-gray-300 text-gray-900 hover:bg-orange-50`} data-testid="assistant-document-download"><Download className="h-4 w-4" />Download</a>
      {navigator.canShare?.({ files: [file] }) && <button type="button" onClick={share} className={`${BUTTON} border-gray-300 text-gray-900 hover:bg-orange-50`} data-testid="assistant-document-share"><Share2 className="h-4 w-4" />Share</button>}
    </div>
  );
}
