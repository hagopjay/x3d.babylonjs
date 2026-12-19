import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, RefreshCw, X } from 'lucide-react';

interface SourceEditorModalProps {
  open: boolean;
  sourceXml: string;
  onExportCanonical: () => { xml: string; version: string; nodeTypes: string[]; losses: string[] };
  onApplyXml: (xml: string) => void;
  onDownloadXml: (xml: string) => void;
  onClose: () => void;
}

export const SourceEditorModal: React.FC<SourceEditorModalProps> = ({
  open,
  sourceXml,
  onExportCanonical,
  onApplyXml,
  onDownloadXml,
  onClose,
}) => {
  const [text, setText] = useState(sourceXml);
  const [mode, setMode] = useState<'loaded' | 'canonical'>('loaded');
  const [metaInfo, setMetaInfo] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) {
      setMode('loaded');
      setText(sourceXml);
      setMetaInfo(`${sourceXml.split('\n').length} lines · ${(sourceXml.length / 1024).toFixed(1)} KB`);
    }
  }, [open, sourceXml]);

  if (!open) return null;

  const switchMode = (nextMode: 'loaded' | 'canonical') => {
    setMode(nextMode);
    if (nextMode === 'canonical') {
      const res = onExportCanonical();
      setText(res.xml);
      setMetaInfo(
        `X3D ${res.version} · ${res.nodeTypes.length} node types · ${res.losses.length} writer notes`,
      );
    } else {
      setText(sourceXml);
      setMetaInfo(`${sourceXml.split('\n').length} lines · ${(sourceXml.length / 1024).toFixed(1)} KB`);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-hdr">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <strong style={{ fontSize: 13 }}>X3D Source &amp; Canonical Writer 4.1</strong>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10.5, color: 'var(--accent)' }}>
              {metaInfo}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              className={`tool-chip ${mode === 'loaded' ? 'active' : ''}`}
              onClick={() => switchMode('loaded')}
            >
              Active Buffer
            </button>
            <button
              className={`tool-chip ${mode === 'canonical' ? 'gold active' : ''}`}
              onClick={() => switchMode('canonical')}
            >
              X3DWriter 4.1 Output
            </button>
            <button className="tool-chip" onClick={onClose} style={{ padding: '0 6px' }}>
              <X size={13} />
            </button>
          </div>
        </div>

        <div className="modal-scroll" style={{ padding: 0 }}>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            spellCheck={false}
            style={{
              width: '100%',
              height: '58vh',
              background: '#080b10',
              color: '#cbd5e1',
              border: 'none',
              padding: '12px 14px',
              fontFamily: 'var(--font-mono)',
              fontSize: 11.5,
              lineHeight: 1.5,
              resize: 'none',
              outline: 'none',
            }}
          />
        </div>

        <div className="modal-ftr">
          <button
            className="btn-secondary"
            onClick={() => {
              navigator.clipboard?.writeText(text);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? <Check size={12} style={{ verticalAlign: -2 }} /> : <Copy size={12} style={{ verticalAlign: -2 }} />} Copy XML
          </button>
          <button className="btn-secondary" onClick={() => onDownloadXml(text)}>
            <Download size={12} style={{ verticalAlign: -2 }} /> Download .x3d
          </button>
          <button
            className="btn-primary"
            onClick={() => {
              onApplyXml(text);
              onClose();
            }}
          >
            <RefreshCw size={12} style={{ verticalAlign: -2 }} /> Apply &amp; Reload Scene
          </button>
        </div>
      </div>
    </div>
  );
};
